-- =====================================================================
-- 277 · Être prévenu sur son téléphone (…_notifications) : chacun pour soi,
--       ceux que ça regarde, rien de personnel, et un appareil parti s'oublie
-- =====================================================================
begin;
\ir outils.psql

select plan(40);

create function tests.push() returns jsonb language sql security definer set search_path = '' as $$ select public.push_file(null, 20) $$;
create function tests.adresse(p text) returns text language sql immutable as $$ select 'https://fcm.googleapis.com/fcm/send/' || p $$;
create function tests.allume(p_fin text) returns uuid language sql as $$
  select public.gestion_prevenir_appareil(tests.id('A'), tests.adresse(p_fin), repeat('B', 87), repeat('a', 22), 'iPhone') $$;
create function tests.boites(p jsonb) returns text[] language sql immutable as $$
  select array_agg(right(a ->> 'endpoint', 4) order by right(a ->> 'endpoint', 4)) from jsonb_array_elements(p -> 0 -> 'appareils') a $$;
create function tests.commande(p_origine public.origine_commande default 'vitrine', p_lieu uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.commandes (boutique_id, origine, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, total_millimes, sous_total_millimes, lieu_id, canal)
  values (tests.id('A'), p_origine, 'Leïla Trabelsi', '+21620111222', '3 rue X', 'Sousse', 'sousse', 189000, 189000, p_lieu, case when p_origine = 'manuelle' then 'telephone' end) returning id into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 1. Les clés de la plateforme
-- ---------------------------------------------------------------------
delete from private.cles_push;
select tests.service();
select is(public.push_cles(), null, 'pas encore de clés');
select is(public.push_cles(repeat('P', 87), repeat('s', 43)) ->> 'publique', repeat('P', 87), 'la première paire proposée est gardée');
select is(public.push_cles(repeat('Q', 87), repeat('t', 43)) ->> 'publique', repeat('P', 87), 'une seconde ne la remplace pas');
select tests.connecte('proprio_a');
select throws_ok($$ select public.push_cles() $$, '42501', null, 'personne d''autre que le serveur ne lit la clé privée');
select throws_ok($$ select public.push_file(tests.id('A')) $$, '42501', null, 'ni la file');

-- ---------------------------------------------------------------------
-- 2. Personne n'a rien demandé : rien ne s'écrit
-- ---------------------------------------------------------------------
reset role;
select tests.commande();
select is((select count(*) from plateforme.notifications), 0::bigint, 'sans appareil, une commande n''écrit rien');

-- ---------------------------------------------------------------------
-- 3. Chacun allume pour soi
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_mes_appareils(tests.id('A')) -> 'appareils', '[]'::jsonb, 'au départ, aucun appareil');
select ok(public.gestion_mes_appareils(tests.id('A')) -> 'genres' @> '["commande", "annulation", "contact"]'::jsonb, 'l''écran sait de quoi il sera prévenu');
select isnt(tests.allume('aaaa'), null, 'le propriétaire allume son téléphone');
select is(jsonb_array_length(public.gestion_mes_appareils(tests.id('A')) -> 'appareils'), 1, 'il le voit dans sa liste');
select ok(not (public.gestion_mes_appareils(tests.id('A')) #> '{appareils,0}' ? 'endpoint'), 'sans l''adresse d''envoi');
select is(tests.allume('aaaa'), (select tests.allume('aaaa')), 'rallumé : le même appareil, pas un second');
select throws_ok($$ select public.gestion_prevenir_appareil(tests.id('A'), 'https://exemple.tn/x', repeat('B', 87), repeat('a', 22), 'X') $$, '23514', null, 'une adresse qui n''est pas un service de navigateur est refusée');
select throws_ok($$ select public.gestion_prevenir_appareil(tests.id('A'), 'https://fcm.googleapis.com.exemple.tn/x', repeat('B', 87), repeat('a', 22), 'X') $$, '23514', null, 'même déguisée');
select throws_ok($$ select public.gestion_prevenir_appareil(tests.id('A'), tests.adresse('x'), 'court', repeat('a', 22), 'X') $$, '23514', null, 'une clé illisible aussi');
select throws_ok($$ select public.gestion_prevenir_appareil(tests.id('B'), tests.adresse('x'), repeat('B', 87), repeat('a', 22), 'X') $$, '42501', null, 'pas chez une autre boutique');
select throws_ok($$ select * from plateforme.appareils $$, '42501', null, 'la table ne se lit pas');
select tests.connecte('confirm_a'); select tests.allume('cccc');
select tests.connecte('prepa_a'); select tests.allume('pppp');
select is(public.gestion_mes_appareils(tests.id('A')) -> 'genres' ? 'commande', false, 'la préparation n''est pas prévenue des commandes');
select tests.connecte('proprio_b');
select is(public.gestion_mes_appareils(tests.id('A')), null, 'un étranger ne voit rien');

-- ---------------------------------------------------------------------
-- 4. Une commande : à ceux qui la traitent, sans rien de personnel
-- ---------------------------------------------------------------------
reset role;
select tests.nouvel_id('c1'); update tests.ids set id = tests.commande() where nom = 'c1';
create temp table recu as select tests.push() as p;
select is(jsonb_array_length((select p from recu)), 1, 'une notification due');
select is(tests.boites((select p from recu)), '{aaaa,cccc}'::text[], 'le propriétaire et la confirmation, pas la préparation');
select is((select p #>> '{0,faits,total_millimes}' from recu), '189000', 'le montant');
select is((select p #>> '{0,faits,gouvernorat}' from recu), 'Sousse', 'le gouvernorat');
select ok((select p::text from recu) !~ 'Leïla|20111222|rue X', 'ni le nom, ni le numéro, ni l''adresse de la cliente');
select is(tests.push(), '[]'::jsonb, 'prise par un serveur, elle n''est pas donnée à un autre');
select public.push_noter((select (p #>> '{0,id}')::bigint from recu), true, array(select id from plateforme.appareils where endpoint = tests.adresse('cccc')));
select is((select etat from plateforme.notifications order by id desc limit 1), 'fait', 'partie');
select is((select count(*) from plateforme.appareils where endpoint = tests.adresse('cccc')), 0::bigint, 'un appareil que son service ne connaît plus s''efface');
select tests.commande('manuelle');
select is(tests.push(), '[]'::jsonb, 'une vente saisie par l''équipe ne la prévient pas');

-- Ratée : retentée, trois fois au plus ; trop vieille : laissée.
select tests.commande();
truncate recu; insert into recu select tests.push();
select public.push_noter((select (p #>> '{0,id}')::bigint from recu), false);
select is((select etat from plateforme.notifications order by id desc limit 1), 'a_envoyer', 'ratée, elle attend un autre essai');
update plateforme.notifications set essais = 3 where etat = 'a_envoyer';
select public.push_noter((select (p #>> '{0,id}')::bigint from recu), false);
select is((select etat from plateforme.notifications order by id desc limit 1), 'refuse', 'au troisième, on arrête');
select tests.commande();
update plateforme.notifications set cree_le = now() - interval '61 minutes' where etat = 'a_envoyer';
select is(tests.push(), '[]'::jsonb, 'une heure après, elle n''a plus de sens');

-- L'annulation par le client.
update public.commandes set statut = 'annulee', motif_annulation = 'Annulée par le client, depuis son compte' where id = tests.id('c1');
select is((select tests.push() #>> '{0,genre}'), 'annulation', 'annulée par son client : l''équipe le sait');

-- ---------------------------------------------------------------------
-- 5. Qui ne travaille que dans un magasin : ses commandes
-- ---------------------------------------------------------------------
select tests.nouvel_id('sfax'), tests.nouvel_id('gabes');
insert into public.lieux_stock (id, boutique_id, nom, sert_les_commandes, recoit_les_arrivages) values
  (tests.id('sfax'), tests.id('A'), 'Sfax', true, true), (tests.id('gabes'), tests.id('A'), 'Gabès', false, false);
select tests.connecte('confirm_a'); select tests.allume('gggg');
reset role;
update plateforme.membres set lieu_id = tests.id('gabes') where boutique_id = tests.id('A') and user_id = tests.id('confirm_a');
insert into plateforme.notifications (boutique_id, genre, cible) values (tests.id('A'), 'commande', tests.id('c1'));
update public.commandes set lieu_id = tests.id('sfax') where id = tests.id('c1');
select is(tests.boites(tests.push()), '{aaaa}'::text[], 'une commande de Sfax : pas pour la personne de Gabès');
insert into plateforme.notifications (boutique_id, genre, cible) values (tests.id('A'), 'commande', tests.id('c1'));
update public.commandes set lieu_id = tests.id('gabes') where id = tests.id('c1');
select is(tests.boites(tests.push()), '{aaaa,gggg}'::text[], 'une commande de Gabès : pour elle aussi');

-- ---------------------------------------------------------------------
-- 6. Un essai, un oubli, un téléphone prêté, un membre parti
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(public.gestion_essayer_appareil(tests.id('A'), tests.allume('aaaa')), true, 'un essai part');
select is(public.gestion_essayer_appareil(tests.id('A'), tests.allume('aaaa')), false, 'un second aussitôt attend');
reset role;
select is(tests.boites(tests.push()), '{aaaa}'::text[], 'l''essai ne sonne que chez soi');
select tests.connecte('confirm_a'); select tests.allume('aaaa');
select tests.connecte('proprio_a');
select is(public.gestion_mes_appareils(tests.id('A')) -> 'appareils', '[]'::jsonb, 'le téléphone prêté prévient celui qui s''en sert, plus celui d''avant');
select tests.connecte('confirm_a');
select is(public.gestion_oublier_appareil(tests.id('A'), tests.allume('gggg')), true, 'on retire un de ses appareils');
reset role;
update plateforme.membres set actif = false where boutique_id = tests.id('A') and user_id = tests.id('confirm_a');
insert into plateforme.notifications (boutique_id, genre, cible) values (tests.id('A'), 'commande', tests.id('c1'));
select is(tests.push(), '[]'::jsonb, 'parti de l''équipe : plus rien ne lui arrive');

select * from finish();
rollback;
