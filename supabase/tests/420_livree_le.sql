-- =====================================================================
-- 420 · « Livrée le » : le jour de la livraison, pas celui du clic (Mourad N088)
-- =====================================================================
begin;
\ir outils.psql

select plan(61);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text; v_message text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint, v_message = message_text;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice : ' || v_message) end;
end;
$$;
create function tests.jour(p_jours integer) returns date language sql stable as $$ select (now() at time zone 'Africa/Tunis')::date - p_jours $$;
create function tests.cmd(p_nom text) returns public.commandes language sql stable security definer as $$ select * from public.commandes where id = tests.id(p_nom) $$;
create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.le(p_nom text) returns date language sql stable security definer as $$ select (livree_at at time zone 'Africa/Tunis')::date from public.commandes where id = tests.id(p_nom) $$;
create function tests.mot(p_nom text) returns text language sql stable security definer as $$
  select commentaire from public.commande_evenements where commande_id = tests.id(p_nom) and statut_apres = 'livree' order by created_at desc, id desc limit 1 $$;
do $$ begin perform tests.cree_utilisateur('compta_a'); end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable');

-- Passée, confirmée et partie il y a p_partie jours, à 15 h ; pas encore livrée.
create function pg_temp.partie(p_nom text, p_partie integer, p_mode text default 'domicile', p_delai integer default null) returns void language plpgsql as $$
declare v_le timestamptz := (tests.jour(p_partie) + time '15:00') at time zone 'Africa/Tunis';
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                mode_paiement, reglement_moyen, reglement_delai, mode_livraison, transporteur, sous_total_millimes, frais_livraison_millimes, total_millimes, created_at, confirmee_at, expediee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Client A', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', 'expediee',
          case when p_delai is null then 'cod' else 'echeance' end::public.mode_paiement, case when p_delai is not null then 'cheque' end, p_delai, p_mode,
          'Slah', 100000, 0, 100000, v_le - interval '1 day', v_le - interval '1 day', case when p_mode = 'domicile' then v_le else now() end);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.id('A'), tests.id(p_nom), tests.id('variante_a'), 'Valise cabine', 100000, 1, 100000);
end $$;
select tests.connecte('proprio_a');
select public.mouvement_stock(tests.id('A'), tests.id('variante_a'), 100, 'reception', 'Pour le jeu d''essai');
reset role;
select pg_temp.partie('a', 10), pg_temp.partie('b', 10), pg_temp.partie('c', 10), pg_temp.partie('d', 2), pg_temp.partie('pro', 10, 'domicile', 30), pg_temp.partie('retrait', 10, 'retrait'), pg_temp.partie('e', 10), pg_temp.partie('f', 10),
  pg_temp.partie('tard', 6), pg_temp.partie('tard2', 6), pg_temp.partie('comptoir', 6, 'retrait'), pg_temp.partie('repris', 6);
update public.commandes set statut = 'confirmee', expediee_at = null where id = tests.id('repris');
delete from public.commande_evenements where commande_id = tests.id('repris');
create function tests.aujourdhui_dit() returns text language sql security definer as $$ select private.jour_dit(private.jour_tunis()) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Une à une
-- ---------------------------------------------------------------------
select tests.connecte('prepa_a');
select is(public.gestion_commande(tests.id('A'), tests.num('a')) -> 'jour_livraison', jsonb_build_object('min', tests.jour(11), 'max', tests.jour(0), 'partie', tests.jour(10), 'expediee', tests.jour(10), 'confirmee', tests.jour(11)),
  'la fiche connaît les bornes du champ : de la commande à aujourd''hui, et le jour de son départ');
select is(tests.indice(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('a'), tests.jour(-1))), 'jour', 'demain : refusé, une livraison ne se note pas d''avance');
select is(tests.indice(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('a'), tests.jour(12))), 'jour', 'avant la commande : refusé');
select is((tests.cmd('a')).statut::text, 'expediee', '… et rien n''a bougé');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('a'), tests.jour(5)), 'livrée il y a cinq jours, notée aujourd''hui');
select is(tests.le('a'), tests.jour(5), 'elle porte le jour de la livraison');
select is((tests.cmd('a')).cloturee_at, (tests.cmd('a')).livree_at, '… sa clôture aussi : le stock d''un soir passé s''appuie dessus');
select is((tests.cmd('a')).statut_paiement::text, 'paye', '… encaissée par le livreur, comme avant');
select matches(tests.mot('a'), '^Livrée le \d+(er)? \S+ \d{4}, notée le ' || tests.aujourdhui_dit() || '$', 'l''historique garde les deux jours, en toutes lettres : relu demain, « aujourd''hui » mentirait');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('b'), tests.jour(10)), 'livrée le jour même du départ');
select is((tests.cmd('b')).livree_at, (tests.cmd('b')).expediee_at, 'partie à 15 h : jamais livrée avant d''être partie');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee') $$, tests.num('c')), 'sans rien dire : aujourd''hui');
select is((tests.cmd('c')).livree_at, now(), '… à l''instant');
select is(tests.mot('c'), null, '… et rien de plus dans l''historique');

