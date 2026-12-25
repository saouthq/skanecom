-- =====================================================================
-- 112 · « Mes commandes » : la commande telle que l'acheteur la lit
--       (l'arrivage d'une précommande, le paiement en ligne reçu)
-- =====================================================================
begin;
\ir outils.psql

select plan(9);

-- Une commande ordinaire, payée à la livraison.
reset role; select tests.connecte('client_a');
create temp table avant as select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c;
select is((select (c ->> 'payee_en_ligne')::boolean from avant), false, 'payée à la livraison : pas « payée en ligne »');
select ok((select c ? 'arrivage_prevu' and c ->> 'arrivage_prevu' is null from avant), 'sans précommande : pas d''arrivage');

-- Elle devient une précommande (un arrivage annoncé pour une ligne), payée par Konnect.
reset role;
insert into public.arrivages (id, boutique_id, nom, date_prevue)
values ('11200000-0000-4000-8000-000000000001', tests.id('A'), 'Conteneur d''essai', date '2026-10-18');
update public.commande_lignes set precommande = true, precommande_arrivage_id = '11200000-0000-4000-8000-000000000001'
 where id = (select id from public.commande_lignes where commande_id = tests.id('commande_a') order by created_at limit 1);
update public.commandes set en_attente_arrivage = true, mode_paiement = 'konnect', statut_paiement = 'paye'
 where id = tests.id('commande_a');

select tests.connecte('client_a');
create temp table apres as select c from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c;
select is((select c ->> 'arrivage_prevu' from apres), '2026-10-18', 'la précommande dit la date de son arrivage');
select is((select (c ->> 'payee_en_ligne')::boolean from apres), true, 'payée par Konnect, montant reçu : « payée en ligne »');
select ok((select bool_or((l ->> 'precommande')::boolean) from apres, jsonb_array_elements(c -> 'lignes') l), 'la ligne précommandée est marquée');

-- Une seule vue de la commande : le suivi sans compte lit la même, moins l'adresse. Un numéro et un téléphone
-- suffisent à l'ouvrir : l'adresse, et la précision qu'il a écrite, ne se lisent que dans le compte de celui qui a commandé.
reset role;
create temp table suivi as
select public.suivre_commande(tests.id('A'), co.numero, co.contact_telephone) as c, co.livraison_ligne1 as ligne1
  from public.commandes co where co.id = tests.id('commande_a');
-- (Le suivi dit aussi où lire une réponse, puisqu'il n'en montre pas le texte : test 340.)
select is((select c - '{adresse,code_promo,note_client,par_avoir_millimes,remboursements,retractation_articles,retractation_message,retractation_reponse,retractation_reponses,revenues,tout_rendu,valeurs}'::text[] from apres), (select c - '{compte,reponse_ou}'::text[] from suivi),
  '« Mes commandes » et le suivi lisent la commande de la même façon, l''adresse, sa précision et l''argent rendu mis à part');
select is((select c #>> '{adresse,ligne1}' from apres), (select ligne1 from suivi), 'son compte, lui, relit son adresse');
select ok((select c is not null and not c ? 'adresse' and position(ligne1 in c::text) = 0 from suivi),
  'le suivi ne rend jamais l''adresse, sous aucun nom');
select ok(not exists (select 1 from apres where c ? 'note_interne' or c ? 'reference' or c ? 'paiement'),
  'ni les notes de l''équipe, ni la référence du paiement');

select * from finish();
rollback;
