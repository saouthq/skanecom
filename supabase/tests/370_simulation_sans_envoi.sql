-- =====================================================================
-- 370 · Une démonstration n'écrit à personne, et les files ne se bouchent
--       pas (…_simulation_sans_envoi) : simuler l'activité ne met rien en
--       file ; une ligne sans destinataire ne prend la place de personne ;
--       rien ne sort deux fois
-- =====================================================================
begin;
\ir outils.psql

select plan(20);

create function tests.file(p_boutique uuid default null) returns jsonb language sql security definer set search_path = '' as $$ select public.courriels_commandes_file(p_boutique, 10) $$;
create function tests.commande(p_boutique uuid, p_courriel text, p_tel text default '+21620111222', p_statut text default 'recue') returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.commandes (boutique_id, origine, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, total_millimes, sous_total_millimes)
  values (p_boutique, 'vitrine', 'Leïla Trabelsi', p_tel, p_courriel, '3 rue X', 'Sousse', 'sousse', 189000, 189000) returning id into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 1. Simuler : tout est allumé, et rien n'entre en file
-- ---------------------------------------------------------------------
insert into plateforme.boutiques (id, slug, nom, statut, demonstration) values (tests.nouvel_id('demo'), 'demo-370', 'Démo 370', 'active', true);
insert into public.produits (id, boutique_id, slug, nom_fr, publie) values (tests.nouvel_id('sac'), tests.id('demo'), 'sac-370', 'Sac 370', true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock, actif) values (tests.id('demo'), tests.id('sac'), 'SAC-370', 45000, 30, true);
-- Un prospect invité dans la démonstration, son téléphone allumé.
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('demo'), tests.id('inconnu'), 'proprietaire');
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth, nom)
values (tests.id('demo'), tests.id('inconnu'), 'https://fcm.googleapis.com/fcm/send/370', repeat('B', 87), repeat('a', 22), 'iPhone');
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('demo'), 'commande.courriels_client', 'true'), (tests.id('demo'), 'commande.courriel_equipe', 'true'), (tests.id('demo'), 'commande.messages_client', '"sms"')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;

select tests.service();
select ok((public.console_simuler_activite(tests.id('admin_plateforme'), tests.id('demo'), 7) ->> 'commandes')::int > 5, 'la simulation crée ses commandes');
reset role;
select is((select count(*) from public.courriels_commandes where boutique_id = tests.id('demo')), 0::bigint, 'aucun e-mail en file, ni au client ni à l''équipe');
select is((select count(*) from public.messages_commandes where boutique_id = tests.id('demo')), 0::bigint, 'aucun SMS vers un numéro tiré au hasard');
select is((select count(*) from plateforme.notifications where boutique_id = tests.id('demo')), 0::bigint, 'aucune notification sur le téléphone du prospect');
select is((select count(*) from public.courriels_equipe where boutique_id = tests.id('demo')), 0::bigint, 'aucune demande à annoncer');
select ok((select count(*) from public.commande_evenements where boutique_id = tests.id('demo')) > 10, 'l''histoire des commandes, elle, est bien écrite');

-- La garde s'enlève avec la simulation : une vraie commande d'essai prévient comme partout.
select tests.commande(tests.id('demo'), 'prospect@exemple.tn');
select is((select array_agg(evenement order by evenement) from public.courriels_commandes where boutique_id = tests.id('demo')), array['equipe', 'recue'], 'une commande passée à la main dans la démonstration écrit');
select is((select count(*) from public.messages_commandes where boutique_id = tests.id('demo')), 1::bigint, 'et envoie son message');
select is((select count(*) from plateforme.notifications where boutique_id = tests.id('demo')), 1::bigint, 'et sonne');
delete from public.courriels_commandes; delete from public.messages_commandes; delete from plateforme.notifications;

-- ---------------------------------------------------------------------
-- 2. La file de toutes les boutiques va plus loin que les lignes sans adresse
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriels_client', 'true'), (tests.id('B'), 'commande.courriels_client', 'true'), (tests.id('A'), 'commande.courriel_equipe', 'false'), (tests.id('B'), 'commande.courriel_equipe', 'false')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select count(tests.commande(tests.id('A'), null)) from generate_series(1, 65);
select count(tests.commande(tests.id('B'), 'client' || n || '@exemple.tn')) from generate_series(1, 12) n;
select is((select count(*) from public.courriels_commandes where etat = 'a_envoyer'), 77::bigint, '65 lignes sans adresse, puis 12 vraies');

create temp table tour1 as select x ->> 'id' as id, x #>> '{a,0}' as a from jsonb_array_elements(tests.file()) x;
select is((select count(*) from tour1), 10::bigint, 'le premier tour rend dix envois, derrière les 65 lignes sans adresse');
select is((select count(*) from public.courriels_commandes where etat = 'sans_adresse'), 65::bigint, 'les 65 sont classées, une fois pour toutes');
create temp table tour2 as select x ->> 'id' as id, x #>> '{a,0}' as a from jsonb_array_elements(tests.file()) x;
select is((select count(*) from tour2), 2::bigint, 'le deuxième tour rend les deux derniers');
select is((select count(distinct a) from (select a from tour1 union all select a from tour2) x), 12::bigint, 'aucun ne sort deux fois');
select is(tests.file(), '[]'::jsonb, 'le troisième ne rend rien : la file s''arrête d''elle-même');
select is((select max(essais) from public.courriels_commandes), 1, 'chacun essayé une seule fois');

-- ---------------------------------------------------------------------
-- 3. Les autres files aussi
-- ---------------------------------------------------------------------
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.messages_client', '"sms"'), (tests.id('B'), 'commande.messages_client', '"sms"')
on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select count(tests.commande(tests.id('A'), null, 'inconnu')) from generate_series(1, 15);
select tests.commande(tests.id('B'), null, '+21655111222');
select is((select jsonb_array_length(public.messages_commandes_file(null, 10))), 1, 'un SMS passe derrière quinze numéros illisibles');
-- Quinze notifications dont plus aucun appareil ne veut, puis une qui en a un.
insert into plateforme.appareils (boutique_id, user_id, endpoint, p256dh, auth, nom)
values (tests.id('B'), tests.id('proprio_b'), 'https://fcm.googleapis.com/fcm/send/371', repeat('B', 87), repeat('a', 22), 'iPhone');
insert into plateforme.notifications (boutique_id, genre, cible) select tests.id('A'), 'commande', tests.id('commande_a') from generate_series(1, 25);
insert into plateforme.notifications (boutique_id, genre, cible) values (tests.id('B'), 'commande', tests.id('commande_ab_b'));
select is((select jsonb_array_length(public.push_file(null, 10))), 1, 'une notification passe derrière vingt-cinq sans appareil');
insert into public.courriels_equipe (boutique_id, genre, cible) select tests.id('A'), 'devis', gen_random_uuid() from generate_series(1, 15);
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, statut) values (tests.id('B'), tests.id('fiche_client_ab_b'), 'Bâti Plus', 'demande');
insert into public.courriels_equipe (boutique_id, genre, cible) select tests.id('B'), 'compte_pro', id from public.comptes_pro where boutique_id = tests.id('B')
on conflict (genre, cible) where etat = 'a_envoyer' do nothing;
select is((select jsonb_array_length(public.courriels_equipe_file(null, 10))), 1, 'une demande passe derrière quinze qui n''ont plus d''objet');
select ok(not has_function_privilege('service_role', 'private.simulation_sans_envoi()', 'execute'), 'la garde ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
