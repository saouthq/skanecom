-- =====================================================================
-- 448 · « Refusée le » : le jour du refus, pas celui du clic (mourad N103)
-- =====================================================================
begin;
\ir outils.psql

select plan(26);

create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function tests.cmd(p_nom text) returns public.commandes language sql stable security definer as $$ select * from public.commandes where id = tests.id(p_nom) $$;
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.mot(p_nom text) returns text language sql stable security definer as $$
  select commentaire from public.commande_evenements where commande_id = tests.id(p_nom) and statut_apres = 'refusee' order by created_at desc, id desc limit 1 $$;
create function tests.dit(p_jours integer) returns text language sql stable security definer as $$ select private.jour_dit(tests.jour(p_jours)) $$;
-- Le stock d'un soir passé : les pièces de l'article encore dehors, et celles à vendre.
create function tests.dehors(p_jours integer) returns integer language sql stable security definer as $$
  select en_livraison from private.stock_au(tests.id('A'), (tests.jour(p_jours - 1)::timestamp at time zone 'Africa/Tunis'), null) where variante_id = tests.id('variante_a') $$;
create function tests.porte(p_nom text) returns jsonb language sql stable security definer as $$
  select x from jsonb_array_elements(private.portes_sans_encaisser(tests.id('A'), private.cle_transporteur('Slah'), null)) x where x ->> 'numero' = tests.num(p_nom) $$;

-- Passée il y a p_partie + 1 jours, partie il y a p_partie jours, à 15 h, ses deux pièces sorties du stock.
create function pg_temp.partie(p_nom text, p_partie integer) returns void language plpgsql as $$
declare v_le timestamptz := (tests.jour(p_partie) + time '15:00') at time zone 'Africa/Tunis';
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                mode_paiement, transporteur, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, confirmee_at, expediee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'expediee',
          'cod', 'Slah', 100000, 0, 100000, v_le - interval '1 day', v_le - interval '1 day', v_le);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 50000, 2, 100000);
  -- La ligne a pris ses pièces au stock : ce jour-là, pas maintenant.
  update public.stock_mouvements set created_at = v_le - interval '1 day' where boutique_id = tests.id('A') and commande_id = tests.id(p_nom);
end $$;
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 100, 'reception', 'Pour le jeu d''essai');
reset role;
select pg_temp.partie('fevrier', 10), pg_temp.partie('jour', 10), pg_temp.partie('tot', 3), pg_temp.partie('suivi', 10);
-- Les clics de « tot », à leur heure.
delete from public.commande_evenements where commande_id = tests.id('tot');
insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, created_at)
select tests.id('A'), tests.id('tot'), 'recue'::public.statut_commande, 'confirmee'::public.statut_commande, c.confirmee_at from public.commandes c where c.id = tests.id('tot')
union all select tests.id('A'), tests.id('tot'), 'confirmee', 'expediee', c.expediee_at from public.commandes c where c.id = tests.id('tot');
create function tests.depart(p_nom text) returns timestamptz language sql stable security definer as $$
  select created_at from public.commande_evenements where commande_id = tests.id(p_nom) and statut_avant = 'confirmee' and statut_apres = 'expediee' $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Le jour, et ses bornes
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select throws_ok(format($$ select public.gestion_refuser(tests.id('A'), %L, 'expediee', 'client', null, %L) $$, tests.num('fevrier'), tests.jour(-1)), '23514',
  'Un refus ne se note pas d''avance : le ' || tests.dit(-1) || ' n''est pas encore passé', 'demain : refusé');
select throws_ok(format($$ select public.gestion_refuser(tests.id('A'), %L, 'expediee', 'client', null, %L) $$, tests.num('fevrier'), tests.jour(12)), '23514',
  'La commande ' || tests.num('fevrier') || ' est du ' || tests.dit(11) || ' : elle n''a pas pu être refusée avant', 'avant la commande : refusé');
select is((tests.cmd('fevrier')).statut::text, 'expediee', 'et rien n''a bougé');
select public.gestion_refuser(tests.id('A'), tests.num('fevrier'), 'expediee', 'client', 'Absent deux fois', tests.jour(5));
select is(((tests.cmd('fevrier')).cloturee_at at time zone 'Africa/Tunis')::timestamp, tests.jour(5) + time '12:00', 'le refus porte son jour ; l''heure n''est pas connue');
select is(tests.mot('fevrier'), 'Refusée le ' || tests.dit(5) || ', notée le ' || tests.dit(0) || '. Absent deux fois', 'l''historique dit les deux jours, et le commentaire');
select is((tests.cmd('fevrier')).refus_commentaire, 'Absent deux fois', 'le commentaire reste celui de l''équipe');

