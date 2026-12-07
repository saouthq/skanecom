-- =====================================================================
-- 221 · Deux employés sur la même commande : « Je m'en occupe »
--       (…_prise_commande ; la course elle-même : outils/concurrence.sh, « prendre »)
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

select c.numero as cmd from public.commandes c
 where c.boutique_id = tests.id('A') and c.statut = 'recue' limit 1 \gset

-- L'indice (HINT) d'un refus, ou NULL si la requête passe.
create function pg_temp.indice(p_sql text) returns text
language plpgsql as $$
declare
  v text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v = pg_exception_hint;
  return coalesce(nullif(v, ''), 'sans indice');
end;
$$;
grant execute on function pg_temp.indice(text) to authenticated;
create function pg_temp.prend(p_vu text) returns text language sql as $$
  select pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, auth.uid(), %L)', tests.id('A'), current_setting('t.cmd'), p_vu))
$$;
grant execute on function pg_temp.prend(text) to authenticated;
select set_config('t.cmd', :'cmd', false);
create function pg_temp.pris_par() returns uuid language sql security definer as $$
  select pris_par from public.commandes where boutique_id = tests.id('A') and numero = current_setting('t.cmd')
$$;
grant execute on function pg_temp.pris_par() to authenticated;

-- La préparatrice la prend : la fiche montrait « personne ».
select tests.connecte('prepa_a');
select is(pg_temp.prend(''), null, 'la fiche dit « personne » : « Je m''en occupe » passe');
select is(pg_temp.pris_par(), tests.id('prepa_a'), 'la commande est à elle');
select is(pg_temp.prend(tests.id('prepa_a')::text), null, 'la reprendre quand elle est déjà à elle : rien à refuser');
reset role;

-- Le confirmateur, sur sa fiche d'avant (« personne »), touche « Je m'en occupe » une seconde plus tard.
select tests.connecte('confirm_a');
select is(pg_temp.prend(''), 'prise', 'fiche périmée : refusé, au lieu d''écraser le choix de sa collègue');
select throws_like(format('select public.gestion_prendre_commande(%L, %L, auth.uid(), %L)', tests.id('A'), :'cmd', ''),
  '% vient de prendre cette commande%', 'le message nomme la collègue et dit que la fiche est à jour');
-- Même en voyant qu'elle est à elle : un membre ne la lui prend pas…
select is(pg_temp.prend(tests.id('prepa_a')::text), 'prise', 'un membre ne prend pas la commande d''un collègue');
-- … ni ne la libère.
select is(pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, null, %L)', tests.id('A'), :'cmd', tests.id('prepa_a'))),
  'prise', 'un membre ne libère pas la commande d''un collègue');
-- Les appels d'avant (sans p_vu) suivent la même règle.
select is(pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, auth.uid())', tests.id('A'), :'cmd')),
  'prise', 'sans p_vu non plus');
select is(pg_temp.pris_par(), tests.id('prepa_a'), 'elle est toujours à la préparatrice');
reset role;

-- La propriétaire la confie au confirmateur : elle voyait la préparatrice, c'est permis.
select tests.connecte('proprio_a');
select is(pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, %L, %L)', tests.id('A'), :'cmd', tests.id('confirm_a'), tests.id('prepa_a'))),
  null, 'la direction confie la commande d''une collègue, en connaissance de cause');
select is(pg_temp.pris_par(), tests.id('confirm_a'), 'elle est au confirmateur');
-- Sa fiche périmée (elle voyait encore la préparatrice) : même la direction est arrêtée.
select is(pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, null, %L)', tests.id('A'), :'cmd', tests.id('prepa_a'))),
  'prise', 'la direction aussi, sur une fiche périmée : refusé');
reset role;

-- Le confirmateur la libère : c'est la sienne.
select tests.connecte('confirm_a');
select is(pg_temp.indice(format('select public.gestion_prendre_commande(%L, %L, null, %L)', tests.id('A'), :'cmd', tests.id('confirm_a'))),
  null, 'chacun libère la sienne');
reset role;

select * from finish();
rollback;
