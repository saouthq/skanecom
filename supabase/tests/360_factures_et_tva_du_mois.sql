-- =====================================================================
-- 360 · Des factures du mois à la TVA du mois, au millime (alpha, Mourad
--       N077 ; …_factures_et_tva_du_mois)
-- =====================================================================
begin;
\ir outils.psql

select plan(28);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'),
  (tests.id('A'), 'legal.raison_sociale', '"Essai SARL"'), (tests.id('A'), 'legal.adresse', '"12 avenue de Carthage, Tunis"'), (tests.id('A'), 'legal.matricule_fiscal', '"7654321B/A/M/000"')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p_disj'), tests.id('A'), 'disjoncteur', 'Disjoncteur', true, null), (tests.nouvel_id('p_cable'), tests.id('A'), 'cable', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('disj'), tests.id('A'), tests.id('p_disj'), 'DISJ', '{}', 50000, 100), (tests.nouvel_id('cable'), tests.id('A'), tests.id('p_cable'), 'CABLE', '{}', 107000, 100);

-- 2 disjoncteurs (19 %) et 1 câble (7 %), 20,700 de remise, 7,000 de livraison : 193,300, dont 21,787 de TVA.
create function tests.commande(p_nom text, p_livree timestamptz default null, p_jusque text default 'livree') returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, livraison_code_postal,
                                sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Hajer Ben Salah', '+21620000001', '1 rue de Rome', 'Tunis', 'tunis', '1000', 207000, 7000, 20700, 193300);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  values (tests.nouvel_id(p_nom || '_disj'), tests.id('A'), tests.id(p_nom), tests.id('disj'), 'Disjoncteur', 'DISJ', 50000, 2, 100000),
         (tests.nouvel_id(p_nom || '_cable'), tests.id('A'), tests.id(p_nom), tests.id('cable'), 'Câble', 'CABLE', 107000, 1, 107000);
  update public.commandes set statut = 'confirmee' where id = tests.id(p_nom);
  if p_jusque = 'confirmee' then return; end if;
  update public.commandes set statut = 'expediee' where id = tests.id(p_nom);
  if p_jusque = 'expediee' then return; end if;
  update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = tests.id(p_nom);
  update public.commandes set livree_at = p_livree where id = tests.id(p_nom);
