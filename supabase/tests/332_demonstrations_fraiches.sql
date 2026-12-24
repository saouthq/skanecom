-- =====================================================================
-- 332 · Les démonstrations restent fraîches : leur histoire avance, une
--       vraie boutique n'est jamais touchée
--       (…_demonstrations_fraiches ; alpha, console N081, N085)
-- =====================================================================
begin;
\ir outils.psql

select plan(30);

-- A devient une démonstration ; B reste une vraie boutique.
update plateforme.boutiques set demonstration = (id = tests.id('A'));

-- Les commandes du jeu d'essai sont d'aujourd'hui : reculées, elles ne retiennent plus l'histoire de la boutique.
update public.commandes set created_at = created_at - interval '90 days' where boutique_id in (tests.id('A'), tests.id('B'));

create temp table cle(nom text, id uuid);
grant all on cle to public;

-- Deux commandes chez A (il y a 40 et 25 jours), une chez B (25 jours) : posées à la main, sans ligne.
create function pg_temp.pose(p_nom text, p_boutique uuid, p_age interval, p_statut text) returns void language plpgsql as $$
declare c uuid;
begin
  insert into public.commandes (boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, total_millimes, created_at)
  select p_boutique, k.id, 'recue', 'Client ' || p_nom, '20111222', 'Rue 1', 'Tunis', 'tunis', 10000, 10000, now() - p_age from public.clients k where k.boutique_id = p_boutique limit 1
  returning id into c;
  if p_statut <> 'recue' then update public.commandes set statut = 'confirmee' where id = c; end if;
  if p_statut = 'livree' then
    update public.commandes set statut = 'expediee' where id = c;
    update public.commandes set statut = 'livree' where id = c;
    update public.commandes set confirmee_at = created_at + interval '1 day', expediee_at = created_at + interval '2 days', livree_at = created_at + interval '4 days' where id = c;
  end if;
  insert into cle values (p_nom, c);
end $$;
select pg_temp.pose('vieille', tests.id('A'), interval '40 days 3 hours', 'livree');
select pg_temp.pose('derniere', tests.id('A'), interval '25 days 3 hours', 'recue');
select pg_temp.pose('vraie', tests.id('B'), interval '25 days 3 hours', 'recue');
create function pg_temp.c(p_nom text) returns public.commandes language sql as $$ select * from public.commandes where id = (select id from cle where nom = p_nom) $$;
create temp table vraie_avant as select (pg_temp.c('vraie')).created_at as le;
create temp table files_avant as select (select count(*) from public.courriels_commandes) as courriels, (select count(*) from public.commande_evenements) as evenements,
  (select count(*) from public.stock_mouvements) as mouvements;

-- Ce qui est prévu, et ce qui n'est pas arrivé.
insert into public.codes_promo (boutique_id, code, type, valeur, debut, fin) values (tests.id('A'), 'FRAIS332', 'pourcentage', 10, now() - interval '30 days', now() + interval '2 days');
insert into public.objectifs_mois (boutique_id, mois, montant_millimes) values (tests.id('A'), (date_trunc('month', now() at time zone 'Africa/Tunis') - interval '1 month')::date, 5000000);

-- La facture de la vieille commande, et son avoir (…_facture_simple) : faits il y a 35 jours.
insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, ht_millimes, total_millimes, emise_le, contenu)
select c.boutique_id, c.id, 'facture', 2026, 1, 'FA-2026-0001', 10000, 10000, now() - interval '35 days', jsonb_build_object('taux', '[{"taux": null, "ttc": 10000, "ht": 10000}]'::jsonb, 'commande', jsonb_build_object('numero', c.numero, 'cree_le', c.created_at, 'livree_le', c.livree_at), 'paiement', jsonb_build_object('mode', 'echeance', 'reglement', jsonb_build_object('delai', 60, 'echeance_le', (now() - interval '10 days')::date))) from pg_temp.c('vieille') c;
insert into public.factures (boutique_id, commande_id, genre, annee, rang, numero, origine_id, motif, ht_millimes, total_millimes, emise_le, contenu)
select f.boutique_id, f.commande_id, 'avoir', 2026, 1, 'AV-2026-0001', f.id, 'Retour du client', 4000, 4000, now() - interval '30 days', f.contenu || jsonb_build_object('facture', jsonb_build_object('numero', f.numero, 'emise_le', f.emise_le), 'rendu', jsonb_build_object('mode', 'especes', 'le', now() - interval '31 days', 'code', null)) from public.factures f where f.numero = 'FA-2026-0001';

