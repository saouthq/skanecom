-- =====================================================================
-- 323 · Vendre ce qui n'est pas en vitrine (…_vendre_hors_vitrine) :
--       l'équipe, oui ; le visiteur, non ; et une commande passée garde
--       ses articles, même retirés de la vitrine depuis.
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values
  (tests.nouvel_id('tapis'), tests.id('A'), tests.id('cat_a'), 'tapis-323', 'Tapis kilim', false);
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock, actif) values
  (tests.nouvel_id('v_tapis'), tests.id('A'), tests.id('tapis'), 'TAP-323', '{}', 240000, 2, true),
  (tests.nouvel_id('v_defaut'), tests.id('A'), tests.id('tapis'), 'TAP-323-D', '{"etat": "defaut"}', 120000, 1, false);
create function pg_temp.ligne(p_v text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('variante_id', tests.id(p_v), 'quantite', 1)) $$;

select tests.connecte('confirm_a');
select is((select p -> 'en_vitrine' from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'produits') p where p ->> 'id' = tests.id('tapis')::text),
  'false'::jsonb, 'la saisie trouve le tapis retiré de la vitrine, et le dit');
select is((select jsonb_array_length(p -> 'variantes') from jsonb_array_elements(public.gestion_saisie(tests.id('A')) -> 'produits') p where p ->> 'id' = tests.id('tapis')::text),
  1, '… sans sa version hors vente');
select is(public.gestion_chiffrer_saisie(tests.id('A'), null, pg_temp.ligne('v_tapis'), '{"mode": "comptoir"}') @> '{"complet": true, "total_millimes": 240000}', true, 'chiffré au comptoir');
select is(public.gestion_chiffrer_saisie(tests.id('A'), null, pg_temp.ligne('v_defaut'), '{"mode": "comptoir"}') -> 'complet', 'false'::jsonb, 'une version hors vente ne se vend pas');
select is(public.gestion_saisir_commande(tests.id('A'), 'cle-323-comptoir-0001', 'magasin', '{"nom": "Zohra", "telephone": "97 111 222"}', pg_temp.ligne('v_tapis'),
  '{"mode": "comptoir"}', '{}', false, null, 240000) ->> 'statut', 'livree', 'vendu et remis au magasin');
select is(coalesce(current_setting('skanecom.vente_equipe', true), ''), '', 'le droit se referme après le chiffrage');
reset role;
select is((select stock from public.variantes where id = tests.id('v_tapis')), 1, 'le stock est sorti');
select is(private.chiffre_commande(tests.id('A'), pg_temp.ligne('v_tapis'), 'tunis', false) -> 'complet', 'false'::jsonb, 'le visiteur, lui, ne le commande pas');

-- La valise de la commande A, retirée de la vitrine : la livraison offerte dès 150 le reste.
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'livraison.seuil_gratuite_millimes', '150000')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
update public.produits set publie = false where id = tests.id('produit_a');
update public.commandes set sous_total_millimes = 189000, frais_livraison_millimes = 6000, total_millimes = 195000 where id = tests.id('commande_a');
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.lignes() returns jsonb language sql security definer as $$
  select jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite)) from public.commande_lignes l where l.commande_id = tests.id('commande_a') $$;
select tests.connecte('confirm_a');
select is(public.gestion_modifier_livraison(tests.id('A'), pg_temp.num(), '{"ligne1": "4 rue d''Alger", "ville": "Sfax", "gouvernorat": "sfax"}', true) @> '{"ok": true, "frais_livraison_millimes": 0}',
  true, 'changer de gouvernorat compte ses articles : la livraison est offerte');
select is(public.gestion_modifier_commande(tests.id('A'), pg_temp.num(), pg_temp.lignes(), true) ->> 'ok', 'true', 'et ses quantités se modifient encore');

select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_saisie(tests.id('A')) $$, '42501', null, 'une autre boutique ne lit rien');
select tests.anonyme();
select throws_ok($$ select public.gestion_saisie(tests.id('A')) $$, '42501', null, 'ni un visiteur');

select * from finish();
rollback;
