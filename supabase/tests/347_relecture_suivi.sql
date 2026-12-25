-- =====================================================================
-- 347 · Relecture du suivi (…_relecture_suivi) : l'écart d'arrondi d'une
--       facture se répartit, un millime par ligne ; une demande du suivi se
--       traite la commande d'abord ; ce qu'une vente au comptoir écrit
--       Les montants attendus sont calculés à la main.
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'catalogue.tva_defaut', '"19"'), (tests.id('A'), 'commande.courriels_client', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.produits (id, boutique_id, slug, nom_fr, publie, tva) values (tests.nouvel_id('p19'), tests.id('A'), 'piece-347', 'Pièce', true, 19);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values (tests.nouvel_id('v19'), tests.id('A'), tests.id('p19'), 'P-19', '{}', 1000, 999);

-- Une commande retirée au magasin, sans frais : ses lignes, dans l'ordre.
create function pg_temp.commande(p_nom text, p_lignes bigint[]) returns void language plpgsql as $$
declare v_somme bigint := (select sum(l) from unnest(p_lignes) l); begin
  insert into public.commandes (id, boutique_id, client_id, contact_nom, contact_telephone, livraison_ligne1, livraison_ville, livraison_gouvernorat,
                                sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes)
  values (tests.nouvel_id(p_nom), tests.id('A'), tests.id('fiche_client_a'), 'Mongi', '+21620000001', '1 rue de Rome', 'Sfax', 'sfax', v_somme, 0, 0, v_somme);
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, sku, prix_unitaire_millimes, quantite, total_ligne_millimes, created_at)
  select tests.id('A'), tests.id(p_nom), tests.id('v19'), 'Article ' || i, 'A-' || i, l, 1, l, now() + make_interval(secs => i) from unnest(p_lignes) with ordinality u(l, i);
end $$;
create function pg_temp.ht(p_nom text) returns text language sql as $$
  select string_agg(l.ht::text, ' ' order by l.rang) from public.commandes c cross join lateral private.lignes_de_facture(c) l where c.id = tests.id(p_nom) $$;
create function pg_temp.somme(p_nom text) returns bigint language sql as $$
  select sum(l.ht)::bigint from public.commandes c cross join lateral private.lignes_de_facture(c) l where c.id = tests.id(p_nom) $$;

-- ---------------------------------------------------------------------
-- 1. La facture
-- ---------------------------------------------------------------------
-- Dix fois 2,000 : 2 / 1,19 = 1,680672, arrondi 1,681 ; 20 / 1,19 = 16,806723. Dix fois 1,681 font 16,810 : trois millimes de trop.
select pg_temp.commande('dix', array_fill(2000::bigint, array[10]));
select is(pg_temp.ht('dix'), '1680 1680 1680 1681 1681 1681 1681 1681 1681 1681', 'dix fois le même prix : jamais plus d''un millime d''écart entre deux lignes');
select is(pg_temp.somme('dix'), 16807::bigint, 'et le total du taux tombe juste');

-- Dans l'autre sens : 90 / 1,19 = 75,630252 ; 900 / 1,19 = 756,302521. Dix fois 75,630 font 756,300 : il en manque trois.
select pg_temp.commande('manque', array_fill(90000::bigint, array[10]));
select is(pg_temp.ht('manque'), '75631 75631 75631 75630 75630 75630 75630 75630 75630 75630', 'il en manque trois : un sur chacune des trois premières');

-- 445 / 1,19 = 373,949580 (arrondi au-dessus) ; 90 / 1,19 = 75,630252 ; 90,020 / 1,19 = 75,647059 ; 625,020 / 1,19 = 525,226891.
-- Seules, elles font 525,227 : rien à répartir, et la plus forte garde sa valeur de calculette.
select pg_temp.commande('juste', array[445000, 90000, 90020]);
select is(pg_temp.ht('juste'), '373950 75630 75647', 'rien à répartir : chaque ligne comme à la calculette');

