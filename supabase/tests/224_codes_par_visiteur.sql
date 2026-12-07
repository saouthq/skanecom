-- =====================================================================
-- 224 · Les codes de connexion par e-mail, limités par visiteur
--       (…_codes_par_visiteur, réglage compte.max_codes_par_visiteur)
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

create function pg_temp.annonce(p_boutique text, p_email text, p_empreinte text) returns text language plpgsql as $$
begin
  perform public.vitrine_annoncer_courriel(tests.id(p_boutique), p_email, true, p_empreinte);
  return 'ok';
exception when check_violation then
  return 'refus:' || coalesce(nullif(sqlerrm, ''), '?');
end;
$$;
create function pg_temp.annonces(p_boutique text, p_n integer, p_empreinte text) returns text language sql as $$
  select string_agg(pg_temp.annonce(p_boutique, format('client%s-%s@exemple.tn', i, p_empreinte), p_empreinte), ',' order by i)
    from generate_series(1, p_n) i
$$;

select is((select defaut from plateforme.reglages_catalogue where cle = 'compte.max_codes_par_visiteur'), '10'::jsonb,
  'compte.max_codes_par_visiteur : 10 par défaut');

-- ---------------------------------------------------------------------
-- Le défaut : dix par heure depuis une même connexion, dans une boutique
-- ---------------------------------------------------------------------
select is(pg_temp.annonces('A', 10, 'visiteur-1'), 'ok,ok,ok,ok,ok,ok,ok,ok,ok,ok',
  'compte.max_codes_par_visiteur par défaut (10) : dix adresses annoncées dans l''heure, toutes passent');
select matches(pg_temp.annonce('A', 'onzieme@exemple.tn', 'visiteur-1'), '^refus:Trop de codes demandés depuis cette connexion',
  'compte.max_codes_par_visiteur par défaut (10) : la onzième depuis la même connexion est refusée');
select ok(not exists (select 1 from plateforme.courriel_annonces where empreinte = private.empreinte_courriel('onzieme@exemple.tn')),
  'refusée : l''adresse n''est pas annoncée, le crochet des e-mails n''enverra rien');
select is(pg_temp.annonce('A', 'voisin@exemple.tn', 'visiteur-2'), 'ok', 'une autre connexion n''en est pas gênée');
select is(pg_temp.annonce('B', 'ailleurs@exemple.tn', 'visiteur-1'), 'ok', 'la même connexion, dans une autre boutique : compte à part');
select is(pg_temp.annonce('A', 'sans-empreinte@exemple.tn', null), 'ok', 'sans empreinte (adresse inconnue du serveur) : pas de limite par visiteur');

-- ---------------------------------------------------------------------
-- Une autre valeur, et 0
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('B'), 'compte.max_codes_par_visiteur', '2');
select is(pg_temp.annonces('B', 2, 'visiteur-3'), 'ok,ok', 'une boutique qui limite à 2 : deux passent');
select matches(pg_temp.annonce('B', 'troisieme@exemple.tn', 'visiteur-3'), '^refus:',
  'compte.max_codes_par_visiteur à 2 : la troisième adresse de la même connexion est refusée');
update public.reglages set valeur = '0' where boutique_id = tests.id('B') and cle = 'compte.max_codes_par_visiteur';
select is(pg_temp.annonces('B', 15, 'visiteur-4'), repeat('ok,', 14) || 'ok',
  'compte.max_codes_par_visiteur à 0 : sans limite (quinze adresses de la même connexion passent)');

-- ---------------------------------------------------------------------
-- La borne, les droits
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select throws_like(format($$ select public.gestion_enregistrer_reglages(%L, '{"compte.max_codes_par_visiteur": 1001}') $$, tests.id('A')),
  'Valeur hors limites%', 'compte.max_codes_par_visiteur : 1 000 au plus');
select lives_ok(format($$ select public.gestion_enregistrer_reglages(%L, '{"compte.max_codes_par_visiteur": 20}') $$, tests.id('A')),
  'le propriétaire le règle depuis ses Réglages');
reset role;
select ok(not has_function_privilege('anon', 'public.vitrine_annoncer_courriel(uuid, text, boolean, text)', 'execute')
          and not has_function_privilege('authenticated', 'public.vitrine_annoncer_courriel(uuid, text, boolean, text)', 'execute'),
  'seul le serveur de la vitrine annonce une adresse');

select * from finish();
rollback;
