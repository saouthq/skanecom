-- =====================================================================
-- 205 · La relecture du 05/12 (…_defaire_horodatage, …_relecture_commandes,
--       …_securite_equipe) : ce qu'elle a trouvé, et qui ne doit pas revenir.
-- =====================================================================
begin;
\ir outils.psql

select plan(16);

create function pg_temp.numero() returns text language sql as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
grant execute on function pg_temp.numero() to authenticated;

-- ---------------------------------------------------------------------
-- Sécurité : un compte client ne se prend pas par l'équipe d'une boutique
-- ---------------------------------------------------------------------
select tests.connecte('proprio_b');
select is(public.gestion_compte(tests.id('B'), 'client_a@tests.skanecom.local'), '{"membre": false}'::jsonb,
  'le compte d''un client (fiche dans A) : gestion_compte n''en dit rien à B (…_comptes_et_codes)');
select lives_ok($$ select public.gestion_ajouter_membre(tests.id('B'), tests.id('client_a'), 'lecture') $$,
  'B peut l''ajouter à son équipe (la personne entrera avec son propre mot de passe)');
select throws_like($$ select public.gestion_lien_membre(tests.id('B'), tests.id('client_a')) $$, 'Aucun lien ne se fabrique pour ce compte%',
  'mais aucun lien d''accès (nouveau mot de passe) ne se fabrique pour ce compte');

-- ---------------------------------------------------------------------
-- Sécurité : la double authentification, exigée par la base aussi
-- ---------------------------------------------------------------------
reset role;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
values (gen_random_uuid(), tests.id('prepa_a'), 'totp', 'verified', now(), now());
select tests.connecte('prepa_a');
select is((select count(*)::int from public.commandes where boutique_id = tests.id('A')), 0,
  'une application enregistrée, une session aal1 : la base ne montre rien de la boutique');
select throws_ok($$ select public.gestion_note(tests.id('A'), pg_temp.numero(), 'essai') $$, '42501', null,
  'ni ne laisse faire un geste');
select set_config('request.jwt.claims', json_build_object('sub', tests.id('prepa_a'), 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'password'), json_build_object('method', 'totp')))::text, true);
select ok((select count(*) from public.commandes where boutique_id = tests.id('A')) > 0, 'en aal2 : la boutique s''ouvre');
reset role;
delete from auth.mfa_factors where user_id = tests.id('prepa_a');

-- ---------------------------------------------------------------------
-- La note interne : une page périmée n'écrase pas celle d'un collègue
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok($$ select public.gestion_note(tests.id('A'), pg_temp.numero(), 'livrer après 17h', '') $$, 'une note posée');
select throws_like($$ select public.gestion_note(tests.id('A'), pg_temp.numero(), 'ma version', '') $$, '%changée entre-temps%',
  'une page ouverte avant elle ne l''écrase pas');
reset role;
select is((select note_interne from public.commandes where id = tests.id('commande_a')), 'livrer après 17h', 'la note du collègue est gardée');

-- ---------------------------------------------------------------------
-- Défaire « Livrée » voit le paiement mis en file SkanFact par le geste
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'skanfact');
select tests.service();
select public.skanfact_connecter(tests.id('A'), tests.id('proprio_a'), gen_random_uuid(), 'Bijoux Amel SARL',
  '{ventes.boutique.facturer,ventes.pieces.voir}', repeat('x', 40), now() + interval '365 days');
reset role;
update plateforme.skanfact_connexions set tva_produits = '19', tva_livraison = '7' where boutique_id = tests.id('A');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set statut = 'expediee', transporteur = 'Aramex' where id = tests.id('commande_a');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select ok(exists (select 1 from public.skanfact_envois where commande_id = tests.id('commande_a') and genre = 'paiement' and etat = 'a_envoyer'),
  'la livraison met le paiement en file SkanFact');
update public.skanfact_envois set etat = 'fait', fait_le = now() where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select alike(public.gestion_geste_defaisable(tests.id('A'), pg_temp.numero()) ->> 'raison', '%SkanFact%',
  'partie chez SkanFact : « Livrée » ne se défait plus (le geste voit ce qu''il a envoyé)');
reset role;
update public.skanfact_envois set etat = 'a_envoyer', fait_le = null where commande_id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_defaire_geste(tests.id('A'), pg_temp.numero()), 'expediee', 'pas encore partie : « Livrée » se défait');
reset role;
select is((select count(*)::int from public.skanfact_envois where commande_id = tests.id('commande_a') and genre = 'paiement'), 0,
  'le paiement que le geste avait mis en file est retiré (la facture d''avant reste)');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id('commande_a');
select ok(exists (select 1 from public.skanfact_envois where commande_id = tests.id('commande_a') and genre = 'paiement' and etat = 'a_envoyer'),
  'livrée de nouveau : le paiement repart en file (la clé n''est plus prise)');

-- ---------------------------------------------------------------------
-- Une commande facturée ne se modifie plus ; la rétractation suit le réglage
-- ---------------------------------------------------------------------
update public.skanfact_envois set etat = 'fait', fait_le = now() where commande_id = tests.id('commande_a') and genre = 'facture';
update public.commandes set statut = 'confirmee', statut_paiement = 'en_attente' where id = tests.id('commande_a');
select tests.connecte('proprio_a');
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.numero(), '[{"variante_id": "00000000-0000-0000-0000-000000000000", "quantite": 1}]', true) ->> 'raison',
  'facturee', 'déjà facturée : elle ne se modifie plus');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.retractation_jours', '30')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select ok(private.fin_retractation(tests.id('A'), now() - interval '35 days') > now(),
  '30 jours ouvrables : une livraison d''il y a 35 jours est encore dans le délai (un mois ne l''est plus)');

select * from finish();
rollback;
