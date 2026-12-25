-- =====================================================================
-- 361 · Un retour quitte la marge au taux de sa pièce, et avec son prix d'achat
--       (alpha, Mourad N087 ; …_marge_au_taux_de_la_piece)
-- =====================================================================
begin;
\ir outils.psql

select plan(15);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'achats.suivi', 'true'), (tests.id('A'), 'catalogue.tva_defaut', '"19"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p_disj'), tests.id('A'), 'disjoncteur', 'Disjoncteur', true, null), (tests.nouvel_id('p_cable'), tests.id('A'), 'cable', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('disj'), tests.id('A'), tests.id('p_disj'), 'DISJ', '{}', 259000, 100), (tests.nouvel_id('cable'), tests.id('A'), tests.id('p_cable'), 'CABLE', '{}', 139000, 100),
  -- Celui-là, la boutique ne sait pas ce qu'il lui a coûté.
  (tests.nouvel_id('vrac'), tests.id('A'), tests.id('p_disj'), 'VRAC', '{"couleur": "Vrac"}', 100000, 100);
insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes) values (tests.id('A'), tests.id('disj'), 100000), (tests.id('A'), tests.id('cable'), 60000);

-- p_quoi : [["disj", 2], ["cable", 2]] ; livrée le 5 de ce mois-là.
create function tests.vend(p_nom text, p_le timestamptz, p_quoi jsonb, p_remise bigint default 0) returns void language plpgsql security definer set search_path = '' as $$
declare v_total bigint;
begin
  select sum(v.prix_millimes * (q ->> 1)::integer) into v_total from jsonb_array_elements(p_quoi) q join public.variantes v on v.id = tests.id(q ->> 0);
  insert into public.commandes (id, boutique_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat, statut,
                                sous_total_millimes, remise_millimes, frais_livraison_millimes, total_millimes, created_at, livree_at)
  values (tests.nouvel_id(p_nom), tests.id('A'), 'Mongi', '+21620777666', '1 rue de Rome', 'Tunis', 'tunis', 'livree', v_total, p_remise, 7000, v_total - p_remise + 7000, p_le - interval '2 days', p_le);
  insert into public.commande_lignes (id, boutique_id, commande_id, variante_id, produit_nom, prix_unitaire_millimes, quantite, total_ligne_millimes)
  select tests.nouvel_id(p_nom || '_' || (q ->> 0)), tests.id('A'), tests.id(p_nom), v.id, q ->> 0, v.prix_millimes, (q ->> 1)::integer, v.prix_millimes * (q ->> 1)::integer
    from jsonb_array_elements(p_quoi) q join public.variantes v on v.id = tests.id(q ->> 0);
end; $$;
create function tests.n(p_nom text) returns text language sql stable security definer set search_path = '' as $$ select numero from public.commandes where id = tests.id(p_nom) $$;
create function tests.rend(p_nom text, p_quoi jsonb, p_montant bigint, p_le timestamptz) returns void language plpgsql as $$
begin
  perform public.gestion_retour_client(tests.id('A'), tests.n(p_nom), (select jsonb_agg(jsonb_build_object('ligne_id', tests.id(p_nom || '_' || (q ->> 0)), 'quantite', q -> 1, 'remettre', true)) from jsonb_array_elements(p_quoi) q), 'defaut', null, p_montant, 'especes');
  perform tests.date_au(p_nom, p_le);
end; $$;
create function tests.date_au(p_nom text, p_le timestamptz) returns void language sql volatile security definer set search_path = '' as $$
  update public.commande_retours set created_at = p_le where commande_id = tests.id(p_nom) and created_at = now();
  update public.commande_remboursements set created_at = p_le where commande_id = tests.id(p_nom) and created_at = now() $$;
-- « ventes / dont prix d'achat connu / hors taxe » d'un mois.
create function tests.mois(p_mois date) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select ventes || ' / ' || couvertes || ' / ' || base from private.marges_mois(tests.id('A'), p_mois) where mois = p_mois), 'rien') $$;
-- Le hors taxe de la TVA du mois, sans la livraison.
create function tests.tva(p_mois date) returns bigint language sql stable security definer set search_path = '' as $$
  select (sum(ht) - round(sum(livraison_ttc) / 1.19))::bigint from private.tva_journal(tests.id('A'), p_mois, (p_mois + interval '1 month')::date - 1, null) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Deux disjoncteurs (518,000 à 19 %) et deux câbles (278,000 à 7 %) : 435,294 + 259,813.
