-- =====================================================================
-- 299 · Un diagnostic qui lit de quoi juger (N054), les commandes qu'on ne traite
--       plus (clients N041), et les détails de la console
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

-- 1. Le diagnostic : la livraison au tarif unique, le paiement, la précommande, la vitrine seule en panne.
create function tests.diag(p_quoi text) returns jsonb language sql stable as $$ select public.console_diagnostic(tests.id('admin_plateforme'), tests.id('A')) #> p_quoi::text[] $$;
grant execute on function tests.diag(text) to service_role;
select tests.service();
select is(tests.diag('{livraison}'), '{"zones": 1, "mode": "zone", "tarif": 7000, "hors_zone": 23, "site_vitrine": false}'::jsonb, 'A livre par zone : une zone, vingt-trois gouvernorats au tarif unique');
select is(tests.diag('{paiement}'), '{"module": false, "actif": false, "compte": false, "mode": null, "livraison": true}'::jsonb, 'et se paie à la livraison');
reset role;
update public.reglages set valeur = '"fixe"' where boutique_id = tests.id('A') and cle = 'livraison.mode_frais';
delete from public.zones_livraison where boutique_id = tests.id('A');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.cod_actif', 'false'), (tests.id('A'), 'catalogue.precommandes', 'true');
update public.variantes set actif = false where boutique_id = tests.id('A') and stock > 0 and id <> tests.id('variante_a');
alter table public.variantes disable trigger user;
update public.variantes set stock = 0 where id = tests.id('variante_a');
alter table public.variantes enable trigger user;
insert into public.arrivages (id, boutique_id, nom, date_prevue, statut) values (tests.nouvel_id('arrivage'), tests.id('A'), 'Conteneur', current_date + 10, 'attendu');
insert into public.arrivage_lignes (boutique_id, arrivage_id, variante_id, quantite) values (tests.id('A'), tests.id('arrivage'), tests.id('variante_a'), 10);
insert into plateforme.incidents (cle, genre, boutique_id, cible) values ('x', 'courriels', tests.id('A'), 'e-mails'), ('y', 'commandes', tests.id('A'), 'commandes');
select tests.service();
select is(tests.diag('{livraison,mode}'), '"fixe"'::jsonb, 'au tarif unique, sans zone : le diagnostic le sait');
select is(tests.diag('{paiement,livraison}'), 'false'::jsonb, 'le paiement à la livraison coupé se voit');
select is(tests.diag('{catalogue}'), '{"publies": 1, "en_stock": 0, "precommande": 1}'::jsonb, 'épuisé, mais un arrivage annoncé : il se commande d''avance');
select is(tests.diag('{pannes}'), '1'::jsonb, 'une file d''e-mails est une panne');
select is(tests.diag('{pannes_vitrine}'), '0'::jsonb, 'mais pas de la vitrine');
reset role;

-- 2. Les commandes qui attendent l'équipe.
update public.commandes set created_at = now() - interval '5 days' where id = tests.id('commande_a');
update public.commandes set statut = 'confirmee', confirmee_at = now() - interval '4 days' where id = tests.id('commande_ab_a');
delete from public.commande_evenements where boutique_id = tests.id('A');
insert into public.commande_evenements (boutique_id, commande_id, statut_apres, auteur_id, created_at) values
  (tests.id('A'), tests.id('commande_ab_a'), 'confirmee', tests.id('confirm_a'), now() - interval '4 days'),
  (tests.id('A'), tests.id('commande_a'), 'recue', tests.id('client_a'), now() - interval '1 hour');
select is(private.commandes_en_attente(tests.id('A')) - 'preparer_depuis' - 'dernier_geste', '{"a_preparer": 1}'::jsonb, 'une commande confirmée attend de partir');
select is((private.commandes_en_attente(tests.id('A')) ->> 'dernier_geste')::timestamptz, now() - interval '4 days', 'le dernier geste est celui de l''équipe, pas celui d''un client');
select tests.service();
select is((select x -> 'commandes' ->> 'a_preparer' from jsonb_array_elements(public.console_pilotage()) x where x ->> 'slug' = 'essai-a'), '1', 'l''accueil le lit');
reset role;
update public.commandes set en_attente_arrivage = true where id = tests.id('commande_ab_a');
select is(private.commandes_en_attente(tests.id('A')) ->> 'a_preparer', '0', 'celle qui attend un arrivage n''attend pas l''équipe');
update public.commandes set en_attente_arrivage = false where id = tests.id('commande_ab_a');

-- 3. La surveillance de l'heure l'écrit, une fois, puis quand c'est reparti.
create function tests.passage() returns jsonb language plpgsql as $$
declare v bigint;
begin
  insert into plateforme.surveillance_passages (declencheur) values ('heure') returning id into v;
  return public.surveillance_incidents(v);
end $$;
grant execute on function tests.passage() to service_role;
create function tests.commandes_dites(p jsonb, p_quoi text) returns jsonb language sql stable as $$
  select jsonb_agg(x) from jsonb_array_elements(p -> p_quoi) x where x ->> 'genre' = 'commandes' and x -> 'boutique' ->> 'slug' like 'essai-%' $$;
delete from plateforme.incidents;
create temp table p1 as select tests.passage() as j;
select is((select tests.commandes_dites(j, 'ouverts') -> 0 ->> 'detail' from p1), format('1 à confirmer depuis le %s, 1 à préparer depuis le %s. Dernier geste de son équipe le %s',
  to_char((now() - interval '5 days') at time zone 'Africa/Tunis', 'DD/MM'), to_char((now() - interval '4 days') at time zone 'Africa/Tunis', 'DD/MM'), to_char((now() - interval '4 days') at time zone 'Africa/Tunis', 'DD/MM')),
  'cinq jours sans réponse : un incident, avec ce qui attend et le dernier geste');
select is((select jsonb_array_length(tests.commandes_dites(j, 'ouverts')) from p1), 1, 'une seule boutique est concernée');
update plateforme.incidents set alerte_ouverture_le = now() where genre = 'commandes';
select is(tests.commandes_dites(tests.passage(), 'ouverts'), null, 'annoncé une fois, pas toutes les heures');
update public.commandes set statut = 'expediee' where id = tests.id('commande_ab_a');
update public.commandes set statut = 'confirmee', confirmee_at = now() where id = tests.id('commande_a');
select is(jsonb_array_length(tests.commandes_dites(tests.passage(), 'retablis')), 1, 'l''équipe s''y est remise : rétabli');
update public.commandes set statut = 'recue' where id = tests.id('commande_a');
update plateforme.boutiques set demonstration = true where id = tests.id('A');
select is(tests.commandes_dites(tests.passage(), 'ouverts'), null, 'une démonstration ne dérange personne');

select * from finish();
rollback;
