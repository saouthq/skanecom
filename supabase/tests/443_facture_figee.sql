-- =====================================================================
-- 443 · Une facture faite se relit comme le jour où elle a été faite
--       (alpha, Nadia N112, Mourad N099, clients N081, console N120) :
--       elle porte les règles de sa feuille et son logo ; rien de ce qui
--       change ensuite dans la boutique ne l'atteint ; le journal et le
--       tableur disent qui paie le timbre de chacune ; et le règlement
--       d'aujourd'hui se lit à côté.
--       (le rendu, au mot près : tests/unitaires/factures-figees.test.ts)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale, matricule_fiscal) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL', '1234567A/M/000');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'paiement.echeance', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'facture.timbre_millimes', '1000'), (tests.id('A'), 'facture.mention', '"Merci. RIB 08 700"'),
  (tests.id('A'), 'legal.raison_sociale', '"Khelil SARL"'), (tests.id('A'), 'legal.adresse', '"Sfax"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.themes (boutique_id, code) values (tests.id('A'), 'technique') on conflict (boutique_id) do nothing;
create function tests.marque(p_fichier text) returns text language sql security definer as $$ select b.slug || '/marque/' || p_fichier from plateforme.boutiques b where b.id = tests.id('A') $$;
update public.themes set logo_chemin = tests.marque('logo-ancien.png'), logo_ratio = 3.2, logo_mode = 'masque' where boutique_id = tests.id('A');

create temp table n (nom text primary key, numero text);
grant all on n to authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;
create function tests.fac(p_nom text, p_genre text) returns public.factures language sql security definer as $$
  select f.* from public.factures f join public.commandes c on c.id = f.commande_id where c.boutique_id = tests.id('A') and c.numero = pg_temp.n(p_nom) and f.genre = p_genre $$;
create function tests.version_theme() returns integer language sql security definer as $$ select version from public.themes where boutique_id = tests.id('A') $$;
create function pg_temp.saisit(p_nom text, p_reglement jsonb default null) returns void language sql as $$
  insert into n select p_nom, public.gestion_saisir_commande(tests.id('A'), gen_random_uuid()::text, 'telephone', '{"nom": "Walid", "telephone": "20 000 001"}',
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)),
    '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}',
    case when p_reglement is null then '{}'::jsonb else jsonb_build_object('reglement', p_reglement) end, true, null, 106000) ->> 'numero' $$;

