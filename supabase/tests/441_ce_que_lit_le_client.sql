-- =====================================================================
-- 441 · Ce que lit le client : l'argent rendu, l'avoir revenu, qui reçoit le colis, et les demandes que la fin
--       de la commande a fermées (…_ce_que_lit_le_client)
-- =====================================================================
begin;
\ir outils.psql

select plan(46);

create function tests.num(p_nom text) returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.compte(p_nom text) returns jsonb language sql stable security definer as $$ select private.commande_pour_acheteur(tests.id('A'), tests.id(p_nom)) $$;
create function tests.suivi(p_nom text) returns jsonb language sql stable security definer as $$ select private.vue_du_suivi(tests.id('A'), tests.id(p_nom)) $$;
grant execute on function tests.num(text), tests.compte(text), tests.suivi(text) to anon, authenticated, service_role;
create function pg_temp.regle(p_cle text, p_valeur jsonb) returns void language sql as $$
  insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur) on conflict (boutique_id, cle) do update set valeur = excluded.valeur $$;
select pg_temp.regle('commande.courriels_client', 'true'), pg_temp.regle('commande.messages_client', '"sms"');
-- Une commande de 107,000 TND, amenée jusqu'où il faut par les vrais changements d'état.
create function pg_temp.pose(p_nom text, p_statut text, p_mode text default 'cod', p_x jsonb default '{}') returns void language plpgsql as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, contact_email, livraison_ligne1, livraison_ville, livraison_gouvernorat, mode_paiement, mode_livraison,
                                sous_total_millimes, frais_livraison_millimes, total_millimes, livraison_nom, livraison_telephone, reglement_moyen, reglement_delai)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id(coalesce(p_x ->> 'client', 'fiche_client_a')), 'Sana Trabelsi', '+21620000001', p_x ->> 'email', '1 rue de Rome', 'Tunis', 'tunis', p_mode::public.mode_paiement,
          'domicile', 100000, 7000, 107000, p_x ->> 'recoit', p_x ->> 'recoit_tel', case when p_mode = 'echeance' then 'virement' end, case when p_mode = 'echeance' then 30 end);
  if p_mode = 'konnect' then update public.commandes set statut_paiement = 'paye' where id = tests.id(p_nom); end if;
  if p_statut <> 'recue' then update public.commandes set statut = 'confirmee' where id = tests.id(p_nom); end if;
  if p_statut in ('expediee', 'livree') then update public.commandes set statut = 'expediee', transporteur = 'Slah' where id = tests.id(p_nom); end if;
  if p_statut = 'livree' then update public.commandes set statut = 'livree' where id = tests.id(p_nom); end if;
end $$;
create function pg_temp.gerant(p_sql text) returns void language plpgsql as $$ begin perform tests.connecte('proprio_a'); execute p_sql; reset role; end $$;
create function pg_temp.annule(p_nom text, p_cause text default 'jamais_arrivee', p_colis text default 'revient') returns void language sql as $$
  select pg_temp.gerant(format('select public.gestion_annuler_partie(%L, %L, ''expediee'', %L, %L, null)', tests.id('A'), tests.num(p_nom), p_cause, p_colis)) $$;
create function pg_temp.refuse(p_nom text) returns void language sql as $$
  select pg_temp.gerant(format('select public.gestion_refuser(%L, %L, ''expediee'', ''livreur'', ''x'')', tests.id('A'), tests.num(p_nom))) $$;
create function pg_temp.regle_avance(p_nom text, p_montant bigint) returns void language sql as $$
  select pg_temp.gerant(format('select public.gestion_noter_reglement(%L, array[%L], ''virement'', %s, (now() at time zone ''Africa/Tunis'')::date)', tests.id('A'), tests.num(p_nom), p_montant)) $$;
create function pg_temp.annule_reglement(p_nom text, p_montant bigint, p_motif text) returns void language sql as $$
  select pg_temp.gerant(format('select public.gestion_annuler_reglement(%L, %L, %L)', tests.id('A'), (select r.id from public.reglements r join public.reglement_commandes rc on rc.reglement_id = r.id
     where rc.commande_id = tests.id(p_nom) and r.montant_millimes = p_montant and r.annule_le is null), p_motif)) $$;