end; $$;
create function tests.n(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
-- La facture, ou l'avoir, faite ce jour-là.
alter table public.factures disable trigger factures_figees;
create function tests.date_au(p_numero text, p_le timestamptz) returns text language sql volatile security definer set search_path = '' as $$
  update public.factures set emise_le = p_le where boutique_id = tests.id('A') and numero = p_numero returning numero $$;
create function tests.facture(p_nom text, p_le timestamptz) returns text language sql volatile as $$
  select tests.date_au(public.gestion_faire_facture(tests.id('A'), tests.n(p_nom)) ->> 'numero', p_le) $$;
create function tests.avoir(p_nom text, p_le timestamptz, p_remboursement uuid default null) returns text language sql volatile as $$
  select tests.date_au(public.gestion_faire_avoir(tests.id('A'), tests.n(p_nom), p_remboursement, 'Essai') ->> 'numero', p_le) $$;
create function tests.rend(p_nom text, p_ligne text, p_montant bigint, p_le timestamptz) returns void language plpgsql volatile as $$
begin
  perform public.gestion_retour_client(tests.id('A'), tests.n(p_nom), jsonb_build_array(jsonb_build_object('ligne_id', tests.id(p_ligne), 'quantite', 1, 'remettre', true)), 'defaut', null, p_montant, 'especes');
  perform tests.rendu_le(p_nom, p_le);
end; $$;
create function tests.rendu_le(p_nom text, p_le timestamptz) returns void language sql volatile security definer set search_path = '' as $$
  update public.commande_retours set created_at = p_le where commande_id = tests.id(p_nom);
  update public.commande_remboursements set created_at = p_le where commande_id = tests.id(p_nom) $$;
create function tests.remboursement(p_nom text) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.commande_remboursements where commande_id = tests.id(p_nom) $$;
-- « genre mois : ttc / tva (commandes) », une ligne après l'autre.
create function tests.lignes(p_mois date) returns text language sql stable as $$
  select coalesce(string_agg((l ->> 'genre') || coalesce(' ' || (l ->> 'mois'), '') || ' : ' || (l ->> 'ttc') || '/' || (l ->> 'tva') || ' (' || (l ->> 'commandes') || ')', ' ; ' order by n), 'rien')
    from jsonb_array_elements(public.gestion_factures(tests.id('A'), p_mois) #> '{rapprochement,lignes}') with ordinality x(l, n) $$;
-- Le total des factures et les lignes font la TVA du mois : « 0/0 » ; et cette TVA est celle de l'écran « TVA du mois ».
create function tests.reste(p_mois date) returns text language sql stable as $$
  select (f ->> 'total_millimes')::bigint + coalesce((select sum((l ->> 'ttc')::bigint) from jsonb_array_elements(f #> '{rapprochement,lignes}') l), 0) - (t #>> '{total,ttc}')::bigint
         || '/' || (f ->> 'total_millimes')::bigint - (f ->> 'ht_millimes')::bigint + coalesce((select sum((l ->> 'tva')::bigint) from jsonb_array_elements(f #> '{rapprochement,lignes}') l), 0) - (t #>> '{total,tva}')::bigint
         || case when f #> '{rapprochement,ttc}' = t #> '{total,ttc}' and f #> '{rapprochement,tva}' = t #> '{total,tva}' then '' else ' : pas la TVA de l''écran' end
    from public.gestion_factures(tests.id('A'), p_mois) f, public.gestion_tva_periode(tests.id('A'), p_mois, (p_mois + interval '1 month')::date - 1) t $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.commande('avant', '2026-09-28 10:00+01'), tests.commande('partie', null, 'expediee'), tests.commande('apres', '2026-11-03 10:00+01'), tests.commande('ok', '2026-10-10 10:00+01'),
       tests.commande('sans', '2026-10-12 10:00+01'), tests.commande('tard', '2026-10-14 10:00+01'), tests.commande('rendue', '2026-10-08 10:00+01'), tests.commande('lachee', null, 'confirmee');

-- Un mois où tout est livré et facturé : les deux disent la même chose.
select tests.connecte('proprio_a');
select is(tests.facture('ok', '2026-10-10 11:00+01') is not null, true, 'une facture le jour de la livraison');
select is((select f ->> 'total_millimes' || ', dont ' || ((f ->> 'total_millimes')::bigint - (f ->> 'ht_millimes')::bigint) from public.gestion_factures(tests.id('A'), '2026-10-01') f), '193300, dont 21787', '193,300 au journal, dont 21,787 de TVA');

-- Ce que Mourad a vécu : facturée en octobre et déjà dans la TVA de septembre ; facturée avant d'être livrée.
select tests.facture('avant', '2026-10-02 10:00+01'), tests.facture('partie', '2026-10-05 10:00+01');
select is(tests.lignes('2026-10-01'), 'autre_mois 2026-09 : -193300/-21787 (1) ; pas_livrees : -193300/-21787 (1) ; sans_facture : 579900/65361 (3)', 'déjà en septembre, pas encore livrée, et trois ventes sans facture');
select is(tests.reste('2026-10-01'), '0/0', 'le compte tombe juste sur la TVA du mois');
select is((select l -> 'documents' from jsonb_array_elements(public.gestion_factures(tests.id('A'), '2026-10-01') #> '{rapprochement,lignes}') l where l ->> 'genre' = 'pas_livrees'),
  jsonb_build_array(jsonb_build_object('numero', (select f.numero from public.gestion_factures(tests.id('A'), '2026-10-01') g, jsonb_to_recordset(g -> 'documents') f(numero text, commande text) where f.commande = tests.n('partie')), 'commande', tests.n('partie'))), 'chaque ligne nomme ses factures');

-- Un retour sans facture se déduit des ventes sans facture ; sur une facture, son avoir manque, puis se fait le mois suivant.
select tests.rend('sans', 'sans_disj', 45000, '2026-10-15 10:00+01');
select is(tests.lignes('2026-10-01'), 'autre_mois 2026-09 : -193300/-21787 (1) ; pas_livrees : -193300/-21787 (1) ; sans_facture : 534900/58176 (3)', '45,000 rendus sans facture : 7,185 de TVA en moins');
select tests.facture('rendue', '2026-10-08 11:00+01');
select tests.rend('rendue', 'rendue_cable', 96300, '2026-10-16 10:00+01');
select is(tests.lignes('2026-10-01'), 'autre_mois 2026-09 : -193300/-21787 (1) ; pas_livrees : -193300/-21787 (1) ; sans_facture : 341600/36389 (2) ; avoirs_a_faire : -96300/-6300 (1)', '96,300 rendus à 7 % : l''avoir est à faire');
select is(tests.reste('2026-10-01'), '0/0', 'toujours juste');
select tests.avoir('rendue', '2026-11-02 10:00+01', tests.remboursement('rendue'));
select is(tests.lignes('2026-10-01'), 'autre_mois 2026-09 : -193300/-21787 (1) ; pas_livrees : -193300/-21787 (1) ; faites_ailleurs 2026-11 : -96300/-6300 (1) ; sans_facture : 341600/36389 (2)', 'l''avoir fait en novembre, pour un retour d''octobre');
select is(tests.lignes('2026-11-01'), 'autre_mois 2026-10 : 96300/6300 (1) ; sans_facture : 193300/21787 (1)', 'en novembre : cet avoir est déjà dans la TVA d''octobre');

-- Facturée après la livraison, ou livrée après la facture, d'un mois à l'autre.
select tests.facture('tard', '2026-11-04 10:00+01'), tests.facture('apres', '2026-10-20 10:00+01');
select is(tests.lignes('2026-10-01'),
  'autre_mois 2026-09 : -193300/-21787 (1) ; autre_mois 2026-11 : -193300/-21787 (1) ; pas_livrees : -193300/-21787 (1) ; faites_ailleurs 2026-11 : 97000/15487 (2) ; sans_facture : 148300/14602 (1)', 'octobre, mois par mois');
select is(tests.reste('2026-10-01') || ' ' || tests.reste('2026-11-01'), '0/0 0/0', 'octobre et novembre tombent juste');
select is(tests.lignes('2026-11-01'), 'autre_mois 2026-10 : -97000/-15487 (2) ; faites_ailleurs 2026-10 : 193300/21787 (1)', 'novembre : facturée en octobre, elle entre dans sa TVA');

-- Annulée et refaite dans le mois : rien ne bouge, et les deux papiers ne se montrent pas.
select tests.avoir('partie', '2026-10-06 10:00+01');
select tests.facture('partie', '2026-10-06 11:00+01');
select is((select (l ->> 'ttc') || ' ' || jsonb_array_length(l -> 'documents') from jsonb_array_elements(public.gestion_factures(tests.id('A'), '2026-10-01') #> '{rapprochement,lignes}') l where l ->> 'genre' = 'pas_livrees'), '-193300 1', 'refaite : seule la bonne est dite');

-- Annulée avant d'être livrée : jamais dans la TVA ; son avoir la retire du mois où il se fait.
select tests.facture('lachee', '2026-10-21 10:00+01');
reset role;
update public.commandes set statut = 'annulee' where id = tests.id('lachee');
select tests.connecte('proprio_a');
select is(tests.lignes('2026-10-01') like '%pas_livrees : -193300/-21787 (1) ; annulees : -193300/-21787 (1) ;%', true, 'une commande annulée, facturée');
select tests.avoir('lachee', '2026-11-07 10:00+01');
select is(tests.lignes('2026-11-01'), 'autre_mois 2026-10 : -97000/-15487 (2) ; annulees : 193300/21787 (1) ; faites_ailleurs 2026-10 : 193300/21787 (1)', 'son avoir, en novembre');
select is(tests.reste('2026-10-01') || ' ' || tests.reste('2026-11-01'), '0/0 0/0', 'et tout tombe juste');

-- Un échange contre moins cher, sur une vente facturée : l'argent est rendu, l'avoir attend la remise de la nouvelle pièce.
-- Ce n'est ni une vente sans facture, ni un avoir à faire.
reset role;
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('petit'), tests.id('A'), tests.id('p_disj'), 'PETIT', '{"calibre":"10 A"}', 20000, 100);
create function tests.echange(p_a_vide boolean, p_encaisser bigint, p_rendre bigint) returns jsonb language sql volatile as $$
  select public.gestion_echanger(tests.id('A'), tests.n('change'), 'cle-echange-0000000360', jsonb_build_array(jsonb_build_object('ligne_id', tests.id('change_disj'), 'quantite', 1, 'remettre', true)),
    jsonb_build_array(jsonb_build_object('variante_id', tests.id('petit'), 'quantite', 1)), 'taille', null, '{"mode":"envoi","piece":"livreur"}', '{"mode":"especes"}', p_a_vide, p_encaisser, p_rendre) $$;
grant execute on function tests.echange(boolean, bigint, bigint) to authenticated;
select tests.commande('change', '2026-10-20 10:00+01');
select tests.connecte('proprio_a');
select tests.facture('change', '2026-10-20 11:00+01');
select tests.echange(false, (x ->> 'a_encaisser_millimes')::bigint, (x ->> 'a_rendre_millimes')::bigint) from tests.echange(true, null, null) x;
select tests.rendu_le('change', '2026-10-21 10:00+01');
select is(tests.lignes('2026-10-01') like '%sans_facture : 148300/14602 (1) ; echanges_en_cours : -30000/-4790 (1)', true, '30,000 rendus pour l''échange en cours : sa ligne, et toujours une seule vente sans facture');
select is(tests.reste('2026-10-01'), '0/0', 'et le compte tombe juste');
select is((select l #>> '{documents,0,commande}' from jsonb_array_elements(public.gestion_factures(tests.id('A'), '2026-10-01') #> '{rapprochement,lignes}') l where l ->> 'genre' = 'echanges_en_cours'), tests.n('change'), 'la commande est nommée');
reset role;
update public.commandes set statut = 'expediee' where echange_de = tests.id('change');
update public.commandes set statut = 'livree', statut_paiement = 'paye' where echange_de = tests.id('change');
select tests.connecte('proprio_a');
select is(tests.lignes('2026-10-01') like '%sans_facture : 148300/14602 (1) ; avoirs_a_faire : -30000/-4790 (1)', true, 'la nouvelle pièce remise : son avoir est à faire');

-- Un taux corrigé depuis la facture : dit à part, avec la commande.
reset role;
update public.commande_lignes set tva = 7 where id = tests.id('ok_disj');
select tests.connecte('proprio_a');
select is((select (l ->> 'ttc') || ' ' || ((l ->> 'tva')::bigint < 0) || ' ' || (l #>> '{documents,0,commande}') from jsonb_array_elements(public.gestion_factures(tests.id('A'), '2026-10-01') #> '{rapprochement,lignes}') l where l ->> 'genre' = 'autres'),
  '0 true ' || tests.n('ok'), 'la commande dont la TVA a changé');
select is(tests.reste('2026-10-01'), '0/0', 'toujours juste');

-- Une recherche, une autre page : pas de rapprochement. La page TVA sait s'il y a des factures.
select is(public.gestion_factures(tests.id('A'), null, 'Hajer') -> 'rapprochement', 'null'::jsonb, 'une recherche ne se rapproche pas');
select is((public.gestion_tva_periode(tests.id('A'), '2026-10-01', '2026-10-31') -> 'factures')::text || (public.gestion_tva_periode(tests.id('A'), '2026-09-01', '2026-09-30') -> 'factures')::text, 'truefalse', 'des factures en octobre, aucune en septembre');

-- Le tableur : le jour qui la fait entrer dans la TVA.
select is((select string_agg(distinct coalesce(x ->> 'tva_le', 'pas livrée'), ', ' order by coalesce(x ->> 'tva_le', 'pas livrée')) from jsonb_array_elements(public.gestion_export_factures(tests.id('A'), '2026-10-01', '2026-10-31')) x),
  '2026-09-28, 2026-10-08, 2026-10-10, 2026-10-20, 2026-11-03, pas livrée', 'la livraison de chacune');
select is((select x ->> 'tva_le' from jsonb_array_elements(public.gestion_export_factures(tests.id('A'), '2026-11-01', '2026-11-30')) x where x ->> 'genre' = 'avoir' and x ->> 'commande' = tests.n('rendue') limit 1), '2026-10-16', 'pour un avoir : le jour où l''argent a été rendu');

-- Une boutique qui ne compte pas de TVA n'a rien à rapprocher.
reset role;
update public.reglages set valeur = '""' where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
update public.commande_lignes set tva = null where boutique_id = tests.id('A');
update public.produits set tva = null where boutique_id = tests.id('A');
update public.factures set ht_millimes = total_millimes where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(public.gestion_factures(tests.id('A'), '2026-10-01') -> 'rapprochement', 'null'::jsonb, 'sans TVA : rien à rapprocher');

select * from finish();
rollback;
