-- =====================================================================
-- 424 · Des factures datées du mois et pas dans sa TVA : la page et ses
--       tableurs les nomment, avec leur montant (Nadia N110)
-- =====================================================================
begin;
\ir outils.psql

select plan(19);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'),
  (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create function tests.commande(p_nom text, p_total bigint, p_livree timestamptz) returns void language sql security definer set search_path = '' as $$
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut, statut_paiement, sous_total_millimes, total_millimes, created_at, confirmee_at, expediee_at, livree_at, cloturee_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Leïla', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', (case when p_livree is null then 'expediee' else 'livree' end)::public.statut_commande,
          (case when p_livree is null then 'en_attente' else 'paye' end)::public.statut_paiement, p_total, p_total, '2025-12-20 10:00+01', '2025-12-20 11:00+01', '2025-12-21 10:00+01', p_livree, p_livree);
  insert into public.commande_lignes (boutique_id, commande_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes) values (tests.id('A'), tests.id(p_nom), 'Manteau', p_total, 1, p_total);
$$;
create function tests.n(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
alter table public.factures disable trigger factures_figees;
create function tests.date_au(p_numero text, p_le timestamptz) returns text language sql volatile security definer set search_path = '' as $$
  update public.factures set emise_le = p_le where boutique_id = tests.id('A') and numero = p_numero returning numero $$;
create function tests.facture(p_nom text, p_le timestamptz) returns text language sql volatile as $$ select tests.date_au(public.gestion_faire_facture(tests.id('A'), tests.n(p_nom)) ->> 'numero', p_le) $$;
create function tests.avoir(p_nom text, p_le timestamptz) returns text language sql volatile as $$ select tests.date_au(public.gestion_faire_avoir(tests.id('A'), tests.n(p_nom), null, 'Essai') ->> 'numero', p_le) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Janvier 2026 : une vente livrée et facturée ; Leïla (338) et l'échange de Sonia (13), facturées le 18 et pas livrées.
select tests.commande('ok', 119000, '2026-01-10 10:00+01'), tests.commande('leila', 338000, null), tests.commande('sonia', 13000, null), tests.commande('decembre', 59500, '2025-12-22 10:00+01');
select tests.connecte('proprio_a');
create function pg_temp.t(p_mois date) returns jsonb language sql as $$ select public.gestion_tva_periode(tests.id('A'), p_mois, (p_mois + interval '1 month')::date - 1) $$;
create temporary table f (nom text primary key, numero text);
insert into f values ('ok', tests.facture('ok', '2026-01-10 11:00+01'));
select is(pg_temp.t('2026-01-01') -> 'hors_du_mois', 'null'::jsonb, 'tout est livré : rien à signaler');
insert into f values ('leila', tests.facture('leila', '2026-01-18 10:00+01')), ('sonia', tests.facture('sonia', '2026-01-18 10:05+01'));
select is(pg_temp.t('2026-01-01') #>> '{total,tva}', '19000', 'la TVA de janvier suit la livraison : elle ne change pas');
select is((pg_temp.t('2026-01-01') -> 'hors_du_mois') - 'documents', '{"nombre": 2, "ttc": 351000, "tva": 56042}'::jsonb, 'deux factures, 351,000 dont 56,042 de TVA : les chiffres de Nadia');
select is((select string_agg(concat_ws(' ', d.numero = f.numero, d.client, d.ttc, d.tva, d.pourquoi), ' ; ' order by d.ttc desc)
             from jsonb_to_recordset(pg_temp.t('2026-01-01') #> '{hors_du_mois,documents}') d(numero text, commande text, client text, ttc bigint, tva bigint, pourquoi text) join f on tests.n(f.nom) = d.commande),
  't Leïla 338000 53966 pas_livree ; t Leïla 13000 2076 pas_livree', 'chacune nommée, avec sa TVA, et pourquoi');

-- Déjà livrée en décembre, facturée en janvier.
insert into f values ('decembre', tests.facture('decembre', '2026-01-05 10:00+01'));
select is((select d ->> 'pourquoi' || ' ' || left(d ->> 'tva_le', 7) from jsonb_array_elements(pg_temp.t('2026-01-01') #> '{hors_du_mois,documents}') d where d ->> 'commande' = tests.n('decembre')), 'autre_mois 2025-12', 'livrée en décembre : elle y compte déjà');

-- Le tableur de la TVA : elles y sont, et la somme de ses colonnes reste la déclaration.
create temporary table e as select x.* from jsonb_to_recordset(public.gestion_export_tva(tests.id('A'), '2026-01-01', '2026-01-31')) x(date timestamptz, nature text, numero text, facture text, tva bigint, hors_ttc bigint, hors_tva bigint, compte_le date, pourquoi text);
select is((select sum(tva) from e), 19000::numeric, 'le tableur : la somme de la TVA est celle de l''écran');
select is((select string_agg(nature || ' ' || hors_ttc || '/' || hors_tva || ' ' || pourquoi || coalesce(' ' || compte_le, ''), ' ; ' order by date) from e where facture is not null),
  'facture_hors 59500/9500 autre_mois 2025-12-22 ; facture_hors 338000/53966 pas_livree ; facture_hors 13000/2076 pas_livree', '… et les trois factures, dans leurs colonnes à elles');
select is((select count(*)::int from e where date is null), 0, '… chacune à sa date');
-- Celui des factures : plus de case vide sans explication.
select is((select string_agg(coalesce(x.tva_le::text, x.pourquoi), ' ; ' order by x.ttc desc) from jsonb_to_recordset(public.gestion_export_factures(tests.id('A'), '2026-01-01', '2026-01-31')) x(ttc bigint, tva_le date, pourquoi text)),
  'pas_livree ; 2026-01-10 ; 2025-12-22 ; pas_livree', 'le tableur des factures dit « pas encore livrée »');

-- Livrée en février : elle quitte « pas encore livrée » et compte en février.
reset role;
update public.commandes set statut = 'livree', livree_at = '2026-02-03 10:00+01', cloturee_at = '2026-02-03 10:00+01' where id = tests.id('leila');
update public.commandes set livree_at = '2026-02-03 10:00+01' where id = tests.id('leila');
select tests.connecte('proprio_a');
select is((select d ->> 'pourquoi' || ' ' || left(d ->> 'tva_le', 7) from jsonb_array_elements(pg_temp.t('2026-01-01') #> '{hors_du_mois,documents}') d where d ->> 'commande' = tests.n('leila')), 'autre_mois 2026-02', 'livrée en février : janvier dit où elle est passée');
select is(pg_temp.t('2026-02-01') #>> '{total,tva}', '53966', '… et février la compte');
select is(pg_temp.t('2026-02-01') -> 'hors_du_mois', 'null'::jsonb, '… sans facture en trop de ce côté');

-- Refusée : elle ne comptera jamais.
reset role;
update public.commandes set statut = 'refusee', refus_origine = 'client', livree_at = null, cloturee_at = '2026-02-04 10:00+01' where id = tests.id('sonia');
select tests.connecte('proprio_a');
select is((select d ->> 'pourquoi' from jsonb_array_elements(pg_temp.t('2026-01-01') #> '{hors_du_mois,documents}') d where d ->> 'commande' = tests.n('sonia')), 'annulee', 'refusée : elle ne comptera pas');
select is((select x.pourquoi from jsonb_to_recordset(public.gestion_export_factures(tests.id('A'), '2026-01-01', '2026-01-31')) x(commande text, pourquoi text) where x.commande = tests.n('sonia')), 'annulee', '… le tableur des factures aussi');
-- Annulée par un avoir dans le mois : les deux s'effacent.
select isnt(tests.avoir('sonia', '2026-01-25 10:00+01'), null, 'son avoir, fait en janvier');
select is((select count(*)::int from jsonb_array_elements(pg_temp.t('2026-01-01') #> '{hors_du_mois,documents}') d where d ->> 'commande' = tests.n('sonia')), 0, '… facture et avoir s''effacent : plus rien à en dire');

-- Un seul magasin : les factures d'ailleurs n'y sont pas. Et une autre boutique ne voit rien.
select is(public.gestion_tva_periode(tests.id('A'), '2026-01-01', '2026-01-31', gen_random_uuid()) -> 'hors_du_mois', 'null'::jsonb, 'un autre magasin : rien');
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_tva_periode(tests.id('A'), '2026-01-01', '2026-01-31') $$, '42501', null, 'une autre boutique, non');
reset role;
select is(has_function_privilege('authenticated', 'private.factures_hors_periode(uuid,date,date,uuid)', 'execute'), false, 'la source ne s''appelle pas de l''extérieur');

select * from finish();
rollback;
