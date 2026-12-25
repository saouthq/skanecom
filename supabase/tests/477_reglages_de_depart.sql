-- =====================================================================
-- 477 · Les réglages de départ, d'où que vienne la boutique (…_reglages_de_depart) :
--       créée à la console, démonstration devenue cliente, copiée sur une autre
-- =====================================================================
begin;
\ir outils.psql

select plan(13);

select tests.cree_utilisateur('admin477');
insert into plateforme.administrateurs (user_id, role) values (tests.id('admin477'), 'super_admin');
create function pg_temp.departs(p_boutique uuid) returns text language sql as $$
  select string_agg(r.cle || '=' || (r.valeur #>> '{}'), ' ' order by r.cle) from public.reglages r
   where r.boutique_id = p_boutique and r.cle in ('commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client', 'commande.prevenir_demande', 'commande.rappel_equipe_jours', 'contact.adresse_visite') $$;
create function pg_temp.regle(p_boutique uuid, p_cle text, p_valeur jsonb) returns void language sql as $$
  insert into public.reglages (boutique_id, cle, valeur) values (p_boutique, p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;

-- Créée à la console.
create temp table neuve as select public.console_creer_boutique(tests.id('admin477'), 'essai-477', 'Essai 477', 'essai-477.exemple.tn') as id;
select is(pg_temp.departs((select id from neuve)),
  'commande.annulation_client=true commande.courriel_equipe=true commande.courriels_client=true commande.prevenir_demande=true commande.rappel_equipe_jours=2 contact.adresse_visite=false',
  'une boutique créée à la console : prévenue, joignable, et son rappel à deux jours');
select is((select count(*)::int from public.reglages where boutique_id = (select id from neuve) and updated_by = tests.id('admin477')), 6, 'par qui l''a créée');

-- Une démonstration : rien de tout cela, jusqu'à ce qu'elle devienne cliente.
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('demo'), 'demo-477', 'Démo 477', 'active', true), (tests.nouvel_id('demo_reglee'), 'demo-477-b', 'Démo 477 b', 'active', true);
insert into public.themes (boutique_id, code, version) values (tests.id('demo'), 'editorial', 1), (tests.id('demo_reglee'), 'editorial', 1) on conflict do nothing;
select is(pg_temp.departs(tests.id('demo')), null, 'une démonstration n''écrit à personne');
select pg_temp.regle(tests.id('demo_reglee'), 'commande.annulation_client', 'false');
select pg_temp.regle(tests.id('demo_reglee'), 'commande.rappel_equipe_jours', '"jamais"');
select lives_ok(format($$ select public.console_devient_cliente(%L, %L) $$, tests.id('admin477'), tests.id('demo')), 'elle devient cliente');
select is(pg_temp.departs(tests.id('demo')), pg_temp.departs((select id from neuve)), 'devenue cliente, elle part comme une boutique neuve : sa première commande prévient quelqu''un');
select public.console_devient_cliente(tests.id('admin477'), tests.id('demo_reglee'));
select is((select string_agg(cle || '=' || (valeur #>> '{}'), ' ' order by cle) from public.reglages where boutique_id = tests.id('demo_reglee') and cle in ('commande.annulation_client', 'commande.rappel_equipe_jours')),
  'commande.annulation_client=false commande.rappel_equipe_jours=jamais', 'ce qu''on avait déjà réglé chez elle reste, même « non »');

-- Copiée sur une autre : sa configuration, ni son identité, ni ses réponses, ni ses dates.
select pg_temp.regle(tests.id('A'), x.cle, x.valeur) from (values ('catalogue.tva_defaut', '"19"'::jsonb), ('livraison.ouvrir_colis', '"oui"'), ('vitrine.annonce', '"Soldes jusqu''à dimanche"'), ('vitrine.annonce_jusquau', '"2027-03-07"'),
  ('livraison.adresse_expediteur', '"12 rue de Rome, Tunis"'), ('seo.titre', '"Essai A, bagages en Tunisie"'), ('seo.google_verification', '"abcDEF123_-abcDEF123_-abcDEF123_-abcDEF12345"'),
  ('livraison.mode_frais', '"zone"'), ('stock.seuil_alerte', '7')) x(cle, valeur);
select lives_ok(format($$ select public.console_cloner_configuration(%L, %L, %L) $$, tests.id('admin477'), tests.id('A'), (select id from neuve)), 'la neuve reprend la configuration de l''Essai A');
create function pg_temp.lu(p_cle text) returns text language sql as $$ select valeur #>> '{}' from public.reglages where boutique_id = (select id from neuve) and cle = p_cle $$;
select is(concat_ws(' ', pg_temp.lu('livraison.mode_frais'), pg_temp.lu('stock.seuil_alerte')), 'zone 7', 'sa façon de livrer et son alerte de stock');
select is(coalesce(pg_temp.lu('catalogue.tva_defaut'), pg_temp.lu('livraison.ouvrir_colis')), null, 'ni sa TVA, ni « ouvrir le colis » : la nouvelle répondra pour elle');
select is(coalesce(pg_temp.lu('vitrine.annonce'), pg_temp.lu('vitrine.annonce_jusquau')), null, 'ni son annonce, ni le dernier jour de cette annonce');
select is(coalesce(pg_temp.lu('livraison.adresse_expediteur'), pg_temp.lu('seo.titre'), pg_temp.lu('seo.google_verification')), null, 'ni son adresse sur les bordereaux, ni ce que Google lit d''elle');
select is((select count(*)::int from public.reglages where boutique_id = tests.id('A') and cle in ('catalogue.tva_defaut', 'livraison.ouvrir_colis', 'seo.titre')), 3, 'l''Essai A garde tout');

select is((select string_agg(r, ' ') from unnest(array['anon', 'authenticated']) r where has_function_privilege(r, 'private.reglages_de_depart(uuid, uuid)', 'execute')), null, 'personne n''appelle les réglages de départ directement');

select * from finish();
rollback;