-- Soixante jours de visites chez A, arrêtées il y a dix jours ; hier, deux vraies.
insert into public.vitrine_visites (boutique_id, jour, empreinte, entree, appareil)
select tests.id('A'), (now() at time zone 'Africa/Tunis')::date - j, sha256(convert_to(j || '-' || n, 'UTF8')), '/', 'telephone' from generate_series(10, 60) j, generate_series(1, 20) n;
insert into public.vitrine_visites (boutique_id, jour, empreinte, entree, appareil)
select tests.id('A'), (now() at time zone 'Africa/Tunis')::date - 1, sha256(convert_to('vraie-' || n, 'UTF8')), '/produit', 'ordinateur' from generate_series(1, 2) n;

-- ------------------------------------------------------------
-- 1. Qui a le droit
-- ------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.demonstrations_rafraichir(integer)', 'execute'), 'un visiteur ne peut pas l''appeler');
select ok(not has_function_privilege('authenticated', 'public.demonstrations_rafraichir(integer)', 'execute'), 'un compte non plus');
select ok(has_function_privilege('service_role', 'public.demonstrations_rafraichir(integer)', 'execute'), 'la tâche de fond, oui');
select throws_ok(format('select private.demonstration_avancer(%L, 3)', tests.id('B')), '42501', null, 'une vraie boutique : refusé, même demandé exprès');

insert into plateforme.facturation_liens (boutique_id, client, raison_sociale) values (tests.id('A'), gen_random_uuid(), 'Vraie cliente SARL');
select is(public.demonstrations_rafraichir() ->> 'faites', '0', 'reliée à une facturation, même marquée démonstration : on n''y touche pas');
select ok((pg_temp.c('derniere')).created_at < now() - interval '24 days', 'sa dernière commande garde sa vraie date');
delete from plateforme.facturation_liens where boutique_id = tests.id('A');

