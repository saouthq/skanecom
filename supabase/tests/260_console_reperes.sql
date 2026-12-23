-- =====================================================================
-- 260 · La console dit ce qu'elle sait (alpha) : le journal avec le
--       nom de chacun, avant et après, la recherche par numéro de commande,
--       référence, matricule ou client SkanFact, les articles sans
--       description, les contacts de l'export
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

insert into plateforme.profils (user_id, nom) values (tests.id('admin_plateforme'), 'Sami — SkanEcom');

-- ---------------------------------------------------------------------
-- 1. Le journal
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_reglages(%L, '{"commande.courriels_client": true}'::jsonb) $$, tests.id('A')), 'le commerçant change un réglage');
reset role; select tests.service();
select lives_ok(format($$ select public.console_changer_formule(%L, %L, 'essentiel') $$, tests.id('admin_plateforme'), tests.id('A')), 'la console change sa formule');

create temp table j as select e from jsonb_array_elements(public.console_journal(tests.id('admin_plateforme'), tests.id('A')) -> 'lignes') e;
select is((select e ->> 'acteur_nom' from j where e ->> 'action' = 'boutique.formule' limit 1), 'Sami — SkanEcom', 'le journal porte le nom qu''il s''est donné');
select is((select e ->> 'acteur' from j where e ->> 'action' = 'boutique.formule' limit 1), 'admin_plateforme@tests.skanecom.local', 'et garde son adresse');
select ok((select e ? 'avant' and e -> 'apres' ->> 'formule' = 'essentiel' from j where e ->> 'action' = 'boutique.formule' limit 1), 'la formule : avant et après');
select ok((select e -> 'apres' ? 'commande.courriels_client' from j where e ->> 'action' = 'reglages.modifier' limit 1), 'un réglage : ce qui a changé');

-- ---------------------------------------------------------------------
-- 2. La recherche
-- ---------------------------------------------------------------------
reset role;
insert into plateforme.contacts_boutiques (boutique_id, nom, telephone, email, matricule)
values (tests.id('A'), 'Amel Essai', '+21671000111', 'amel@essai-a.test', '1846223/K/A/M/000')
on conflict (boutique_id) do update set nom = excluded.nom, telephone = excluded.telephone, email = excluded.email, matricule = excluded.matricule;
update plateforme.formules set prix_mensuel_millimes = 49000 where code = 'essentiel';
delete from plateforme.facturation_liens;
insert into plateforme.facturation_liens (boutique_id, client, raison_sociale, identifiant) values (tests.id('A'), gen_random_uuid(), 'Société Zitouna Essai', '1846223KAM000');
insert into plateforme.facturation_situations (boutique_id, situation, factures) values
  (tests.id('A'), '{"soldes": [{"devise": "TND", "reste": "1073.190", "echu": "73.190"}]}', '[{"numero": "FAC-2026-001", "reste": "1073.190"}]');
select numero as numero_a from public.commandes where id = tests.id('commande_a') \gset
select sku as sku_a from public.variantes where id = tests.id('variante_a') \gset
update public.variantes set code_barres = '6191234567890' where id = tests.id('variante_a');

create function tests.trouve(p_q text) returns setof jsonb language sql as $$
  select e from jsonb_array_elements(public.console_recherche(tests.id('admin_plateforme'), p_q)) e
$$;
grant execute on function tests.trouve(text) to service_role;
select tests.service();
select ok(exists (select 1 from tests.trouve(:'numero_a') e where e ->> 'genre' = 'commande' and e ->> 'titre' = :'numero_a' and e ->> 'slug' = 'essai-a'),
  'un numéro de commande mène à sa boutique');
select ok(exists (select 1 from tests.trouve('# ' || lower(:'numero_a')) e where e ->> 'genre' = 'commande' and e ->> 'slug' = 'essai-a'), 'avec un « # », en minuscules : pareil');
select ok((select e ? 'statut' and not (e ? 'contact_nom') and not (e ? 'telephone') from tests.trouve(:'numero_a') e where e ->> 'genre' = 'commande' and e ->> 'slug' = 'essai-a'),
  'son état, rien de l''acheteur');
select ok(exists (select 1 from tests.trouve(lower(:'sku_a')) e where e ->> 'genre' = 'reference' and e ->> 'slug' = 'essai-a' and e ->> 'code' = :'sku_a'), 'une référence mène à l''article');
select ok(exists (select 1 from tests.trouve('619 1234 567890') e where e ->> 'genre' = 'reference' and e ->> 'code' = '6191234567890'), 'un code-barres aussi, tapé avec des espaces');
select ok(exists (select 1 from tests.trouve('1846223 K A M 000') e where e ->> 'genre' = 'client' and e ->> 'titre' = 'Amel Essai'), 'un matricule trouve son client, où que soient les barres');
select ok(exists (select 1 from tests.trouve('zitouna') e where e ->> 'genre' = 'facturation' and e ->> 'slug' = 'essai-a'), 'la raison sociale de SkanFact aussi');
select is((select e ->> 'facture' from tests.trouve('fac-2026-001') e where e ->> 'genre' = 'facturation'), 'FAC-2026-001', 'et le numéro d''une facture qui reste à payer');
select is((select count(*)::int from tests.trouve('XYZ-000')), 0, 'un code inconnu : rien');
select throws_ok(format($$ select public.console_recherche(%L, 'essai') $$, tests.id('proprio_a')), '42501', null, 'un commerçant ne cherche pas dans la console');

-- ---------------------------------------------------------------------
-- 3. La mise en place, les contacts
-- ---------------------------------------------------------------------
reset role;
update public.produits set description_fr = '  ' where boutique_id = tests.id('A') and publie;
select tests.service();
select is((select (e -> 'detail' ->> 'sans_description')::int from jsonb_array_elements(public.console_mise_en_place(tests.id('A')) -> 'etapes') e where e ->> 'cle' = 'catalogue'),
  (select count(*)::int from public.produits where boutique_id = tests.id('A') and publie), 'les articles en vitrine sans description se comptent');
create temp table c as select e from jsonb_array_elements(public.console_contacts(tests.id('admin_plateforme'))) e where (e ->> 'id')::uuid = tests.id('A');
select is((select e ->> 'telephone' from c), '+21671000111', 'l''export sait à qui téléphoner');
select is((select e ->> 'matricule' from c), '1846223/K/A/M/000', 'son matricule');
select is((select e ->> 'prix' from c), '49000', 'ce que sa formule coûte');
select is((select e ->> 'reste' from c), '1073.190', 'et ce qui reste à payer');
select throws_ok(format($$ select public.console_contacts(%L) $$, tests.id('proprio_a')), '42501', null, 'les contacts restent à la console');

-- ---------------------------------------------------------------------
-- 4. Un prospect du site n'est plus « il »
-- ---------------------------------------------------------------------
select lives_ok($$ select public.site_demander('Atelier Nour', 'Nour', '20 111 222', null, null, null, null, null, 'essai260') $$, 'une demande laissée sur le site');
reset role;
select is((select prochaine_action from plateforme.prospects where nom = 'Atelier Nour'), 'À rappeler : une boutique demandée', 'la prochaine action ne suppose rien');

select * from finish();
rollback;
