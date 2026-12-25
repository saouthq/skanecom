-- =====================================================================
-- 346 · Chaque ligne d'une facture au bon millime hors taxe ; l'écart, s'il
--       en faut un, sur la ligne la plus forte du taux
--       (alpha, clients N068 ; …_facture_ligne_au_millime)
--       Les montants attendus sont calculés à la main.
-- =====================================================================
begin;
\ir outils.psql

select plan(8);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values
  (tests.nouvel_id('p19'), tests.id('A'), 'piece-346', 'Pièce', true, 19), (tests.nouvel_id('p7'), tests.id('A'), 'cable-346', 'Câble', true, 7);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('v19'), tests.id('A'), tests.id('p19'), 'P-19', '{}', 1000, 999), (tests.nouvel_id('v7'), tests.id('A'), tests.id('p7'), 'P-7', '{}', 1000, 999);

-- Une commande : ses articles, « variante:total » dans l'ordre, et la livraison.
create function pg_temp.commande(p_nom text, p_frais bigint, variadic p_lignes text[]) returns void language plpgsql as $$
declare v_somme bigint; begin
  select sum(split_part(l, ':', 2)::bigint) into v_somme from unnest(p_lignes) l;
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                                sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Mongi', '+21620000001', '1 rue de Rome', 'Sfax', 'sfax', v_somme, p_frais, 0, v_somme + p_frais);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes, created_at)
  select tests.id('A'), tests.id(p_nom), tests.id(split_part(l, ':', 1)), 'Article ' || i, 'A-' || i, split_part(l, ':', 2)::bigint, 1, split_part(l, ':', 2)::bigint, now() + make_interval(secs => i)
    from unnest(p_lignes) with ordinality u(l, i);
end $$;
create function pg_temp.ht(p_nom text) returns text language sql as $$
  select string_agg(l.ht::text, ' ' order by l.rang) from public.commandes c cross join lateral private.lignes_de_facture(c) l where c.id = tests.id(p_nom) $$;
create function pg_temp.par_taux(p_nom text) returns text language sql as $$
  select string_agg(x.taux || ' : ' || x.ht || '/' || x.ttc, ' ; ' order by x.taux desc) from (
    select l.taux, sum(l.ht) as ht, sum(l.ttc) as ttc from public.commandes c cross join lateral private.lignes_de_facture(c) l where c.id = tests.id(p_nom) group by 1) x $$;
create function pg_temp.tva_du_mois(p_nom text) returns text language sql as $$
  select string_agg(x.taux || ' : ' || x.ht || '/' || x.ttc, ' ; ' order by x.taux desc) from (
    select v.taux, sum(v.ht) as ht, sum(v.ttc) as ttc from private.tva_ventes(tests.id('A'), array[tests.id(p_nom)]) v group by 1) x $$;

-- FA-2027-0001, chez Khelil : 37,500 / 1,19 = 31,5126 ; 445 / 1,19 = 373,9496 ; 13 / 1,19 = 10,9244 ; 495,500 / 1,19 = 416,3866.
select pg_temp.commande('khelil', 13000, 'v19:37500', 'v19:445000');
select is(pg_temp.ht('khelil'), '31513 373950 10924', 'chaque ligne comme à la calculette');
select is(pg_temp.par_taux('khelil'), '19 : 416387/495500', 'et le total du taux tombe juste');

-- 90 / 1,19 = 75,6303 ; 7 / 1,19 = 5,8824 ; 97 / 1,19 = 81,5126 : un millime manque, il va sur l'article, pas sur la livraison.
select pg_temp.commande('ecart', 7000, 'v19:90000');
select is(pg_temp.ht('ecart'), '75631 5882', 'il manque un millime : sur la ligne la plus forte');

-- La plus forte n'est pas toujours la première : 7 ; 90 ; 7 ; 104 / 1,19 = 87,3950, et 5,882 + 75,630 + 5,882 = 87,394.
select pg_temp.commande('milieu', 7000, 'v19:7000', 'v19:90000');
select is(pg_temp.ht('milieu'), '5882 75631 5882', 'la plus forte, où qu''elle soit');

-- Deux taux : chacun son total, chacun sa ligne la plus forte. 10 / 1,07 = 9,3458 ; 30 / 1,07 = 28,0374 ; 40 / 1,07 = 37,3832.
select pg_temp.commande('deux', 13000, 'v7:10000', 'v19:445000', 'v7:30000');
select is(pg_temp.ht('deux'), '9346 373950 28037 10924', 'deux taux : chaque ligne à son taux');

select is((select count(*)::int from unnest(array['khelil', 'ecart', 'milieu', 'deux']) n where pg_temp.par_taux(n) is distinct from pg_temp.tva_du_mois(n)), 0, 'toujours les mêmes totaux que la TVA du mois');

-- Sans TVA : le prix, rien d'inventé.
delete from public.reglages where boutique_id = tests.id('A') and cle = 'catalogue.tva_defaut';
update public.produits set tva = null where id = tests.id('p19');
select pg_temp.commande('sans', 13000, 'v19:37500', 'v19:445000');
select is(pg_temp.ht('sans'), '37500 445000 13000', 'sans TVA, le hors taxe est le prix');
select ok(not has_function_privilege('authenticated', 'private.lignes_de_facture(public.commandes)', 'execute'), 'une fonction interne, qui le reste');

select * from finish();
rollback;