-- 445 / 1,19 = 373,949580 ; 45 / 1,19 = 37,815126 ; 52 / 1,19 = 43,697479 ; 587 / 1,19 = 493,277311 (45 deux fois).
-- Seules : 373,950 + 37,815 + 37,815 + 43,697 = 493,277. Avec 52 deux fois : 639 / 1,19 = 536,974790, et 536,974 seules : il manque un millime,
-- pour 43,697479 (la plus forte des rognées), pas pour les 445,000, déjà arrondis au-dessus.
select pg_temp.commande('rogne', array[445000, 45000, 45000, 52000, 52000]);
select is(pg_temp.ht('rogne'), '373950 37815 37815 43698 43697', 'le millime va à une ligne rognée, pas à celle déjà arrondie au-dessus, même la plus forte');

-- Un cadeau à zéro ne prend rien.
select pg_temp.commande('cadeau', array_fill(2000::bigint, array[10]) || 0::bigint);
select is(split_part(pg_temp.ht('cadeau'), ' ', 11), '0', 'un cadeau reste à zéro');

-- Quarante lignes de prix quelconques : aucune à un millime ou plus de sa vraie valeur, et le total juste.
select pg_temp.commande('quarante', (select array_agg(1000 + (i * 7919) % 90001) from generate_series(1, 40) i));
select is((select count(*)::int from public.commandes c cross join lateral private.lignes_de_facture(c) l where c.id = tests.id('quarante') and abs(l.ht - l.ttc * 100.0 / 119) >= 1), 0,
  'quarante lignes : aucune à un millime de la calculette');
select is(pg_temp.somme('quarante'), (select sum(v.ht)::bigint from private.tva_ventes(tests.id('A'), array[tests.id('quarante')]) v), 'le même total que la TVA du mois');

-- ---------------------------------------------------------------------
-- 2. Deux collègues au même instant : la commande se verrouille avant ses demandes
--    (annuler et confirmer font ainsi ; à l'envers, l'un des deux recevait « deadlock detected »)
-- ---------------------------------------------------------------------
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('gestion_appliquer_demande', 'gestion_demande_vue')
            and position('private.commande_a_gerer' in p.prosrc) between 1 and position('for update' in p.prosrc)), 2, 'appliquer et classer : la commande, puis la demande');
insert into public.commande_demandes (id, boutique_id, commande_id, genre, voie) values (tests.nouvel_id('d'), tests.id('A'), tests.id('dix'), 'a_annuler', 'suivi');
select tests.connecte('proprio_a');
select is(public.gestion_appliquer_demande(tests.id('A'), tests.id('d'), now()) ->> 'ok', 'true', 'elle s''applique toujours');
reset role;
select is((select c.statut || '|' || d.issue from public.commandes c join public.commande_demandes d on d.commande_id = c.id where c.id = tests.id('dix')), 'annulee|acceptee', 'annulée, et la demande classée');

-- ---------------------------------------------------------------------
-- 3. Une vente au comptoir n'écrit pas ses étapes ; l'argent rendu, si : sorti de la caisse sans que le client soit là, il le saurait
-- ---------------------------------------------------------------------
select pg_temp.commande('comptoir', array[45000]);
update public.commandes set origine = 'manuelle', canal = 'magasin', mode_livraison = 'retrait', sur_place = true, contact_email = 'mongi@essai.tn' where id = tests.id('comptoir');
delete from public.courriels_commandes where commande_id = tests.id('comptoir');
update public.commandes set statut = 'livree' where id = tests.id('comptoir');
insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode) values (tests.id('A'), tests.id('comptoir'), 15000, 'especes');
select is((select string_agg(evenement, ' ') from public.courriels_commandes where commande_id = tests.id('comptoir')), 'rendu', 'au comptoir : l''argent rendu s''écrit, la vente non');

select * from finish();
rollback;