-- ------------------------------------------------------------
-- 2. L'histoire avance d'un bloc
-- ------------------------------------------------------------
select is(public.demonstrations_rafraichir() ->> 'faites', '1', 'une seule boutique à rafraîchir : la démonstration');
select ok((pg_temp.c('derniere')).created_at between now() - interval '3 hours 1 minute' and now(), 'la dernière commande date d''aujourd''hui, à son heure');
select is((pg_temp.c('derniere')).created_at - (pg_temp.c('vieille')).created_at, interval '15 days', 'l''écart entre deux commandes reste le même');
select is((pg_temp.c('vieille')).livree_at - (pg_temp.c('vieille')).created_at, interval '4 days', 'et celui entre la commande et la livraison');
select is((pg_temp.c('derniere')).statut, 'recue', 'aucun statut ne change');
select is((pg_temp.c('derniere')).confirmee_at, null, 'ce qui n''est pas arrivé n''est toujours pas arrivé');
select is((select fin::date from public.codes_promo where code = 'FRAIS332'), (now() + interval '27 days')::date, 'la fin d''un code avance aussi, dans le futur');
select is((select count(*)::int from public.commande_evenements e where e.boutique_id = tests.id('A') and e.created_at > now()), 0, 'rien de passé ne tombe dans le futur');
select is((select montant_millimes from public.objectifs_mois where boutique_id = tests.id('A') and mois = date_trunc('month', now() at time zone 'Africa/Tunis')::date), 5000000::bigint, 'l''objectif se reporte sur le mois en cours');
select is((select string_agg(f.numero || ' ' || (now() - f.emise_le) || ' ' || (f.contenu #>> '{commande,cree_le}' = to_jsonb(c.created_at) #>> '{}') || ' ' || (f.contenu #>> '{commande,livree_le}' = to_jsonb(c.livree_at) #>> '{}'), ', ' order by f.genre desc)
             from public.factures f join public.commandes c on c.id = f.commande_id where f.boutique_id = tests.id('A')),
  'FA-2026-0001 10 days true true, AV-2026-0001 5 days true true', 'une facture faite pour la montrer suit sa commande : ni son numéro, ni son montant ne changent');
select is((select f.contenu -> 'facture' ->> 'numero' || ' ' || (now() - (f.contenu #>> '{facture,emise_le}')::timestamptz) || ' ' || (f.contenu #>> '{rendu,mode}') || ' ' || (now() - (f.contenu #>> '{rendu,le}')::timestamptz) from public.factures f where f.numero = 'AV-2026-0001' and f.boutique_id = tests.id('A')),
  'FA-2026-0001 10 days especes 6 days', 'l''avoir aussi, avec la date de sa facture et celle du remboursement');
select is((select f.contenu #> '{paiement,reglement}' from public.factures f where f.numero = 'FA-2026-0001' and f.boutique_id = tests.id('A')), jsonb_build_object('delai', 60, 'echeance_le', (now() + interval '15 days')::date), 'son échéance avance aussi, dans le futur');
select throws_ok($$ update public.factures set emise_le = now() where numero = 'FA-2026-0001' $$, '23514', null, 'hors de ce rafraîchissement, même d''une démonstration, une facture ne bouge pas');

-- ------------------------------------------------------------
-- 3. Ni e-mail, ni ligne d'historique, ni mouvement ; la vraie boutique intacte
-- ------------------------------------------------------------
select is((select count(*) from public.courriels_commandes), (select courriels from files_avant), 'aucun e-mail ne part');
select is((select count(*) from public.commande_evenements), (select evenements from files_avant), 'aucune ligne d''historique ajoutée');
select is((select count(*) from public.stock_mouvements), (select mouvements from files_avant), 'aucun mouvement de stock');
select is((pg_temp.c('vraie')).created_at, (select le from vraie_avant), 'la vraie boutique n''a pas bougé');

-- ------------------------------------------------------------
-- 4. Les visites
-- ------------------------------------------------------------
select is((select count(*)::int from public.vitrine_visites where boutique_id = tests.id('A') and jour = (now() at time zone 'Africa/Tunis')::date - 5), 20, 'un jour vide se remplit d''après le même jour, quatre semaines plus tôt');
select is((select count(*)::int from public.vitrine_visites where boutique_id = tests.id('A') and jour = (now() at time zone 'Africa/Tunis')::date - 1), 22, 'hier : les vraies visites restent, les autres s''ajoutent');
select is((select count(*)::int from public.vitrine_visites where boutique_id = tests.id('A') and jour >= (now() at time zone 'Africa/Tunis')::date), 0, 'aujourd''hui n''est pas inventé');
select is((select count(*)::int from public.vitrine_visites where boutique_id = tests.id('B')), 0, 'la vraie boutique n''a pas une visite de plus');

-- ------------------------------------------------------------
-- 5. Rejoué : plus rien à faire ; une démonstration sans histoire non plus
-- ------------------------------------------------------------
select is(public.demonstrations_rafraichir() ->> 'faites', '0', 'une heure après : rien à faire');
delete from public.vitrine_visites where boutique_id = tests.id('A');
update plateforme.boutiques set demonstration = true where id = tests.id('B');
select is(public.demonstrations_rafraichir() -> 'boutiques', (select jsonb_build_array(slug) from plateforme.boutiques where id = tests.id('B')), 'marquée démonstration, B avance à son tour');
select is(private.demonstration_visites(tests.id('A')), 0, 'sans visites au départ, on n''en invente pas');

select * from finish();
rollback;