-- ---------------------------------------------------------------------
-- 1. Elle porte ses règles et son logo
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.saisit('credit', '{"moyen": "cheque", "delai": 30}');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('credit'));
select is((tests.fac('credit', 'facture')).contenu -> 'regles', '{"timbre": "boutique", "mention": "selon_reglement"}'::jsonb, 'une facture neuve dit ses règles : le timbre à la charge de la boutique');
select is((tests.fac('credit', 'facture')).contenu #> '{vendeur,logo}', jsonb_build_object('chemin', tests.marque('logo-ancien.png'), 'ratio', 3.2, 'mode', 'masque'), '… et garde son logo de ce jour-là');
create temp table avant as select public.gestion_facture(tests.id('A'), (tests.fac('credit', 'facture')).numero) as j;
select is((select j #>> '{regles,timbre}' from avant), 'boutique', 'la règle se lit aussi à côté du total, pour les listes');

-- ---------------------------------------------------------------------
-- 2. Tout change dans la boutique : la feuille, non
-- ---------------------------------------------------------------------
create temp table orphelins as select public.gestion_image_marque(tests.id('A'), tests.version_theme(), 'logo', jsonb_build_object('chemin', tests.marque('logo-neuf.png'), 'ratio', 1.5, 'mode', 'image')) as j;
select is((select j -> 'orphelins' from orphelins), '[]'::jsonb, 'le logo est remplacé : le fichier de l''ancien reste, une facture le porte');
select is((select public.gestion_image_marque(tests.id('A'), tests.version_theme(), 'logo', '{"chemin": null}') -> 'orphelins'), jsonb_build_array(tests.marque('logo-neuf.png')), 'celui qu''aucune facture ne porte s''en va');
reset role;
-- Le même geste depuis la console SkanEcom, qui pose aussi les logos.
update public.themes set logo_chemin = tests.marque('logo-ancien.png') where boutique_id = tests.id('A');
select is((public.console_image_marque(tests.id('admin_plateforme'), tests.id('A'), tests.version_theme(), 'logo', '{"chemin": null}') -> 'orphelins'), '[]'::jsonb, '… même remplacé par la console');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'facture.timbre_millimes', '0'), (tests.id('A'), 'facture.mention', '"Autre phrase"'), (tests.id('A'), 'legal.raison_sociale', '"Autre SARL"'),
  (tests.id('A'), 'legal.adresse', '"Gabès"'), (tests.id('A'), 'legal.matricule_fiscal', '"1111111A/A/M/000"'), (tests.id('A'), 'catalogue.tva_defaut', '"7"'), (tests.id('A'), 'contact.telephone', '"+21671000009"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update plateforme.boutiques set nom = 'Un autre nom' where id = tests.id('A');
update public.commandes set contact_nom = 'Quelqu''un d''autre', livraison_ligne1 = '9 rue ailleurs' where boutique_id = tests.id('A') and numero = pg_temp.n('credit');
update public.produits set tva = 13 where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is((select public.gestion_facture(tests.id('A'), (tests.fac('credit', 'facture')).numero) - '{email,telephone,hote,vitrine_ouverte}'::text[]), (select j - '{email,telephone,hote,vitrine_ouverte}'::text[] from avant),
  'identité, réglages, taux, client, logo : tout a changé dans la boutique, rien sur la facture');
reset role;
select is((public.facture_par_lien(tests.id('A'), (tests.fac('credit', 'facture')).jeton) -> 'contenu'), (select j -> 'contenu' from avant), '… ni sur le lien du client');
select is((public.facture_courriel(tests.id('A'), (tests.fac('credit', 'facture')).numero) -> 'contenu'), (select j -> 'contenu' from avant), '… ni dans l''e-mail renvoyé');
select throws_ok($$ update public.factures set contenu = contenu - 'regles' where boutique_id = tests.id('A') $$, '23514', null, 'sa règle ne s''efface pas');
select ok(exists (select 1 from private.photos_boutique(tests.id('A')) p where p.chemin = tests.marque('logo-ancien.png') and p.nom = 'marque/logo-des-factures-1.png'), 'l''ancien logo part avec les images que le commerçant emporte');

-- Sans logo, la feuille le sait : elle n'en prendra pas un posé plus tard.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'facture.timbre_millimes', '1000') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select pg_temp.saisit('porte');
select public.gestion_faire_facture(tests.id('A'), pg_temp.n('porte'));
select ok((tests.fac('porte', 'facture')).contenu -> 'vendeur' ? 'logo' and (tests.fac('porte', 'facture')).contenu #>> '{vendeur,logo}' is null, 'une boutique sans logo : la facture dit qu''elle n''en avait pas');

-- ---------------------------------------------------------------------
-- 3. Où en est le règlement aujourd'hui, à côté de la feuille
-- ---------------------------------------------------------------------
select is((select j -> 'aujourdhui' from avant) #>> '{reglement,echeance_le}', null, 'pas encore livrée : pas d''échéance');
select public.gestion_expedier(tests.id('A'), pg_temp.n('credit'), 'confirmee', 'Aramex', null);
select public.gestion_livrer(tests.id('A'), pg_temp.n('credit'), 'expediee');
select public.gestion_expedier(tests.id('A'), pg_temp.n('porte'), 'confirmee', 'Aramex', null);
select public.gestion_livrer(tests.id('A'), pg_temp.n('porte'), 'expediee');
reset role;
create function pg_temp.lien(p_nom text) returns jsonb language sql as $$ select public.facture_par_lien(tests.id('A'), (tests.fac(p_nom, 'facture')).jeton) $$;
select is((pg_temp.lien('credit') #>> '{aujourdhui,reglement,echeance_le}')::date, private.jour_tunis() + 30, 'livrée depuis : le client lit l''échéance sur son lien');
select is(pg_temp.lien('credit') #>> '{contenu,paiement,reglement,echeance_le}', null, '… et la feuille n''a pas bougé');
select tests.connecte('proprio_a');
select is((public.gestion_facture(tests.id('A'), (tests.fac('credit', 'facture')).numero) #>> '{aujourdhui,reglement,echeance_le}')::date, (now() at time zone 'Africa/Tunis')::date + 30, 'la boutique aussi, au-dessus de la feuille');
reset role;
select is(pg_temp.lien('porte') #>> '{aujourdhui,payee}', 'true', 'payée à la porte depuis : le lien le dit');
select is(pg_temp.lien('porte') #>> '{contenu,paiement,paye}', 'false', '… la feuille, non');

-- ---------------------------------------------------------------------
-- 4. Une facture d'avant : sans règle dite, le timbre s'ajoutait
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select pg_temp.saisit('ancienne');
reset role;
insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, ht_millimes, total_millimes, timbre_millimes, contenu)
select f.boutique_id, (select c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = pg_temp.n('ancienne')), 'facture', 2020, 1, 'FA-2020-0001', f.ht_millimes, f.total_millimes, 1000, (f.contenu - 'regles') #- '{vendeur,logo}'
  from tests.fac('credit', 'facture') f;
select tests.connecte('proprio_a');
create temp table registre as select public.gestion_factures(tests.id('A')) as j;
select is((select row(j ->> 'timbre_millimes', j ->> 'timbre_en_plus_millimes')::text from registre), '(3000,1000)', 'le journal : trois timbres, dont un que le client payait en plus');
select is((select x ->> 'regles' from registre, jsonb_array_elements(j -> 'documents') x where x ->> 'numero' = 'FA-2020-0001'), null, '… et cette ligne-là le dit');
select is((select string_agg(distinct (x ->> 'numero') || ' ' || (x ->> 'timbre_par'), ', ') from jsonb_array_elements(public.gestion_export_factures(tests.id('A'), current_date - 1, current_date + 1)) x where x ->> 'numero' in ('FA-2020-0001', (tests.fac('porte', 'facture')).numero)),
  (select string_agg(y, ', ' order by y) from (values ('FA-2020-0001 client'), ((tests.fac('porte', 'facture')).numero || ' boutique')) v(y)), 'le tableur dit qui paie le timbre de chacune');

-- ---------------------------------------------------------------------
-- 5. Un avoir : le vendeur et le logo de sa facture, les règles de son jour
-- ---------------------------------------------------------------------
select public.gestion_faire_avoir(tests.id('A'), pg_temp.n('ancienne'), null, 'Une erreur de nom');
select is((tests.fac('ancienne', 'avoir')).contenu -> 'regles', '{"timbre": "boutique", "mention": "selon_reglement"}'::jsonb, 'un avoir fait aujourd''hui suit les règles d''aujourd''hui');
select is((tests.fac('ancienne', 'avoir')).contenu -> 'vendeur', (tests.fac('ancienne', 'facture')).contenu -> 'vendeur', '… et le vendeur de sa facture, tel qu''elle le nommait');
select is((tests.fac('ancienne', 'facture')).contenu -> 'regles', null, 'l''ancienne facture, elle, n''a pas changé de règle');

select * from finish();
rollback;