-- Rien dit, ou aujourd'hui : comme avant. L'ancienne application n'envoie pas de jour.
select public.gestion_refuser(tests.id('A'), tests.num('jour'), 'expediee', 'injoignable', 'Pas de réponse');
select is((tests.cmd('jour')).cloturee_at, now(), 'sans jour : maintenant');
select is(tests.mot('jour'), 'Pas de réponse', 'et l''historique ne dit que le commentaire');

-- Refusée avant le départ noté : lui aussi l'a été en retard.
select public.gestion_refuser(tests.id('A'), tests.num('tot'), 'expediee', 'client', null, tests.jour(4));
select is((tests.cmd('tot')).expediee_at, (tests.cmd('tot')).cloturee_at, 'son départ recule avec elle');
select is(tests.mot('tot'), 'Refusée le ' || tests.dit(4) || ', notée le ' || tests.dit(0) || '. Son départ passe du ' || tests.dit(3) || ' au ' || tests.dit(4), 'sans commentaire : les deux jours, et son départ qui recule');

-- Le geste se défait, et se refait au bon jour.
select public.gestion_defaire_geste(tests.id('A'), tests.num('tot'), 'refusee');
select is((tests.cmd('tot')).statut::text, 'expediee', 'le refus se défait');
select is((tests.cmd('tot')).cloturee_at, null, 'son jour s''en va avec lui');
select is((tests.cmd('tot')).expediee_at, tests.depart('tot'), '… et son départ retrouve l''heure de son clic');
select is((tests.cmd('tot')).confirmee_at, tests.depart('tot') - interval '1 day', 'sa confirmation n''avait pas bougé');
select public.gestion_refuser(tests.id('A'), tests.num('tot'), 'expediee', 'client', null, tests.jour(1));
select is(((tests.cmd('tot')).cloturee_at at time zone 'Africa/Tunis')::date, tests.jour(1), 'et se note à un autre jour');

-- ---------------------------------------------------------------------
-- Où est le colis : la boutique suit les retours, puis non
-- ---------------------------------------------------------------------
reset role;
select is(tests.porte('fevrier') -> 'revenu', 'null'::jsonb, 'retours pas suivis : on ne dit pas où est le colis');
select is((tests.porte('fevrier') ->> 'livree_le')::timestamptz, (tests.cmd('fevrier')).cloturee_at, 'le compte du livreur le range à son jour');
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.retour_au_colis_revenu', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select is(tests.dehors(6), 6, 'la veille du refus, trois colis sont partis : leurs six pièces sont dehors');
select tests.connecte('prepa_a');
select public.gestion_refuser(tests.id('A'), tests.num('suivi'), 'expediee', 'client', null, tests.jour(5));
reset role;
select is(tests.porte('suivi') -> 'revenu', 'false'::jsonb, 'refusé, pas encore revenu : le compte du livreur ne dit plus « rapporté »');
select is(tests.dehors(3), 8, 'deux jours après les refus, les pièces pas encore revenues sont toujours dehors, pas disparues');
select is(tests.dehors(0), 2, 'aujourd''hui aussi');
select tests.connecte('prepa_a');
select public.gestion_colis_revenu(tests.id('A'), tests.num('suivi'));
reset role;
select is(tests.porte('suivi') -> 'revenu', 'true'::jsonb, 'revenu : rapporté');
select is(tests.dehors(0), 0, 'et ses pièces sont de nouveau à vendre');
select is(tests.dehors(3), 8, 'l''inventaire d''avant ne change pas');

-- Le bilan : le refus compte le mois de son jour.
select is((select count(*)::integer from public.commandes c where c.boutique_id = tests.id('A') and c.statut = 'refusee' and private.jour_tunis(c.cloturee_at) = tests.jour(5)), 2, 'deux refus rangés à leur jour');

-- Un rôle qui ne livre pas ne refuse pas.
select tests.connecte('lecture_a');
select throws_ok(format($$ select public.gestion_refuser(tests.id('A'), %L, 'expediee', 'client', null, %L) $$, tests.num('jour'), tests.jour(1)), null, null, 'la lecture seule ne refuse pas');

select * from finish();
rollback;
