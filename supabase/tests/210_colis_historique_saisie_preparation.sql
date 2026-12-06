-- =====================================================================
-- 210 · Le colis à l'historique, la saisie pendant la préparation
--       (migration …_colis_historique_saisie_preparation) :
--       · le colis créé chez le transporteur s'écrit dans l'historique,
--         avec son auteur, et « Défaire Confirmée » ne passe plus par-dessus ;
--       · une boutique en préparation enregistre une commande saisie par
--         l'équipe ; suspendue ou fermée, la saisie est refusée en le disant.
-- =====================================================================
begin;
\ir outils.psql

select plan(22);

create function pg_temp.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice');
end;
$$;
-- La valise noire de A (189,000), livrée à Tunis (6,000 de frais), confirmée avec le client.
create function pg_temp.saisir(p_cle text) returns jsonb language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), p_cle, 'instagram',
           '{"nom": "Nadia Ben Salah", "telephone": "98 123 456"}',
           jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)),
           '{"mode": "domicile", "ligne1": "12 rue de Marseille", "ville": "Tunis", "gouvernorat": "tunis"}',
           '{}', true, null, 195000)
$$;
create function pg_temp.numero() returns text language sql as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
grant execute on function pg_temp.indice(text), pg_temp.saisir(text), pg_temp.numero() to authenticated;

-- ---------------------------------------------------------------------
-- La saisie selon l'état de la boutique
-- ---------------------------------------------------------------------
update plateforme.boutiques set statut = 'en_preparation' where id = tests.id('A');
select tests.connecte('confirm_a');
select is(pg_temp.saisir('saisie-preparation-0001') ->> 'statut', 'confirmee',
  'en préparation : la commande reçue sur Instagram s''enregistre (seule la vitrine attend l''ouverture)');
reset role;
select ok((select origine = 'manuelle' and canal = 'instagram' and saisie_par = tests.id('confirm_a') and total_millimes = 195000
             from public.commandes where cle_idempotence = 'saisie-preparation-0001'),
  'elle garde son canal, qui l''a saisie et son total');
select is((select count(*)::int from public.commande_evenements e join public.commandes c on c.id = e.commande_id
            where c.cle_idempotence = 'saisie-preparation-0001'), 2, 'son historique : saisie, puis confirmée');

update plateforme.boutiques set statut = 'suspendue' where id = tests.id('A');
select tests.connecte('confirm_a');
select throws_ok($$ select pg_temp.saisir('saisie-suspendue-00001') $$, '23514',
  'La boutique est suspendue : une nouvelle commande ne s''enregistre pas', 'suspendue : la saisie est refusée, en le disant');
select is(pg_temp.indice($$ select pg_temp.saisir('saisie-suspendue-00002') $$), 'suspendue', 'avec son indice (la phrase de l''écran)');
reset role;
update plateforme.boutiques set statut = 'fermee' where id = tests.id('A');
select tests.connecte('confirm_a');
select throws_ok($$ select pg_temp.saisir('saisie-fermee-00000001') $$, '23514',
  'La boutique est fermée : une nouvelle commande ne s''enregistre plus', 'fermée : la saisie est refusée, en le disant');
select is(pg_temp.indice($$ select pg_temp.saisir('saisie-fermee-00000002') $$), 'fermee', 'avec son indice');
reset role;
select is((select count(*)::int from public.commandes where cle_idempotence like 'saisie-suspendue-%' or cle_idempotence like 'saisie-fermee-%'), 0,
  'rien n''est enregistré');
update plateforme.boutiques set statut = 'active' where id = tests.id('A');
select tests.connecte('confirm_a');
select is(pg_temp.saisir('saisie-ouverte-0000001') ->> 'statut', 'confirmee', 'ouverte : la saisie marche comme avant');
select is(pg_temp.saisir('saisie-preparation-0001') ->> 'rejouee', 'true', 'la même clé, renvoyée : la commande déjà faite');

-- ---------------------------------------------------------------------
-- Le colis créé chez le transporteur, à l'historique
-- ---------------------------------------------------------------------
reset role;
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_geste_defaisable(tests.id('A'), pg_temp.numero()) ->> 'possible', 'true',
  'confirmée, sans colis : « Défaire » est proposé');
reset role;
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_noter_colis(%L, %L, 'Simulation', 'SIM-00000042', 'SIM-00000042', null) $$,
  tests.id('A'), pg_temp.numero()), '42501', null, 'la confirmation ne note pas de colis');
reset role;
select tests.connecte('prepa_a');
select lives_ok(format($$ select public.gestion_noter_colis(%L, %L, 'Simulation', 'SIM-00000042', 'SIM-00000042', null) $$,
  tests.id('A'), pg_temp.numero()), 'la préparation note le colis créé');
reset role;
select is((select count(*)::int from public.commande_evenements
            where commande_id = tests.id('commande_a') and statut_avant = 'confirmee' and statut_apres = 'confirmee'
              and commentaire = 'Colis créé chez Simulation : suivi SIM-00000042' and auteur_id = tests.id('prepa_a')), 1,
  'l''historique le dit : le transporteur, le suivi, et qui l''a fait');
select tests.connecte('proprio_a');
select ok(public.gestion_commande(tests.id('A'), pg_temp.numero()) -> 'historique'
            @> jsonb_build_array(jsonb_build_object('avant', 'confirmee', 'apres', 'confirmee',
                                                    'commentaire', 'Colis créé chez Simulation : suivi SIM-00000042')),
  'la fiche de la commande le lit');
select is(public.gestion_commande(tests.id('A'), pg_temp.numero()) ->> 'statut', 'confirmee', 'la commande reste à préparer');

-- Le colis existe chez le transporteur : la confirmation ne se défait plus.
select is(public.gestion_geste_defaisable(tests.id('A'), pg_temp.numero()) - 'le' - 'jusqu_a' - 'auteur',
  '{"possible": false, "raison": "Son colis est déjà créé chez le transporteur.", "de": "confirmee", "vers": "recue"}'::jsonb,
  'colis créé : « Confirmée » ne se défait plus, la raison est dite');
select throws_like(format($$ select public.gestion_defaire_geste(%L, %L) $$, tests.id('A'), pg_temp.numero()),
  'On ne peut plus défaire ce geste%', 'et le geste est refusé');
reset role;
select is((select statut::text from public.commandes where id = tests.id('commande_a')), 'confirmee', 'la commande n''a pas bougé');

-- Sans numéro de suivi : la référence du transporteur.
select tests.connecte('prepa_a');
select public.gestion_noter_colis(tests.id('A'), (select numero from public.commandes where cle_idempotence = 'saisie-ouverte-0000001'),
  'Aramex', 'REF-0001', null, null);
reset role;
select is((select e.commentaire from public.commande_evenements e join public.commandes c on c.id = e.commande_id
            where c.cle_idempotence = 'saisie-ouverte-0000001' and e.statut_avant = e.statut_apres), 'Colis créé chez Aramex : référence REF-0001',
  'sans suivi, l''historique dit la référence du colis');

-- Les droits, comme avant.
select ok(not has_function_privilege('anon', 'public.gestion_noter_colis(uuid, text, text, text, text, text)', 'execute')
          and not has_function_privilege('anon', 'public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)', 'execute'),
  'un visiteur n''appelle ni la saisie ni le colis');
select ok(not has_function_privilege('authenticated', 'private.geste_a_defaire(uuid, public.commandes)', 'execute'),
  'l''équipe n''appelle pas la règle de « Défaire » directement');

select * from finish();
rollback;