-- Livrée samedi sans rien noter ; lundi, « Expédiée » puis « Livrée ». Le départ aussi a été noté en retard.
reset role;
update public.commandes set confirmee_at = now(), expediee_at = now() where id in (tests.id('tard'), tests.id('tard2'), tests.id('comptoir'));
select tests.connecte('prepa_a');
select is(public.gestion_commande(tests.id('A'), tests.num('tard')) -> 'jour_livraison', jsonb_build_object('min', tests.jour(7), 'max', tests.jour(0), 'partie', tests.jour(0), 'expediee', tests.jour(0), 'confirmee', tests.jour(0)),
  'partie notée aujourd''hui, commandée il y a sept jours : la fiche connaît les deux');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('tard'), tests.jour(3)), 'livrée il y a trois jours, son départ noté aujourd''hui');
select is(tests.le('tard'), tests.jour(3), 'la vente compte au jour de la livraison');
select ok((select c.expediee_at = c.livree_at and c.confirmee_at = c.livree_at and c.created_at < c.confirmee_at from tests.cmd('tard') c), '… le départ et la confirmation reculent avec elle, jamais avant la commande');
select is((select count(*)::integer from public.commande_evenements where commande_id = tests.id('tard') and created_at < now() - interval '1 hour'), 0, '… et l''historique garde les moments des clics');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('comptoir'), tests.jour(7)), 'au comptoir : retirée le jour même de la commande, confirmée et prête notées aujourd''hui');
select is((tests.cmd('comptoir')).livree_at, (tests.cmd('comptoir')).created_at, '… commandée à 15 h : jamais retirée avant');

-- Un mauvais jour tapé, puis repris : le départ revient au clic, ou recule jusqu'au bon jour, sans rester au mauvais.
reset role; select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_expedier(tests.id('A'), %L, 'confirmee', 'Slah', null) $$, tests.num('repris')), 'un départ noté à l''instant');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('repris'), tests.jour(7)), '… livrée au mauvais jour, il y a sept jours');
select lives_ok(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('repris'), tests.jour(1)), '… corrigée : c''était hier');
select ok((select c.expediee_at = c.livree_at and (c.expediee_at at time zone 'Africa/Tunis')::date = tests.jour(1) from tests.cmd('repris') c), 'le départ n''est pas resté au mauvais jour');
select is((tests.cmd('repris')).confirmee_at, (tests.cmd('repris')).created_at, '… et la confirmation, qui n''avait pas bougé, reste où elle est');
select is(public.gestion_defaire_geste(tests.id('A'), tests.num('repris'), 'livree'), 'expediee', '« Livrée » défaite');
select ok((tests.cmd('repris')).expediee_at >= now(), '… le départ revient à l''heure de son clic');
reset role; select tests.connecte('prepa_a');

-- L'échéance du compte pro se compte du jour de la livraison.
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('pro'), tests.jour(4)), 'un compte pro à 30 jours, livré il y a quatre jours');
select is((tests.cmd('pro')).echeance_le, tests.jour(-26), 'échéance : trente jours après la livraison, pas après le clic');

-- Au comptoir : prête et retirée notées ensemble, deux jours après.
select is(tests.indice(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('retrait'), tests.jour(12))), 'jour', 'un retrait avant la commande : refusé');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee', %L) $$, tests.num('retrait'), tests.jour(2)), 'retirée il y a deux jours, notée prête aujourd''hui');
select ok(tests.le('retrait') = tests.jour(2) and (tests.cmd('retrait')).expediee_at = (tests.cmd('retrait')).livree_at, 'elle était prête ce jour-là, puisqu''il l''a prise');
select matches(tests.mot('retrait'), '^Retirée le ', '… et son historique dit « Retirée »');

-- ---------------------------------------------------------------------
-- Par lot : un seul jour ; un colis parti après reste en route
-- ---------------------------------------------------------------------
select is(tests.indice(format($$ select public.gestion_livrer_lot(tests.id('A'), %L, %L) $$, array[tests.num('d')], tests.jour(-1))), 'jour', 'le lot de demain : refusé');
select is((select jsonb_build_object('faites', r -> 'faites', 'partis_apres', r -> 'partis_apres') from public.gestion_livrer_lot(tests.id('A'), array[tests.num('d'), tests.num('e')], tests.jour(4)) r),
  jsonb_build_object('faites', jsonb_build_array(tests.num('e')), 'partis_apres', jsonb_build_array(tests.num('d'))), 'le lot : celui qui est parti après ce jour-là est nommé, pas marqué');
