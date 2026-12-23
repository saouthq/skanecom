-- =====================================================================
-- 272 · Payer par chèque ou virement, à échéance (alpha, N030)
-- =====================================================================
begin;
\ir outils.psql

select plan(80);

create function tests.indice(p_sql text) returns text
language plpgsql as $$
declare
  v_indice text;
begin
  execute p_sql;
  raise exception 'passée' using hint = '__passee__';
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return case when v_indice = '__passee__' then null else coalesce(nullif(v_indice, ''), 'sans indice') end;
end;
$$;
grant execute on function tests.indice(text) to anon, authenticated, service_role;

do $$ begin perform tests.cree_utilisateur(u) from unnest(array['compta_a', 'vendeur_a']) u; end $$;
insert into plateforme.membres (boutique_id, user_id, role) values (tests.id('A'), tests.id('compta_a'), 'comptable'), (tests.id('A'), tests.id('vendeur_a'), 'vendeur');
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro');
-- Un compte ouvert par code SMS : son numéro est prouvé, la saisie retrouve sa fiche.
update auth.users set phone = '21620000001', phone_confirmed_at = now() where id = tests.id('client_a');
insert into public.comptes_pro (boutique_id, client_id, statut, raison_sociale) values (tests.id('A'), tests.id('fiche_client_a'), 'valide', 'Bâtiplus SARL');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('gaine'), tests.id('A'), tests.id('produit_a'), 'GAINE-25', '{"couleur": "Grise"}', 100000, 500, true);

-- Une commande saisie par l'équipe ; p_reglement : ce que l'écran a choisi (null : rien de dit).
create function pg_temp.saisit(p_tel text, p_reglement jsonb default null, p_mode text default 'domicile', p_cle text default gen_random_uuid()::text) returns text language sql as $$
  select public.gestion_saisir_commande(tests.id('A'), p_cle, case when p_mode = 'comptoir' then 'magasin' else 'telephone' end,
    jsonb_build_object('nom', 'Client', 'telephone', p_tel), jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)),
    case when p_mode = 'domicile' then '{"mode": "domicile", "ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}'::jsonb else jsonb_build_object('mode', p_mode) end,
    case when p_reglement is null then '{}'::jsonb else jsonb_build_object('reglement', p_reglement) end, true, null,
    100000 + case when p_mode = 'domicile' then 6000 else 0 end) ->> 'numero' $$;
create function tests.cmd(p_numero text) returns public.commandes language sql security definer as $$
  select * from public.commandes where boutique_id = tests.id('A') and numero = p_numero $$;
create function pg_temp.livre(p_numero text) returns void language sql as $$
  select public.gestion_expedier(tests.id('A'), p_numero, 'confirmee', 'Aramex', null);
  select public.gestion_livrer(tests.id('A'), p_numero, 'expediee') $$;
create function pg_temp.note(p_numeros text[], p_montant bigint, p_moyen text default 'cheque', p_ref text default null, p_cle text default null, p_le date default current_date) returns jsonb language sql as $$
  select public.gestion_noter_reglement(tests.id('A'), p_numeros, p_moyen, p_montant, p_le, p_ref, null, p_cle) $$;
create temp table n (nom text primary key, numero text);
grant all on n to authenticated;
create function pg_temp.n(p text) returns text language sql as $$ select numero from n where nom = p $$;

