-- =====================================================================
-- 192 · La vérité de l'argent (migration …_argent_vrai) : ce qui est
--       rendu au client sort du livré partout ; le livré se ventile en
--       reçu, chez les livreurs, retenu par les livreurs.
-- =====================================================================
begin;
\ir outils.psql

select plan(17);

create function pg_temp.numero(p_nom text) returns text language sql as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
-- La commande A, livrée (paiement à la livraison, à domicile : l'argent passe par le livreur).
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', mode_paiement = 'cod', mode_livraison = 'domicile',
       sous_total_millimes = 189000, frais_livraison_millimes = 7000, total_millimes = 196000, transporteur = 'Aramex' where id = tests.id('commande_a');
create temp table c on commit drop as
  select c.total_millimes as total, c.client_id as client, (select l.id from public.commande_lignes l where l.commande_id = c.id order by l.created_at limit 1) as ligne
    from public.commandes c where c.id = tests.id('commande_a');
grant select on c to authenticated;
create function pg_temp.retour(p_rendu bigint, p_mode text) returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), pg_temp.numero('commande_a'),
           jsonb_build_array(jsonb_build_object('ligne_id', (select ligne from c), 'quantite', 1, 'remettre', true)), 'defaut', null, p_rendu, p_mode) $$;

select tests.connecte('proprio_a');
create temp table avant on commit drop as
  select (public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'courante' ->> 'encaisse_millimes')::bigint as tableau,
         (public.gestion_client(tests.id('A'), (select client from c)::text) -> 'chiffres' ->> 'encaisse')::bigint as client,
         (public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'argent') as argent;

-- ---------------------------------------------------------------------
-- La ventilation, avant tout versement : le colis est chez le livreur
-- ---------------------------------------------------------------------
select is((select (argent ->> 'livre_millimes')::bigint from avant), (select tableau from avant), 'le livré ventilé est le livré du tableau');
select cmp_ok((select (argent ->> 'chez_livreurs_millimes')::bigint from avant), '>=', (select total from c), 'le colis livré, pas reversé : chez le livreur');
select is((select (argent ->> 'livre_millimes')::bigint - (argent ->> 'recu_millimes')::bigint - (argent ->> 'chez_livreurs_millimes')::bigint - (argent ->> 'retenu_millimes')::bigint from avant),
  0::bigint, 'livré = reçu + chez les livreurs + retenu');

-- ---------------------------------------------------------------------
-- Ce qui est rendu au client : contrôlé
-- ---------------------------------------------------------------------
select throws_like($$ select pg_temp.retour(0, 'especes') $$, 'Indiquez le montant rendu%', 'rendu en espèces, sans montant : refusé');
select throws_like($$ select pg_temp.retour((select total + 1 from c), 'especes') $$, 'On ne rend pas plus que la commande%', 'plus que la commande : refusé');
select throws_like($$ select pg_temp.retour(1000, 'cheque') $$, 'Dites comment le client est remboursé%', 'un mode inconnu : refusé');
select is((select count(*)::int from public.commande_retours where commande_id = tests.id('commande_a')), 0, 'un retour refusé n''écrit rien');

-- ---------------------------------------------------------------------
-- Rendu en espèces : déduit partout
-- ---------------------------------------------------------------------
select is(pg_temp.retour(5000, 'especes') - 'pieces' - 'remises_en_stock', '{"rembourse_millimes": 5000, "deduit_millimes": 0, "mode": "especes"}'::jsonb, 'le retour dit ce qui a été rendu');
select is((public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'courante' ->> 'encaisse_millimes')::bigint, (select tableau - 5000 from avant),
  'le tableau de bord le déduit du livré');
select is((public.gestion_client(tests.id('A'), (select client from c)::text) -> 'chiffres' ->> 'encaisse')::bigint, (select client - 5000 from avant),
  'la fiche du client aussi');
select is((public.gestion_client(tests.id('A'), (select client from c)::text) -> 'chiffres' ->> 'rembourse')::bigint, 5000::bigint,
  'et dit ce qui lui a été rendu');
select is((public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'argent' ->> 'rembourse_millimes')::bigint, 5000::bigint, 'la ventilation le compte');
select is((public.gestion_retours_commande(tests.id('A'), pg_temp.numero('commande_a')) -> 'remboursements' -> 0) - 'le' - 'auteur' - 'caisse' - 'de_la_caisse' - 'sortie_le',
  '{"montant_millimes": 5000, "deduit_millimes": 0, "mode": "especes"}'::jsonb, 'la fiche de la commande le garde à l''historique');

-- ---------------------------------------------------------------------
-- Le livreur reverse, en retenant 2 TND : le retenu se voit
-- ---------------------------------------------------------------------
select lives_ok(format($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Aramex', array[%L], %s, (now() at time zone 'Africa/Tunis')::date) $$,
  pg_temp.numero('commande_a'), (select total - 2000 from c)), 'le versement, 2 TND de moins');
select is((public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'argent' ->> 'retenu_millimes')::bigint, 2000::bigint, 'retenu par le livreur : 2 TND');
select is((select (a ->> 'livre_millimes')::bigint - (a ->> 'recu_millimes')::bigint - (a ->> 'chez_livreurs_millimes')::bigint - (a ->> 'retenu_millimes')::bigint
             from (select public.gestion_tableau_de_bord(tests.id('A'), 30) -> 'argent' as a) x), 0::bigint, 'et la ventilation tombe toujours juste');
select ok(not has_table_privilege('authenticated', 'public.commande_remboursements', 'insert')
          and not has_table_privilege('authenticated', 'public.commande_remboursements', 'update'),
  'personne n''écrit un remboursement à la main : le retour seulement');

select * from finish();
rollback;