select tests.vend('mongi', '2026-08-05 12:00+01', '[["disj", 2], ["cable", 2]]');
select is(tests.mois('2026-08-01'), '796000 / 796000 / 695107', 'la vente, chaque ligne à son taux');
select is(tests.mois('2026-08-01'), '796000 / 796000 / ' || tests.tva('2026-08-01'), 'le même hors taxe que la TVA du mois');
select tests.connecte('proprio_a');
select tests.rend('mongi', '[["disj", 1], ["cable", 1]]', 398000, '2026-09-04 12:00+01');
select is(tests.mois('2026-09-01'), '-398000 / -398000 / -347554', 'une pièce de chaque : 217,647 + 129,907');
select is(tests.mois('2026-08-01'), '796000 / 796000 / 695107', 'le mois de la vente ne bouge pas');
select tests.rend('mongi', '[["cable", 1]]', 139000, '2026-10-04 12:00+01');
select is(tests.mois('2026-10-01'), '-139000 / -139000 / -129906', 'un câble seul sort à 7 %');
select is(tests.mois('2026-10-01'), '-139000 / -139000 / ' || tests.tva('2026-10-01'), 'comme dans la TVA');
select tests.rend('mongi', '[["disj", 1]]', 266000, '2026-11-04 12:00+01');
select is(tests.mois('2026-11-01'), '-259000 / -259000 / -217647', 'la dernière pièce, et la livraison avec : la livraison n''est pas une vente en moins, il ne reste rien');
reset role;
select is((select sum(base)::text || ' ' || sum(ventes) from private.marges_mois(tests.id('A'), '2026-08-01')), '0 0', 'tout est rendu : zéro, au millime');

-- Un article sans prix d'achat, rendu : la marge des autres ne bouge pas.
select tests.vend('melee', '2026-05-05 12:00+01', '[["disj", 1], ["vrac", 1]]');
select tests.connecte('proprio_a');
select is(tests.mois('2026-05-01'), '359000 / 259000 / 217647', 'sur 359,000 vendus, 259,000 ont un prix d''achat');
select tests.rend('melee', '[["vrac", 1]]', 100000, '2026-06-04 12:00+01');
select is(tests.mois('2026-06-01'), '-100000 / 0 / 0', 'le vrac rapporté n''emporte rien de la marge du disjoncteur');
select tests.rend('melee', '[["disj", 1]]', 259000, '2026-07-04 12:00+01');
select is(tests.mois('2026-07-01'), '-259000 / -259000 / -217647', 'le disjoncteur emporte la sienne');

-- Une remise, puis un geste sans pièce : ils se partagent sur la commande.
reset role;
select tests.vend('geste', '2026-02-05 12:00+01', '[["disj", 1], ["cable", 1]]', 39800);
select is(tests.mois('2026-02-01'), '358200 / 358200 / ' || round((217647 + 129907) * 0.9), '10 % de remise : 10 % de moins de chaque côté');
insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, created_at) values (tests.id('A'), tests.id('geste'), 35820, 'especes', '2026-03-04 12:00+01');
select is(tests.mois('2026-03-01'), '-35820 / -35820 / ' || - round((217647 + 129907) * 0.09), 'un geste de 35,820 sort des deux taux');
select is(abs(split_part(tests.mois('2026-03-01'), ' / ', 3)::bigint - tests.tva('2026-03-01')) <= 1, true, 'comme dans la TVA');

-- Un article sans taux de TVA : son montant, tel quel.
update public.reglages set valeur = '""' where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
update public.commande_lignes set tva = null where boutique_id = tests.id('A') and commande_id = tests.id('melee');
select is(tests.mois('2026-07-01'), '-259000 / -259000 / -259000', 'sans taux : le montant rendu, sans rien en retirer');

select * from finish();
rollback;