-- ---------------------------------------------------------------------
-- Éteint (paiement.echeance = non) : rien ne change
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
select is(tests.indice($$ select pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 30}') $$), 'reglement_coupe', '''paiement.echeance'' éteint : pas de chèque à trente jours');
select is(tests.indice(format($$ select public.gestion_regler_conditions_pro(tests.id('A'), %L, 'virement', 30) $$, tests.id('fiche_client_a'))), 'reglement_coupe', '… ni de conditions sur le compte du client');
insert into n select 'cod', pg_temp.saisit('20 000 001');
select is((tests.cmd(pg_temp.n('cod'))).mode_paiement::text, 'cod', 'une commande se paie à la livraison, comme avant');
select is(public.gestion_reglements_dus(tests.id('A')) ->> 'actif', 'false', 'Encaissements n''a rien à montrer');
reset role;
-- Des conditions posées avant qu'on éteigne ne valent plus.
update public.comptes_pro set reglement_moyen = 'virement', reglement_delai = 30 where client_id = tests.id('fiche_client_a');
select tests.connecte('proprio_a');
insert into n select 'cod2', pg_temp.saisit('20 000 001');
select is((tests.cmd(pg_temp.n('cod2'))).mode_paiement::text, 'cod', 'éteint, les conditions d''un client dorment');
reset role;
update public.comptes_pro set reglement_moyen = null, reglement_delai = null where client_id = tests.id('fiche_client_a');
delete from public.reglages where boutique_id = tests.id('A') and cle = 'paiement.echeance';
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'paiement.echeance', 'true');

