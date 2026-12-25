-- =====================================================================
-- 431 · Un colis en retard se dit en retard, et une commande qui n'arrive
--       pas dit laquelle des histoires est la sienne (alpha, clients N066,
--       N071, N072 ; …_colis_en_retard_et_non_livres)
-- =====================================================================
begin;
\ir outils.psql

select plan(43);

create temporary table n as select numero from public.commandes where id = tests.id('commande_a'); grant select on n to public;
create function pg_temp.regle(p_cle text, p_valeur text) returns void language sql security definer as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur::jsonb) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
create function pg_temp.vue(p text default 'commande_a') returns jsonb language sql security definer as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id(p)) $$;
create function pg_temp.arrivee() returns date language sql security definer as $$ select private.arrivee_prevue(c) from public.commandes c where c.id = tests.id('commande_a') $$;
create function pg_temp.dit(p_genre text, p_mot text default 'Bonjour') returns text language sql as $$
  select coalesce(r ->> 'raison', r ->> 'ok') from public.demander_a_la_boutique(tests.id('A'), (select numero from n), jsonb_build_object('genre', p_genre, 'message', p_mot)) r $$;
-- Une commande de plus, pareille à celle d'Amel, menée jusqu'où il faut.
create function pg_temp.commande(p_nom text, p_statut text, p_champs text default '') returns void language plpgsql security definer as $$
begin
  insert into public.commandes (id, boutique_id, client_id, statut, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, sous_total_millimes, frais_livraison_millimes, total_millimes)
    select tests.nouvel_id(p_nom), c.boutique_id, c.client_id, 'recue', c.contact_nom, c.contact_telephone, c.livraison_ligne1, c.livraison_ville, c.livraison_gouvernorat, 35000, 8000, 43000 from public.commandes c where c.id = tests.id('commande_a');
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
    values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 35000, 1, 35000);
  if p_statut <> 'recue' then update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); end if;
  if p_statut = 'expediee' then update public.commandes set statut = 'expediee' where id = tests.id(p_nom); end if;
  if p_champs <> '' then execute format('update public.commandes set %s where id = %L', p_champs, tests.id(p_nom)); end if;
end $$;

select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 50, 'reception', 'Pour le jeu d''essai');
reset role;

-- ---------------------------------------------------------------------
-- 1. Le dernier jour annoncé : le même que l'application (tests unitaires,
--    racine-2-livraison : les cinq cas y sont repris)
-- ---------------------------------------------------------------------
delete from public.zones_gouvernorats where boutique_id = tests.id('A');
select is(pg_temp.arrivee(), null, 'reçue, sans délai : aucune date');
select pg_temp.regle('livraison.delai_ailleurs', '"2-4"');
update public.commandes set statut = 'confirmee' where id = tests.id('commande_a');
update public.commandes set confirmee_at = '2027-01-18 10:00+01' where id = tests.id('commande_a');
select is(pg_temp.arrivee(), '2027-01-22'::date, 'confirmée le lundi 18 janvier, 2 à 4 jours : vendredi 22');
select pg_temp.regle('livraison.jours_fermes', '"2027-01-21/2027-01-21 Inventaire"');
select is(pg_temp.arrivee(), '2027-01-25'::date, 'fermée le jeudi 21 : lundi 25');
select pg_temp.regle('livraison.jours_fermes', '""');
update public.commandes set confirmee_at = '2027-01-17 23:30+00' where id = tests.id('commande_a');
select is(pg_temp.arrivee(), '2027-01-22'::date, 'dimanche 23 h 30 à Londres, c''est lundi à Tunis');
select pg_temp.regle('livraison.delai_ailleurs', '"1-2"');
update public.commandes set confirmee_at = '2026-12-30 10:00+01' where id = tests.id('commande_a');
select is(pg_temp.arrivee(), '2027-01-04'::date, 'le 1er janvier ne compte pas, ni le week-end : lundi 4');
select pg_temp.regle('livraison.jours_feries', 'false');
select is(pg_temp.arrivee(), '2027-01-01'::date, 'une boutique qui livre les jours de fête : le 1er');
select pg_temp.regle('livraison.jours_feries', 'true');
select pg_temp.regle('livraison.jours_fermes', '"2026-12-28/2027-01-10 Vacances"');
select is(pg_temp.arrivee(), '2027-01-12'::date, 'fermée deux semaines : le compte reprend à la réouverture');
select pg_temp.regle('livraison.jours_fermes', '""');

-- ---------------------------------------------------------------------
-- 2. « Je n'en veux plus » : une demande, trois jours après la date
-- ---------------------------------------------------------------------
create function pg_temp.partie_il_y_a(p_jours integer) returns void language sql security definer as $$
  update public.commandes set confirmee_at = now() - make_interval(days => p_jours + 1), expediee_at = now() - make_interval(days => p_jours) where id = tests.id('commande_a') $$;