-- ---------------------------------------------------------------------
-- 1. L'argent : payé en ligne puis rendu, un acompte rendu
-- ---------------------------------------------------------------------
select pg_temp.pose('konnect', 'expediee', 'konnect'), pg_temp.pose('livreur', 'expediee');
select pg_temp.annule('konnect'), pg_temp.annule('livreur');
select is(tests.compte('konnect') ->> 'payee_en_ligne' || ' ' || (tests.compte('konnect') ->> 'remboursee'), 'true false', 'payée en ligne, annulée : pas encore rendue');
select pg_temp.gerant(format('select public.gestion_paiement_rembourse(%L, %L)', tests.id('A'), tests.num('konnect')));
select is(tests.compte('konnect') ->> 'payee_en_ligne' || ' ' || (tests.compte('konnect') ->> 'remboursee'), 'false true', 'rendue : le compte sait encore qu''elle avait été payée');
select is(tests.suivi('konnect') ->> 'remboursee', 'true', '… le suivi aussi');
select is(tests.compte('livreur') ->> 'remboursee', 'false', 'à payer au livreur : rien n''a été rendu');

select pg_temp.pose('acompte', 'expediee', 'echeance'), pg_temp.pose('impaye', 'expediee', 'echeance');
select pg_temp.regle_avance('acompte', 30000), pg_temp.regle_avance('acompte', 10000), pg_temp.regle_avance('acompte', 20000), pg_temp.regle_avance('impaye', 30000);
select pg_temp.annule_reglement('acompte', 10000, 'rendu');
select is((tests.compte('acompte') ->> 'avance_rendue_millimes')::bigint, 0::bigint, 'une commande en cours : son règlement dit déjà tout');
select pg_temp.annule('acompte'), pg_temp.annule('impaye');
select is((tests.compte('acompte') ->> 'avance_rendue_millimes')::bigint, 10000::bigint, 'annulée : ce qui a déjà été rendu');
select pg_temp.annule_reglement('acompte', 30000, 'rendu'), pg_temp.annule_reglement('acompte', 20000, 'erreur'), pg_temp.annule_reglement('impaye', 30000, 'impaye');
select is((tests.compte('acompte') ->> 'avance_rendue_millimes')::bigint, 40000::bigint, '… et rendu depuis ; une erreur de saisie n''a rien rendu');
select is((tests.compte('acompte') #>> '{reglement,regle_millimes}')::bigint, 0::bigint, 'plus rien à lui rendre');
select is((tests.compte('impaye') ->> 'avance_rendue_millimes')::bigint, 0::bigint, 'un chèque impayé n''a rien rendu non plus');

-- ---------------------------------------------------------------------
-- 2. L'avoir qui vaut de nouveau sa somme
-- ---------------------------------------------------------------------
create function pg_temp.par_avoir(p_nom text, p_statut text, p_fin timestamptz default null) returns void language plpgsql as $$
begin
  perform pg_temp.pose(p_nom, 'recue');
  insert into public.codes_promo (id, boutique_id, code, type, valeur, avoir, une_fois_par_client, note) values (tests.nouvel_id(p_nom || '_code'), tests.id('A'), 'AVOIR-' || upper(p_nom), 'montant', 107000, true, false, 'Avoir');
  update public.commandes set remise_millimes = 107000, total_millimes = 0, code_promo = 'AVOIR-' || upper(p_nom), code_promo_id = tests.id(p_nom || '_code') where id = tests.id(p_nom);
  if p_statut = 'expediee' then
    update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
    update public.commandes set statut = 'expediee', transporteur = 'Slah' where id = tests.id(p_nom);
  end if;
  update public.codes_promo set fin = p_fin where id = tests.id(p_nom || '_code');
end $$;
select pg_temp.par_avoir('avant', 'recue'), pg_temp.par_avoir('route', 'expediee'), pg_temp.par_avoir('refus', 'expediee'), pg_temp.par_avoir('vieux', 'expediee', now() - interval '1 day');
select is((tests.compte('route') ->> 'avoir_revenu_millimes')::bigint, 0::bigint, 'en route : l''avoir est dépensé');
select pg_temp.gerant(format('select public.gestion_annuler(%L, %L, ''recue'', ''Rupture'')', tests.id('A'), tests.num('avant')));
select pg_temp.annule('route'), pg_temp.refuse('refus'), pg_temp.annule('vieux');
select results_eq($$ select n, (tests.compte(n) ->> 'avoir_revenu_millimes')::bigint, private.avoir_solde(tests.id('A'), tests.id(n || '_code')) from unnest('{avant,route,refus}'::text[]) n $$,
  $$ values ('avant'::text, 107000::bigint, 107000::bigint), ('route', 107000, 107000), ('refus', 107000, 107000) $$, 'annulée avant ou après le départ, ou revenue : la somme annoncée est celle que l''avoir vaut de nouveau');
select is(tests.compte('route') ->> 'avoir_arrete' || ' ' || (tests.compte('vieux') ->> 'avoir_arrete'), 'false true', 'sa date est passée : on ne lui dira pas de le dépenser');
update public.codes_promo set actif = false where id = tests.id('refus_code');
select is(tests.compte('refus') ->> 'avoir_arrete', 'true', 'arrêté par la boutique : pas davantage');
-- La boutique le sait aussi, et avant d'annuler : la fiche ne promet pas un avoir qui ne se dépense plus.
create function pg_temp.fiche(p_nom text) returns text language plpgsql as $$
declare v jsonb;
begin
  perform tests.connecte('proprio_a'); v := public.gestion_commande(tests.id('A'), tests.num(p_nom)); reset role;
  return concat_ws(' ', v ->> 'par_avoir_millimes', v ->> 'avoir_arrete');
end $$;
select pg_temp.par_avoir('bon_avoir', 'expediee'), pg_temp.par_avoir('avoir_passe', 'expediee', now() - interval '1 day');
select is(pg_temp.fiche('bon_avoir') || ', ' || pg_temp.fiche('avoir_passe') || ', ' || pg_temp.fiche('livreur'), '107000 false, 107000 true, 0 false', 'en route : la fiche sait si l''avoir se dépensera encore');
select is(tests.compte('avoir_passe') ->> 'avoir_arrete', 'false', '… et le client, lui, n''a rien à en lire tant qu''elle est en route');
select is((tests.suivi('route') ->> 'avoir_revenu_millimes')::bigint, 107000::bigint, 'le suivi sans compte dit la somme');
select ok(tests.suivi('route')::text not like '%AVOIR-%', '… jamais le code : il se dépense');
select is((tests.compte('livreur') ->> 'avoir_revenu_millimes')::bigint, 0::bigint, 'sans avoir : rien à dire');

-- ---------------------------------------------------------------------
-- 3. Quelqu'un d'autre reçoit le colis
-- ---------------------------------------------------------------------
create function pg_temp.autre(p_nom text) returns text language sql as $$ select concat_ws(' ', tests.compte(p_nom) ->> 'autre_recoit', tests.compte(p_nom) ->> 'autre_appele') $$;
select pg_temp.pose('cadeau', 'expediee', 'cod', '{"recoit": "Mamie Zohra", "recoit_tel": "+21698765432"}'), pg_temp.pose('sans_tel', 'expediee', 'cod', '{"recoit": "Mamie Zohra"}'),
       pg_temp.pose('meme_tel', 'expediee', 'cod', '{"recoit": "Mamie Zohra", "recoit_tel": "+21620000001"}');
select is(pg_temp.autre('cadeau'), 'true true', 'elle reçoit le colis, et le livreur l''appelle');
select is(pg_temp.autre('sans_tel') || ', ' || pg_temp.autre('meme_tel'), 'true false, true false', 'sans son numéro, ou avec celui de l''acheteur : c''est l''acheteur qu''il appelle');
select pg_temp.pose('tel_seul', 'expediee', 'cod', '{"recoit_tel": "+21698765432"}');
select is(pg_temp.autre('tel_seul'), 'false true', 'un autre numéro sans autre nom : le livreur appelle ce numéro, l''acheteur reçoit et règle');
select is(pg_temp.autre('livreur'), 'false false', 'l''acheteur la reçoit');
select is(tests.suivi('cadeau') ->> 'autre_appele', 'true', 'le suivi sans compte le sait');
select ok(tests.suivi('cadeau')::text not like '%Zohra%' and tests.suivi('cadeau')::text not like '%98765432%', '… sans son nom ni son numéro');
update public.commandes set mode_livraison = 'retrait' where id = tests.id('sans_tel');
select is(pg_temp.autre('sans_tel'), 'false false', 'à retirer au magasin : personne ne reçoit de colis');

-- ---------------------------------------------------------------------
-- 3 bis. Annulée en route, puis perdue par le livreur : elle n'arrivera plus
-- ---------------------------------------------------------------------
create function pg_temp.perdu(p_nom text) returns text language sql as $$ select concat_ws(' ', tests.compte(p_nom) ->> 'colis_perdu', tests.suivi(p_nom) ->> 'colis_perdu', tests.compte(p_nom) #>> '{annulation,cause}') $$;
select pg_temp.pose(n, 'expediee') from unnest('{perdu_apres,perdu_tout_de_suite,perdu_refus}'::text[]) n;
select is(pg_temp.perdu('perdu_apres'), 'false false', 'en route : pas perdue');
select pg_temp.annule('perdu_apres', 'client'), pg_temp.annule('perdu_tout_de_suite', 'client', 'perdu');
-- Le stock n'attend le colis que si la boutique l'a réglé ainsi : c'est là qu'une commande refusée se dit perdue.
select pg_temp.regle('stock.retour_au_colis_revenu', 'true');
select pg_temp.refuse('perdu_refus');
select pg_temp.regle('stock.retour_au_colis_revenu', 'false');
select is(pg_temp.perdu('perdu_apres'), 'false false plus_voulue', 'annulée à sa demande, le colis revient : il peut encore passer chez lui');
select pg_temp.gerant(format('select public.gestion_colis_perdu(%L, %L)', tests.id('A'), tests.num(n))) from unnest('{perdu_apres,perdu_refus}'::text[]) n;
select is(pg_temp.perdu('perdu_apres') || ', ' || pg_temp.perdu('perdu_tout_de_suite'), 'true true plus_voulue, true true plus_voulue', 'le livreur l''a perdu, plus tard ou du même geste : on ne lui dit plus de le refuser');
select is(pg_temp.perdu('perdu_refus'), 'true true', 'revenue sans être livrée, puis perdue : comme avant');

-- ---------------------------------------------------------------------
-- 4. La page de fin, rouverte plus tard
-- ---------------------------------------------------------------------
create function pg_temp.page(p_nom text) returns jsonb language sql as $$ select public.commande_suivie(tests.id('A'), tests.num(p_nom), repeat('a', 64)) $$;
select pg_temp.pose('page', 'recue', 'konnect'), pg_temp.pose('page_route', 'expediee');
update public.commandes set jeton_suivi_hash = sha256(convert_to(repeat('a', 64), 'UTF8')) where id in (tests.id('page'), tests.id('page_route'));
select is(pg_temp.page('page') -> 'etat', 'null'::jsonb, 'reçue : la page de fin d''aujourd''hui suffit');
select is(pg_temp.page('page_route') #>> '{etat,statut}', 'expediee', 'partie : ce que dit le suivi');
select pg_temp.gerant(format('select public.gestion_annuler_partie(%L, %L, ''expediee'', ''autre'', ''revient'', ''Client injoignable'')', tests.id('A'), tests.num('page_route')));
select is(pg_temp.page('page_route') -> 'etat', tests.suivi('page_route') - 'lignes', 'annulée : les mêmes faits qu''au suivi, mot pour mot');
select ok(pg_temp.page('page_route') #> '{etat,annulation}' @> '{"partie": true}' and not (pg_temp.page('page_route') #> '{etat,annulation}') ? 'motif', '… sans le motif, comme au suivi');

-- ---------------------------------------------------------------------
-- 5. L'e-mail et le SMS
-- ---------------------------------------------------------------------
update public.courriels_commandes set etat = 'fait', fait_le = now(); update public.messages_commandes set etat = 'fait', fait_le = now();
update public.clients set email = null where id = tests.id('fiche_invite_a');
select pg_temp.pose('invite', 'expediee', 'konnect', '{"client": "fiche_invite_a", "email": "sana@essai.invalid"}'), pg_temp.pose('membre', 'expediee', 'cod', '{"recoit": "Zohra", "recoit_tel": "+21698765432"}');
update public.courriels_commandes set etat = 'fait', fait_le = now(); update public.messages_commandes set etat = 'fait', fait_le = now();
select pg_temp.annule('invite'), pg_temp.annule('membre', 'perdue', 'perdu');
select tests.service();
create temp table courriels as select x -> 'commande' as c from jsonb_array_elements(public.courriels_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'annulee';
create temp table sms as select x -> 'commande' as c from jsonb_array_elements(public.messages_commandes_file(tests.id('A'), 50)) x where x ->> 'evenement' = 'annulee';
reset role;
select is((select c ->> 'compte' from courriels where c ->> 'numero' = tests.num('invite')), 'false', 'sans compte, l''e-mail le sait : il mène au suivi');
select is((select c ->> 'compte' from courriels where c ->> 'numero' = tests.num('membre')), 'true', 'avec un compte, il y mène');
select is((select c ->> 'autre_appele' || ' ' || (c ->> 'remboursee') from courriels where c ->> 'numero' = tests.num('membre')), 'true false', 'l''e-mail reçoit les mêmes faits que le compte');
select is((select c -> 'annulation' from sms where c ->> 'numero' = tests.num('invite')), '{"par": "boutique", "partie": true, "cause": "jamais_arrivee", "revenu": false, "au_suivi": false}'::jsonb, 'le SMS sait que le colis peut encore arriver, sans le motif');
select is((select c ->> 'payee_en_ligne' || ' ' || (c ->> 'compte') from sms where c ->> 'numero' = tests.num('invite')), 'true false', '… qu''elle est payée, et qu''il n''a pas de compte');

-- ---------------------------------------------------------------------
-- 6. « Ce colis tarde » se ferme quand la commande finit
-- ---------------------------------------------------------------------
create function pg_temp.dit(p_nom text, p_genre text, p_message text default null, p_il_y_a interval default '0') returns void language sql as $$
  insert into public.commande_demandes (boutique_id, commande_id, genre, message, voie, cree_le) values (tests.id('A'), tests.id(p_nom), p_genre, p_message, 'compte', now() - p_il_y_a) $$;
create function pg_temp.attend(p_nom text) returns text[] language sql as $$
  select coalesce(array_agg(genre || coalesce(' : ' || message, '') order by genre), '{}') from public.commande_demandes where commande_id = tests.id(p_nom) and traitee_le is null $$;
select pg_temp.pose(n, 'expediee') from unnest('{tarde_annulee,tarde_livree,tarde_refusee,tarde_mots,tarde_suite,defaite}'::text[]) n;
select pg_temp.dit(n, 'retard') from unnest('{tarde_annulee,tarde_livree,tarde_refusee}'::text[]) n;
select pg_temp.annule('tarde_annulee'), pg_temp.refuse('tarde_refusee');
update public.commandes set statut = 'livree' where id = tests.id('tarde_livree');
select results_eq($$ select n, pg_temp.attend(n) from unnest('{tarde_annulee,tarde_livree,tarde_refusee}'::text[]) n $$,
  $$ values ('tarde_annulee'::text, '{}'::text[]), ('tarde_livree', '{}'), ('tarde_refusee', '{}') $$, 'annulée, livrée ou revenue : plus de « la boutique ne vous a pas encore répondu »');
select is((select issue from public.commande_demandes where commande_id = tests.id('tarde_annulee')), null, '… et on n''invente pas de réponse');
select pg_temp.dit('tarde_mots', 'retard', 'C''était pour samedi');
select pg_temp.dit('tarde_suite', 'message', 'Sonnez deux fois', '2 hours'), pg_temp.dit('tarde_suite', 'retard', 'Toujours rien', '1 hour'), pg_temp.dit('tarde_suite', 'relance', 'Avez-vous vu ?', '3 hours');
select pg_temp.annule('tarde_mots'), pg_temp.annule('tarde_suite');
select is(pg_temp.attend('tarde_mots'), array['message : C''était pour samedi'], 'ses mots, eux, attendent toujours une réponse');
select is(pg_temp.attend('tarde_suite'), array[E'message : Avez-vous vu ?\nSonnez deux fois\nToujours rien'], '… à la suite des autres, dans l''ordre où il les a écrits');
update public.commandes set statut = 'livree' where id = tests.id('defaite');
select pg_temp.dit('defaite', 'non_recue');
select is(pg_temp.attend('defaite'), '{non_recue}', 'marquée livrée, il n''a rien reçu : la boutique doit répondre');
select pg_temp.gerant(format('select public.gestion_defaire_geste(%L, %L, ''livree'')', tests.id('A'), tests.num('defaite')));
select is(pg_temp.attend('defaite'), '{non_recue}', '« Livrée » défait : elle cherche encore ce colis');
select pg_temp.annule('defaite');
select is(pg_temp.attend('defaite'), '{}', 'puis annulée, jamais arrivée : c''est réglé');

-- ---------------------------------------------------------------------
-- 7. Rien de tout cela ne s'appelle du dehors
-- ---------------------------------------------------------------------
select is((select count(*)::int from unnest('{anon,authenticated,service_role}'::text[]) r, unnest('{private.dit_a_l_acheteur(public.commandes),private.avoir_arrete(public.commandes),"private.demandes_servies(uuid,uuid,text[],text[],uuid)"}'::regprocedure[]) f
            where has_function_privilege(r, f, 'execute')), 0, 'réservées à la base');

select * from finish();
rollback;