-- ---------------------------------------------------------------------
-- Allumé : qui accorde quoi, à qui
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
insert into n select 'toujours_cod', pg_temp.saisit('20 000 001');
select is((tests.cmd(pg_temp.n('toujours_cod'))).mode_paiement::text, 'cod', '''paiement.echeance'' allumé, rien de dit, aucune condition au client : à la livraison');
select is(tests.indice($$ select pg_temp.saisit('20 000 003', '{"moyen": "cheque", "delai": 30}') $$), 'reglement_pro', 'un client sans compte professionnel : non');
select is(tests.indice($$ select pg_temp.saisit('20 000 001', '{"moyen": "troc", "delai": 30}') $$), 'reglement', 'un moyen inconnu : non');
select is(tests.indice($$ select pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 45}') $$), 'echeance', 'un délai inconnu : non');
select is(tests.indice($$ select pg_temp.saisit('20 000 001', '{"moyen": "cheque", "date": "2020-01-01"}') $$), 'echeance', 'une date passée : non');
select is(tests.indice(format($$ select pg_temp.saisit('20 000 001', '{"moyen": "cheque", "date": "%s"}') $$, current_date + 400)), 'echeance', 'une date dans plus d''un an : non');
insert into n select 'cheque30', pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 30}');
select results_eq($$ select mode_paiement::text, reglement_moyen, reglement_delai::int, echeance_le, statut_paiement::text from tests.cmd(pg_temp.n('cheque30')) $$,
  $$ values ('echeance'::text, 'cheque'::text, 30, null::date, 'en_attente'::text) $$, 'la direction accorde un chèque à 30 jours : pas de date tant que rien n''est livré');
insert into n select 'date', pg_temp.saisit('20 000 001', jsonb_build_object('moyen', 'virement', 'date', current_date + 10));
select is((tests.cmd(pg_temp.n('date'))).echeance_le, current_date + 10, 'une date convenue est là dès le départ');
insert into n select 'especes30', pg_temp.saisit('20 000 001', '{"moyen": "especes", "delai": 30}');
select is((tests.cmd(pg_temp.n('especes30'))).mode_paiement::text, 'echeance', 'des espèces à 30 jours : à échéance aussi');
insert into n select 'dit_cod', pg_temp.saisit('20 000 001', '{"moyen": "especes", "delai": 0}');
select is((tests.cmd(pg_temp.n('dit_cod'))).mode_paiement::text, 'cod', '« espèces, comptant » : le paiement à la livraison');

select is(tests.indice($$ select public.gestion_regler_conditions_pro(tests.id('A'), tests.id('fiche_invite_a'), 'cheque', 30) $$), 'reglement_pro', 'des conditions sans compte professionnel : non');
select lives_ok($$ select public.gestion_regler_conditions_pro(tests.id('A'), tests.id('fiche_client_a'), 'virement', 60) $$, 'les conditions de Bâtiplus : virement à 60 jours');
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_regler_conditions_pro(tests.id('A'), tests.id('fiche_client_a'), 'cheque', 30) $$, '42501', null, 'la confirmation ne change pas les conditions');
insert into n select 'office', pg_temp.saisit('20 000 001');
select results_eq($$ select reglement_moyen, reglement_delai::int from tests.cmd(pg_temp.n('office')) $$, $$ values ('virement'::text, 60) $$, 'sa commande les prend d''office, sans qu''on le dise');
select is(tests.indice($$ select pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 30}') $$), 'reglement_role', 'la confirmation n''accorde pas d''autres conditions');
insert into n select 'memes', pg_temp.saisit('20 000 001', '{"moyen": "virement", "delai": 60}');
select is((tests.cmd(pg_temp.n('memes'))).mode_paiement::text, 'echeance', '… mais vend aux siennes');
insert into n select 'confirm_cod', pg_temp.saisit('20 000 001', '{"moyen": "especes", "delai": 0}');
select is((tests.cmd(pg_temp.n('confirm_cod'))).mode_paiement::text, 'cod', '… ou contre paiement à la livraison');
select is(public.gestion_saisie_client(tests.id('A'), '20000001') -> 'reglement', '{"moyen": "virement", "delai": 60}'::jsonb, 'l''écran de saisie connaît ses conditions');

-- En ligne, par le tunnel.
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.max_en_attente', '0') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.connecte('client_a');
select is(public.mon_compte_pro(tests.id('A')) -> 'reglement', '{"moyen": "virement", "delai": 60}'::jsonb, 'l''acheteur sait comment il réglera');
insert into n select 'vitrine', public.passer_commande(tests.id('A'), 'essai-echeance-vitrine-01', jsonb_build_array(jsonb_build_object('variante_id', tests.id('gaine'), 'quantite', 1)),
  '{"nom": "Walid", "telephone": "20 000 001", "accepte_conditions": true}', '{"ligne1": "1 rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', 106000) ->> 'numero';
reset role;
select results_eq($$ select mode_paiement::text, reglement_moyen, reglement_delai::int from tests.cmd(pg_temp.n('vitrine')) $$, $$ values ('echeance'::text, 'virement'::text, 60) $$, 'sa commande en ligne porte ses conditions');
-- Le paiement en ligne essayé puis abandonné : elle revient à ses conditions, pas au livreur.
select public.konnect_ouvert((tests.cmd(pg_temp.n('vitrine'))).id, 'ref-essai-1', 'https://exemple.tn', 106000, 'essai');
select is((tests.cmd(pg_temp.n('vitrine'))).mode_paiement::text, 'konnect', 'il choisit de payer en ligne');
select tests.connecte('proprio_a');
select public.gestion_payer_a_la_livraison(tests.id('A'), pg_temp.n('vitrine'));
select is((tests.cmd(pg_temp.n('vitrine'))).mode_paiement::text, 'echeance', '… puis non : ses conditions reviennent');

-- ---------------------------------------------------------------------
-- Livrée : due, pas encaissée
-- ---------------------------------------------------------------------
select pg_temp.livre(pg_temp.n('cheque30'));
select results_eq($$ select statut::text, statut_paiement::text, echeance_le from tests.cmd(pg_temp.n('cheque30')) $$,
  $$ values ('livree'::text, 'en_attente'::text, (now() at time zone 'Africa/Tunis')::date + 30) $$, 'livrée : pas payée, due dans 30 jours');
select public.gestion_defaire_geste(tests.id('A'), pg_temp.n('cheque30'));
select is((tests.cmd(pg_temp.n('cheque30'))).echeance_le, null, 'la livraison défaite, la date s''en va');
select public.gestion_livrer(tests.id('A'), pg_temp.n('cheque30'), 'expediee');
insert into n select 'comptoir', pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 0}', 'comptoir');
select results_eq($$ select statut::text, statut_paiement::text, echeance_le from tests.cmd(pg_temp.n('comptoir')) $$,
  $$ values ('livree'::text, 'en_attente'::text, (now() at time zone 'Africa/Tunis')::date) $$, 'au comptoir, il repart avec : due aujourd''hui, pas « payée »');
insert into n select 'comptoir_cod', pg_temp.saisit('20 000 001', '{"moyen": "especes", "delai": 0}', 'comptoir');
select is((tests.cmd(pg_temp.n('comptoir_cod'))).statut_paiement::text, 'paye', 'payée au comptoir : payée, comme avant');

-- Ce qui est dû.
reset role;
update public.commandes set echeance_le = echeance_le - 45 where numero = pg_temp.n('comptoir') and boutique_id = tests.id('A');
-- (un délai se recalcule de la livraison : on recule la livraison elle-même)
update public.commandes set livree_at = now() - interval '45 days', statut_paiement = 'en_attente' where numero = pg_temp.n('comptoir') and boutique_id = tests.id('A');
select tests.connecte('compta_a');
create function pg_temp.dus() returns jsonb language sql as $$ select public.gestion_reglements_dus(tests.id('A')) $$;
select is((pg_temp.dus() ->> 'du_millimes')::bigint, 206000::bigint, 'dû : le colis livré et la vente au comptoir');
select is((pg_temp.dus() ->> 'retard_millimes')::bigint, 100000::bigint, 'en retard : la vente d''il y a 45 jours');
select is(jsonb_array_length(pg_temp.dus() -> 'clients'), 1, 'un seul client');
select is(pg_temp.dus() -> 'clients' -> 0 ->> 'nom', 'Client A', '… son nom');
select is(pg_temp.dus() -> 'clients' -> 0 ->> 'raison_sociale', 'Bâtiplus SARL', '… et sa société');
select is(pg_temp.dus() -> 'clients' -> 0 -> 'commandes' -> 0 ->> 'numero', pg_temp.n('comptoir'), 'la plus ancienne échéance d''abord');
select is((pg_temp.dus() -> 'clients' -> 0 -> 'commandes' -> 0 ->> 'retard_jours')::int, 45, '… en retard de 45 jours');
select is((pg_temp.dus() ->> 'a_livrer_millimes')::bigint, 5 * 106000::bigint, 'pas encore livrées : comptées à part, rien n''est réclamé');
select tests.connecte('vendeur_a');
select throws_ok($$ select pg_temp.dus() $$, '42501', null, 'le magasin ne lit pas ce que doivent les clients');
select tests.connecte('proprio_b');
select throws_ok($$ select pg_temp.dus() $$, '42501', null, 'une autre boutique non plus');

-- ---------------------------------------------------------------------
-- Noter un règlement
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok($$ select pg_temp.note(array[pg_temp.n('cheque30')], 1000) $$, '42501', null, 'la confirmation ne note pas l''argent');
select tests.connecte('lecture_a');
select throws_ok($$ select pg_temp.note(array[pg_temp.n('cheque30')], 1000) $$, '42501', null, 'la lecture non plus');
select tests.connecte('compta_a');
select is(tests.indice($$ select pg_temp.note('{}', 1000) $$), 'commandes', 'sans commande : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cheque30')], 1000, 'troc') $$), 'moyen', 'un moyen inconnu : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cheque30')], 0) $$), 'montant', 'zéro : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cheque30')], 1000, 'cheque', null, null, (now() at time zone 'Africa/Tunis')::date + 1) $$), 'date', 'une date à venir : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cheque30')], 1000, 'cheque', repeat('x', 81)) $$), 'texte', 'une référence trop longue : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cod')], 1000) $$), 'commande', 'une commande payée au livreur : non');
select is(tests.indice($$ select pg_temp.note(array['MAY-0000-00000'], 1000) $$), 'commande', 'une commande inconnue : non');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('cheque30')], 106001) $$), 'trop', 'plus qu''il ne doit : non');

select is((pg_temp.note(array[pg_temp.n('cheque30'), pg_temp.n('comptoir')], 150000, 'cheque', 'BIAT 0045120', 'cle-reglement-000001') ->> 'reste_millimes')::bigint, 56000::bigint,
  'un chèque de 150 pour deux commandes de 206 : reste 56');
select results_eq($$ select regle_millimes, statut_paiement::text from tests.cmd(pg_temp.n('comptoir')) $$, $$ values (100000::bigint, 'paye'::text) $$, 'la plus ancienne échéance est payée d''abord');
select results_eq($$ select regle_millimes, statut_paiement::text from tests.cmd(pg_temp.n('cheque30')) $$, $$ values (50000::bigint, 'en_attente'::text) $$, 'l''autre reste due pour le reste');
select is(pg_temp.note(array[pg_temp.n('cheque30'), pg_temp.n('comptoir')], 150000, 'cheque', 'BIAT 0045120', 'cle-reglement-000001') ->> 'rejoue', 'true', 'le même envoi deux fois : un seul règlement');
select is(tests.indice($$ select pg_temp.note(array[pg_temp.n('comptoir')], 1000) $$), 'deja', 'une commande réglée ne se règle plus');
select ok(exists (select 1 from jsonb_array_elements(public.gestion_commande(tests.id('A'), pg_temp.n('cheque30')) -> 'historique') h
                   where h ->> 'commentaire' like 'Règlement reçu : 50,000 TND par chèque (BIAT 0045120), reste 56,000 TND.'), 'l''historique de la commande le dit');
select results_eq($$ select r ->> 'client', (r ->> 'montant_millimes')::bigint, r ->> 'reference' from jsonb_array_elements(pg_temp.dus() -> 'reglements') r $$,
  $$ values ('Client A'::text, 150000::bigint, 'BIAT 0045120'::text) $$, 'le journal des règlements');
select is((public.gestion_reglement_commande(tests.id('A'), pg_temp.n('cheque30')) ->> 'reste_millimes')::bigint, 56000::bigint, 'la fiche : ce qui reste dû');
select lives_ok($$ select pg_temp.note(array[pg_temp.n('cheque30')], 56000, 'virement', 'VIR-77') $$, 'le solde, par virement');
select is((tests.cmd(pg_temp.n('cheque30'))).statut_paiement::text, 'paye', 'tout est reçu : payée');

-- Revenu impayé.
select is(tests.indice($$ select public.gestion_annuler_reglement(tests.id('A'), (pg_temp.dus() -> 'reglements' -> 0 ->> 'id')::uuid, 'oubli') $$), 'motif', 'annuler dit pourquoi');
select is((select (public.gestion_annuler_reglement(tests.id('A'), (r ->> 'id')::uuid, 'impaye') ->> 'montant_millimes')::bigint from jsonb_array_elements(pg_temp.dus() -> 'reglements') r where r ->> 'moyen' = 'cheque'),
  150000::bigint, 'le chèque revient impayé');
select results_eq($$ select regle_millimes, statut_paiement::text from tests.cmd(pg_temp.n('comptoir')) $$, $$ values (0::bigint, 'en_attente'::text) $$, 'la commande est due de nouveau');
select is((tests.cmd(pg_temp.n('cheque30'))).regle_millimes, 56000::bigint, '… l''autre garde son virement');
select is(tests.indice($$ select public.gestion_annuler_reglement(tests.id('A'), (select (r ->> 'id')::uuid from jsonb_array_elements(pg_temp.dus() -> 'reglements') r where r ->> 'moyen' = 'cheque'), 'erreur') $$), 'reglement', 'une fois');

-- ---------------------------------------------------------------------
-- Il rapporte une pièce avant d'avoir réglé : déduite de ce qu'il doit
-- ---------------------------------------------------------------------
select tests.connecte('proprio_a');
insert into n select 'rapporte', pg_temp.saisit('20 000 001', '{"moyen": "cheque", "delai": 30}');
select pg_temp.livre(pg_temp.n('rapporte'));
create function pg_temp.rapporte(p_montant bigint, p_mode text) returns jsonb language sql as $$
  select public.gestion_retour_client(tests.id('A'), pg_temp.n('rapporte'),
    jsonb_build_array(jsonb_build_object('ligne_id', (select l.id from public.commande_lignes l where l.commande_id = (tests.cmd(pg_temp.n('rapporte'))).id), 'quantite', 1, 'remettre', true)),
    'avis', null, p_montant, p_mode) $$;
select is(tests.indice($$ select pg_temp.rapporte(50000, 'especes') $$), 'mode', 'il n''a rien réglé : on ne lui rend pas d''espèces');
select is(tests.indice($$ select pg_temp.rapporte(106001, 'deduit') $$), 'montant', 'pas plus que ce qu''il doit');
select is(tests.indice($$ select pg_temp.rapporte(0, 'deduit') $$), 'montant', 'déduire dit combien');
select is(pg_temp.rapporte(50000, 'deduit') ->> 'mode', 'deduit', 'la pièce rapportée se déduit');
select results_eq($$ select rembourse_millimes, regle_millimes, statut_paiement::text from tests.cmd(pg_temp.n('rapporte')) $$, $$ values (50000::bigint, 0::bigint, 'en_attente'::text) $$, 'il doit d''autant moins');
select is((public.gestion_reglement_commande(tests.id('A'), pg_temp.n('rapporte')) ->> 'reste_millimes')::bigint, 56000::bigint, 'le reste dû le dit');
select is((public.gestion_annuler_retour(tests.id('A'), pg_temp.n('rapporte'), (select r.id from public.commande_remboursements r where r.commande_id = (tests.cmd(pg_temp.n('rapporte'))).id)) is not null), true, 'et s''annule comme un autre');

-- ---------------------------------------------------------------------
-- Changer le règlement d'une commande déjà passée
-- ---------------------------------------------------------------------
select tests.connecte('confirm_a');
select throws_ok($$ select public.gestion_regler_commande(tests.id('A'), pg_temp.n('cod'), '{"moyen": "cheque", "delai": 30}') $$, '42501', null, 'la direction seule');
select tests.connecte('proprio_a');
select is(public.gestion_regler_commande(tests.id('A'), pg_temp.n('cod'), '{"moyen": "cheque", "delai": 30}') ->> 'moyen', 'cheque', 'une commande à la livraison passe à échéance');
select is(public.gestion_regler_commande(tests.id('A'), pg_temp.n('cod'), '{"moyen": "especes", "delai": 0}') ->> 'a_echeance', 'false', '… et revient');
select is(tests.indice($$ select public.gestion_regler_commande(tests.id('A'), pg_temp.n('cheque30'), '{"moyen": "especes", "delai": 0}') $$), 'change', 'en partie réglée : elle reste à échéance');
select is((public.gestion_regler_commande(tests.id('A'), pg_temp.n('comptoir'), jsonb_build_object('moyen', 'cheque', 'date', current_date + 5)) ->> 'echeance_le')::date, current_date + 5, 'livrée et due : on lui donne une autre date');
select public.gestion_expedier(tests.id('A'), pg_temp.n('cod2'), 'confirmee', 'Aramex', null);
select is(tests.indice($$ select public.gestion_regler_commande(tests.id('A'), pg_temp.n('cod2'), '{"moyen": "cheque", "delai": 30}') $$), 'partie', 'le livreur est parti avec un montant à encaisser : trop tard');

-- Le réglage éteint après coup : les commandes déjà à échéance restent dues.
reset role;
update public.reglages set valeur = 'false' where boutique_id = tests.id('A') and cle = 'paiement.echeance';
select tests.connecte('proprio_a');
select ok((pg_temp.dus() ->> 'du_millimes')::bigint > 0, 'éteint ensuite : ce qui était dû le reste');

select * from finish();
rollback;