update public.commandes set statut = 'expediee' where id = tests.id('commande_a');
select pg_temp.partie_il_y_a(1);
select ok(not pg_temp.vue() -> 'peut_dire' ? 'plus_voulue', 'partie hier : le bouton n''est pas là');
select tests.connecte('client_a');
select is(pg_temp.dit('plus_voulue'), 'tot', 'et la base le dit trop tôt');
reset role;
select pg_temp.partie_il_y_a(25);
select ok(pg_temp.vue() -> 'peut_dire' ?& '{retard,plus_voulue}', 'trois semaines après : il peut dire « en retard » ou « je n''en veux plus »');
select tests.connecte('client_a');
select is(pg_temp.dit('plus_voulue', 'J''ai acheté ailleurs.'), 'true', 'il le dit');
select is(pg_temp.dit('plus_voulue'), 'true', 'deux clics : c''est encore oui');
select is(pg_temp.dit('retard'), 'autre', 'et plus « où est mon colis » en même temps');
select is(pg_temp.dit('message', 'Merci de me rappeler.'), 'true', 'mais il peut encore écrire');
reset role;
select is((select count(*)::int from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'plus_voulue'), 1, 'une seule demande pour la boutique');
select is((select statut::text from public.commandes where id = tests.id('commande_a')), 'expediee', 'rien n''est annulé : le colis est dehors');
select tests.connecte('proprio_a');
select is(public.gestion_suites(tests.id('A')) #>> '{plus_voulue,numero}', (select numero from n), 'la boutique le voit dans « Aujourd''hui »');
reset role;
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('commande_a');
select ok((select traitee_le is not null from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'plus_voulue'), 'le colis revient : la demande a eu sa suite');

-- Sans délai annoncé : dix jours après le départ.
select pg_temp.regle('livraison.delai_ailleurs', '""');
select pg_temp.commande('sans_date', 'expediee', $$expediee_at = now() - interval '9 days'$$);
select ok(not pg_temp.vue('sans_date') -> 'peut_dire' ? 'plus_voulue', 'aucun délai annoncé, partie il y a neuf jours : pas encore');
update public.commandes set expediee_at = now() - interval '10 days' where id = tests.id('sans_date');
select ok(pg_temp.vue('sans_date') -> 'peut_dire' ? 'plus_voulue', 'dix jours : oui');
-- Au magasin, rien ne tarde.
update public.commandes set mode_livraison = 'retrait' where id = tests.id('sans_date');
select ok(not pg_temp.vue('sans_date') -> 'peut_dire' ? 'plus_voulue', 'à retirer au magasin : non');

-- ---------------------------------------------------------------------
-- 3. Confirmée comment
-- ---------------------------------------------------------------------
create function pg_temp.appel(p_nom text, p_canal text, p_resultat text) returns void language sql security definer as $$
  insert into public.confirmations (boutique_id, commande_id, canal, resultat) values (tests.id('A'), tests.id(p_nom), p_canal::public.canal_confirmation, p_resultat::public.resultat_confirmation) $$;
select pg_temp.regle('commande.mode_confirmation', '"telephonique"');
select pg_temp.commande('z_appel', 'recue');
select is(pg_temp.vue('z_appel') -> 'confirmation', 'null'::jsonb, 'reçue : rien à dire');
select pg_temp.appel('z_appel', 'appel', 'injoignable');
select pg_temp.appel('z_appel', 'appel', 'confirmee');
update public.commandes set statut = 'confirmee' where id = tests.id('z_appel');
select is(pg_temp.vue('z_appel') #>> '{confirmation,par}', 'appel', 'confirmée au téléphone : la page le dit');
select isnt(pg_temp.vue('z_appel') #>> '{confirmation,le}', null, 'et quand');
select pg_temp.commande('z_whatsapp', 'recue');
select pg_temp.appel('z_whatsapp', 'whatsapp', 'confirmee');
update public.commandes set statut = 'confirmee' where id = tests.id('z_whatsapp');
select is(pg_temp.vue('z_whatsapp') #>> '{confirmation,par}', 'whatsapp', 'par WhatsApp : c''est « par WhatsApp », pas « par téléphone »');
select pg_temp.commande('z_sans', 'confirmee');
select is(pg_temp.vue('z_sans') -> 'confirmation', 'null'::jsonb, 'confirmée sans appel, pas encore partie : l''appel peut encore venir, on n''en dit rien');
update public.commandes set statut = 'expediee' where id = tests.id('z_sans');
select is(pg_temp.vue('z_sans') -> 'confirmation' -> 'par', 'null'::jsonb, 'partie sans appel : la page le dit');
select isnt(pg_temp.vue('z_sans') #>> '{confirmation,le}', null, 'avec le jour du départ');
select pg_temp.regle('commande.mode_confirmation', '"automatique"');
select is(pg_temp.vue('z_sans') -> 'confirmation', 'null'::jsonb, 'une boutique qui n''appelle pas n''avait rien promis');
select pg_temp.regle('commande.mode_confirmation', '"telephonique"');
update public.commandes set origine = 'manuelle', canal = 'telephone' where id = tests.id('z_sans');
select is(pg_temp.vue('z_sans') -> 'confirmation', 'null'::jsonb, 'passée au téléphone : il l''a déjà eue au bout du fil');

-- ---------------------------------------------------------------------
-- 4. Non livrée : chaque histoire a sa phrase
-- ---------------------------------------------------------------------
select pg_temp.regle('stock.retour_au_colis_revenu', 'false');
select pg_temp.commande('r_eteint', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('r_eteint');
select is(pg_temp.vue('r_eteint') ->> 'colis_revenu', 'false', 'réglage éteint : personne n''a noté le retour, la page ne dit pas « revenu »');
select pg_temp.regle('stock.retour_au_colis_revenu', 'true');
select pg_temp.commande('r_allume', 'expediee');
update public.commandes set statut = 'refusee', refus_origine = 'client' where id = tests.id('r_allume');
select is(pg_temp.vue('r_allume') ->> 'colis_revenu', 'false', 'allumé, encore dehors : pas « revenu »');
select tests.connecte('proprio_a');
select lives_ok(format('select public.gestion_colis_revenu(%L, %L)', tests.id('A'), pg_temp.vue('r_allume') ->> 'numero'), 'l''équipe le reçoit');
reset role;
select is(pg_temp.vue('r_allume') ->> 'colis_revenu', 'true', 'là, il est revenu');

select pg_temp.commande('a_avant', 'confirmee');
update public.commandes set statut = 'annulee', motif_annulation = 'Rupture' where id = tests.id('a_avant');
select is(pg_temp.vue('a_avant') #>> '{annulation,par}', 'boutique', 'annulée avant de partir : par la boutique');
select is(pg_temp.vue('a_avant') #>> '{annulation,partie}', null, 'et rien n''était dehors');
create function pg_temp.annulation(p_nom text) returns jsonb language sql security definer as $$ select private.annulation_dite(c) from public.commandes c where c.id = tests.id(p_nom) $$;
-- (Le geste d'annuler une commande partie est écrit par le chantier des ventes : ici, la phrase qui l'attend.)
select pg_temp.commande('a_partie', 'confirmee', $$expediee_at = now()$$);
update public.commandes set statut = 'annulee', motif_annulation = 'Client injoignable' where id = tests.id('a_partie');
select is(pg_temp.annulation('a_partie') ->> 'partie', 'true', 'annulée après son départ : la page le dit');
select is(pg_temp.annulation('a_partie') ->> 'cause', null, 'sans deviner pourquoi');
select is(pg_temp.annulation('a_partie') ->> 'motif', 'Client injoignable', 'avec le motif que la boutique a écrit');
update public.commandes set colis_perdu_le = now() where id = tests.id('a_partie');
select is(pg_temp.annulation('a_partie') ->> 'cause', 'perdue', 'perdue : c''est dit');

-- ---------------------------------------------------------------------
-- 5. Répondre prend la commande avant la demande, comme les autres gestes
-- ---------------------------------------------------------------------
select tests.connecte('client_a');
select pg_temp.dit('message', 'Pouvez-vous me la renvoyer ?');
reset role;
create function pg_temp.message_ouvert() returns uuid language sql security definer as $$ select id from public.commande_demandes where commande_id = tests.id('commande_a') and genre = 'message' and traitee_le is null $$;
select ok((select position('for update' in prosrc) < position('into v_d from public.commande_demandes' in prosrc) from pg_proc where oid = 'public.gestion_repondre_demande(uuid, uuid, text, text)'::regprocedure),
  'la commande se verrouille d''abord : répondre pendant qu''un collègue confirme ne bloque plus les deux');
select tests.connecte('proprio_a');
select throws_ok(format('select public.gestion_repondre_demande(%L, %L, %L, null)', tests.id('A'), gen_random_uuid(), 'Bonjour'), 'P0002', 'Demande introuvable', 'une demande inconnue le dit toujours');
select lives_ok(format('select public.gestion_repondre_demande(%L, %L, %L, null)', tests.id('A'), pg_temp.message_ouvert(), 'C''est noté, merci.'), 'et répondre marche');
reset role;

select * from finish();
rollback;
