-- =====================================================================
-- 478 · Les gestes nouveaux, dits aux autres écrans : les tableurs du
--       comptable (…_tableurs_a_jour), et un cadeau que l'acheteur veut payer
--       lui-même, avant de partir (…_cadeau_a_payer_avant_de_partir)
-- =====================================================================
begin;
\ir outils.psql

select plan(18);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'compte.obligatoire', 'false'), (tests.id('A'), 'commande.cadeau', 'true')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('produit_a'), 'FOU-478', '{"couleur": "Grise"}', 34000, 50, true);
do $$ begin perform tests.cree_utilisateur(u) from unnest(array['prepa_478', 'compta_478']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('prepa_478'), 'preparateur'), (tests.id('A'), tests.id('compta_478'), 'comptable');

create function pg_temp.offre(p_cle text, p_plus jsonb) returns text language sql as $$
  select public.passer_commande(tests.id('A'), 'cle-478-' || rpad(p_cle, 12, '0'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('foulard'), 'quantite', 1)),
    jsonb_build_object('nom', 'Karim Ayadi', 'telephone', '20' || lpad((abs(hashtext(p_cle)) % 1000000)::text, 6, '0'), 'accepte_conditions', true),
    '{"ligne1": "3 rue des Pins", "ville": "Tunis", "gouvernorat": "tunis", "recoit_nom": "Rim Ayadi", "recoit_telephone": "24555666"}'::jsonb || p_plus, 40000) ->> 'numero' $$;
create temp table n (nom text primary key, numero text);
grant all on n to anon, authenticated, service_role;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function pg_temp.avant(p text) returns text language sql as $$
  select string_agg((x ->> 'genre') || ':' || (x ->> 'message'), ' ') from jsonb_array_elements(public.gestion_avant_de_partir(tests.id('A'), array[pg_temp.n(p)])) x $$;
create function pg_temp.ligne(p_quoi text, p text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.gestion_export(tests.id('A'), p_quoi)) x where coalesce(x ->> 'commande', x ->> 'numero') = pg_temp.n(p) $$;

insert into n values ('karim', pg_temp.offre('karim', '{"cadeau": true, "je_paie": true}')), ('salma', pg_temp.offre('salma', '{"cadeau": true}')), ('refusee', pg_temp.offre('refusee', '{}'));

-- ---------------------------------------------------------------------
-- 1. « C'est moi qui paie », et le colis va partir
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(pg_temp.avant('karim'), null, 'pas encore confirmée : rien ne part');
reset role;
update public.commandes set statut = 'confirmee' where boutique_id = tests.id('A') and numero in (select numero from n);
select tests.connecte('prepa_478');
select is(pg_temp.avant('karim'), 'cadeau:C''est moi qui paie', 'confirmée, et rien de reçu : celle qui prépare le lit avant de remettre le colis');
select is(public.gestion_avant_de_partir(tests.id('A'), array[pg_temp.n('karim')]) -> 0 ->> 'cle', 'cadeau:' || pg_temp.n('karim'), 'avec sa clé, comme un message');
select is(pg_temp.avant('salma'), null, 'un cadeau que la personne paie en le recevant : rien à dire');
select is(pg_temp.avant('refusee'), null, 'une commande ordinaire non plus');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_deja_paye(tests.id('A'), pg_temp.n('karim'), 'cheque', 40000, null, 'CHQ 88', null, 'cle-478-karim-0001') $$, 'Karim passe payer par chèque');
select is(pg_temp.avant('karim'), null, 'payé : le colis part sans un mot');
select throws_ok($$ select public.gestion_avant_de_partir(tests.id('B'), array[pg_temp.n('karim')]) $$, '42501', null, 'une autre boutique ne se lit pas');

-- ---------------------------------------------------------------------
-- 2. Les tableurs
-- ---------------------------------------------------------------------
select tests.connecte('compta_478');
select is(pg_temp.ligne('reglements', 'karim') ->> 'avance', 'true', 'le tableur des règlements dit qu''il a payé avant la remise');
select is(pg_temp.ligne('reglements', 'karim') ->> 'papier', null, 'le chèque vaut ce qu''il dit : rien de plus');
select is(pg_temp.ligne('reglements', 'karim') ->> 'rendu_par', null, 'et rien n''est rendu');
select tests.connecte('proprio_a');
reset role;
create temp table r478 as select r.id from public.reglements r where r.boutique_id = tests.id('A') and pg_temp.n('karim') = any (r.numeros);
grant select on r478 to authenticated;
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_annuler_reglement(tests.id('A'), (select id from r478), 'rendu', 'especes') $$, 'son chèque lui est rendu, en espèces');
select is(jsonb_build_array(x -> 'annule_motif', x -> 'rendu_par', x -> 'annule_par'), jsonb_build_array('rendu', 'especes', 'proprio_a@tests.skanecom.local'), 'rendu comment, et par qui')
  from (select pg_temp.ligne('reglements', 'karim') as x) z;
select is(pg_temp.avant('karim'), 'cadeau:C''est moi qui paie', 'de nouveau à payer avant l''envoi');

-- Refusé avant-hier, noté ce matin.
select public.gestion_expedier(tests.id('A'), pg_temp.n('refusee'), 'confirmee', 'Aramex', null);
reset role;
update public.commandes set created_at = now() - interval '6 days', confirmee_at = now() - interval '5 days', expediee_at = now() - interval '4 days' where boutique_id = tests.id('A') and numero = pg_temp.n('refusee');
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_refuser(p_boutique_id => tests.id('A'), p_numero => pg_temp.n('refusee'), p_statut_attendu => 'expediee', p_origine => 'client', p_commentaire => 'Personne', p_refusee_le => (now() at time zone 'Africa/Tunis')::date - 2) $$, 'refusée avant-hier');
select is(((pg_temp.ligne('commandes', 'refusee') ->> 'close_le')::timestamptz at time zone 'Africa/Tunis')::date, (now() at time zone 'Africa/Tunis')::date - 2, 'le tableur des commandes dit le jour du refus, pas celui de la saisie');
select is(pg_temp.ligne('commandes', 'salma') ->> 'close_le', null, 'rien pour une commande qui suit son cours');
select ok(pg_temp.ligne('commandes', 'salma') ? 'livree_le' and pg_temp.ligne('reglements', 'karim') ? 'annule_motif', 'et les colonnes d''avant sont toutes là');

select * from finish();
rollback;