select is(tests.le('e'), tests.jour(4), '… l''autre porte le jour choisi');
select is(public.gestion_livrer_lot(tests.id('A'), array[tests.num('tard2')], tests.jour(3)) -> 'partis_apres', jsonb_build_array(tests.num('tard2')), '… un départ noté aujourd''hui ne recule pas par lot : il est nommé, et se corrige depuis sa fiche');
select is(jsonb_array_length(public.gestion_livrer_lot(tests.id('A'), array[tests.num('d')]) -> 'faites'), 1, 'sans jour : aujourd''hui, comme avant');

-- ---------------------------------------------------------------------
-- Corriger le jour ensuite
-- ---------------------------------------------------------------------
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('a'), tests.jour(6))), 'role', 'la préparation ne change pas le jour d''une vente déjà comptée');
reset role; select tests.connecte('compta_a');
select lives_ok(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(8)), 'la comptable, si');
select ok(tests.le('pro') = tests.jour(8) and (tests.cmd('pro')).echeance_le = tests.jour(-22) and (tests.cmd('pro')).cloturee_at = (tests.cmd('pro')).livree_at, 'le jour, la clôture et l''échéance suivent');
select matches(tests.mot('pro'), '^Livrée le .+, et non le .+ : jour corrigé\. L''échéance passe du .+ au .+$', 'l''historique dit le nouveau jour et l''ancien, et l''échéance qui suit (444)');
reset role;
select results_eq($$ select avant, apres from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'commande.jour_livraison' and cible = tests.num('pro') $$,
  $$ values (jsonb_build_object('livree_le', tests.jour(4), 'echeance_le', tests.jour(-26)), jsonb_build_object('livree_le', tests.jour(8), 'echeance_le', tests.jour(-22))) $$, '… et le journal de la boutique garde qui l''a changé');
select tests.connecte('proprio_a');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(12))), 'jour', 'pas avant la commande');
select lives_ok(format($$ select public.gestion_livrer(tests.id('A'), %L, 'expediee') $$, tests.num('tard2')), 'livrée d''un clic, au jour du clic : le mauvais mois');
select lives_ok(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('tard2'), tests.jour(3)), '… elle se corrige, même avant le départ noté');
select ok((select c.expediee_at = c.livree_at and c.confirmee_at = c.livree_at and c.cloturee_at = c.livree_at from tests.cmd('tard2') c) and tests.le('tard2') = tests.jour(3), '… et son départ recule aussi');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(-1))), 'jour', 'pas demain');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, null) $$, tests.num('pro'))), 'jour', 'pas sans jour');
select lives_ok(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(8)), 'le même jour : rien à faire');
reset role;
select is((select count(*)::integer from public.commande_evenements where commande_id = tests.id('pro') and statut_avant = 'livree'), 1, '… et rien de plus à l''historique');

-- Le livreur a remis son argent : elle était livrée ce jour-là.
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_enregistrer_versement(tests.id('A'), 'Slah', %L, 100000, %L, null, null, 0) $$, array[tests.num('e')], tests.jour(3)), 'le versement du livreur, il y a trois jours');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('e'), tests.jour(1))), 'jour', 'pas livrée après avoir été payée par le livreur');
select ok((public.gestion_commande(tests.id('A'), tests.num('e')) -> 'jour_livraison') @> jsonb_build_object('max', tests.jour(3), 'borne', 'le livreur vous a remis son argent'), '… et la fiche le sait d''avance');

-- La facture faite garde le jour qu'elle porte.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'legal.raison_sociale', '"Essai A SARL"'), (tests.id('A'), 'legal.matricule_fiscal', '"1234567A/A/M/000"'),
  (tests.id('A'), 'legal.adresse', '"1 rue de Rome, Tunis"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('proprio_a');
select lives_ok(format($$ select public.gestion_faire_facture(tests.id('A'), %L, null, null) $$, tests.num('a')), 'la facture de la première');
select is((public.gestion_commande(tests.id('A'), tests.num('a')) -> 'jour_livraison' ->> 'possible')::boolean, false, 'le jour ne se corrige plus');
select matches(public.gestion_commande(tests.id('A'), tests.num('a')) -> 'jour_livraison' ->> 'raison', '^Sa facture .+ est faite, et elle porte ce jour', '… et la fiche dit pourquoi');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('a'), tests.jour(6))), 'jour', '… la base aussi');

-- Une autre boutique, un visiteur.
select tests.connecte('proprio_b');
select is(tests.indice(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(6))), 'role', 'une autre boutique ne touche pas à ce jour');
select tests.anonyme();
select throws_ok(format($$ select public.gestion_corriger_livraison(tests.id('A'), %L, %L) $$, tests.num('pro'), tests.jour(6)), '42501', null, 'un visiteur non plus');

select * from finish();
rollback;
