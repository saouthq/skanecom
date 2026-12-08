-- =====================================================================
-- 230 · IndexNow : ce qui change une page de la vitrine est noté
--       (…_indexnow : les fiches, leurs déclinaisons, photos et avis, les
--       rayons, les pages ; jamais pour une boutique de démonstration)
-- =====================================================================
begin;
\ir outils.psql

select plan(34);

-- Ce qui attend d'être annoncé pour une boutique, trié.
create function pg_temp.notees(p_boutique text) returns text language sql as $$
  select coalesce(string_agg(distinct f.chemin, ' ' order by f.chemin), '')
    from plateforme.indexnow_pages f where f.boutique_id = tests.id(p_boutique)
$$;
-- Le stock ne change que par un mouvement (…_catalogue) : ici, la base l'écrit comme une commande.
create function pg_temp.stock(p_variante text, p_stock integer) returns void language plpgsql as $$
begin
  perform set_config('skanecom.ecriture_stock', 'on', true);
  update public.variantes set stock = p_stock where id = tests.id(p_variante);
  perform set_config('skanecom.ecriture_stock', '', true);
end;
$$;

-- ---------------------------------------------------------------------
-- Le jeu d'essai, créé à l'instant, a tout noté ; puis on repart d'une file vide
-- ---------------------------------------------------------------------
select is(pg_temp.notees('A'), '/categorie/valises /produit/valise-cabine',
  'créés publiés (jeu d''essai) : la fiche de A et son rayon sont notés ; ni le brouillon, ni le rayon inactif');
delete from plateforme.indexnow_pages;

-- ---------------------------------------------------------------------
-- 1. Une fiche modifiée : prix, stock, texte, photos
-- ---------------------------------------------------------------------
update public.variantes set prix_millimes = 179000 where id = tests.id('variante_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'un prix changé : la fiche est notée');
delete from plateforme.indexnow_pages;

select pg_temp.stock('variante_a', 4);
select is(pg_temp.notees('A'), '', 'une vente qui laisse la pièce en stock (5 → 4) : rien (l''offre reste « en stock »)');
select pg_temp.stock('variante_a', 0);
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'épuisée (4 → 0) : notée');
delete from plateforme.indexnow_pages;
select pg_temp.stock('variante_a', 3);
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'de retour en stock (0 → 3) : notée');
delete from plateforme.indexnow_pages;
update public.variantes set quantite_min = 4 where id = tests.id('variante_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'un minimum de commande qui dépasse le stock : notée (l''offre devient épuisée)');
delete from plateforme.indexnow_pages;

update public.produits set description_fr = 'Coque ABS, roues 360°.' where id = tests.id('produit_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'un texte changé : notée');
delete from plateforme.indexnow_pages;
update public.produits set position = 7, mis_en_avant = true where id = tests.id('produit_a');
select is(pg_temp.notees('A'), '', 'son rang au catalogue, sa mise en avant : rien (la fiche ne change pas)');

insert into public.produit_images (boutique_id, produit_id, chemin) values (tests.id('A'), tests.id('produit_a'), 'essai-a/valise-dos.webp');
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'une photo ajoutée : notée');
delete from plateforme.indexnow_pages;
update public.produit_images set alt_fr = 'Valise vue de dos' where chemin = 'essai-a/valise-dos.webp';
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'son texte de remplacement changé : notée');
delete from plateforme.indexnow_pages;
delete from public.produit_images where chemin = 'essai-a/valise-dos.webp';
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'une photo retirée : notée');
delete from plateforme.indexnow_pages;

insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock)
values (tests.nouvel_id('variante_a_bleue'), tests.id('A'), tests.id('produit_a'), 'VAL-55-BLEU', '{"couleur": "Bleu"}', 189000, 2);
select is(pg_temp.notees('A'), '/produit/valise-cabine', 'une déclinaison ajoutée : notée');
delete from plateforme.indexnow_pages;

-- ---------------------------------------------------------------------
-- 2. Un brouillon ne s'annonce pas ; publié, retiré, renommé, déplacé, supprimé
-- ---------------------------------------------------------------------
update public.produits set nom_fr = 'Brouillon revu' where id = tests.id('produit_a_brouillon');
update public.variantes set prix_millimes = 2000 where id = tests.id('variante_a_brouillon');
select is(pg_temp.notees('A'), '', 'un brouillon (jamais publié) modifié, ses déclinaisons aussi : rien (son adresse ne sert pas)');

update public.produits set publie = true where id = tests.id('produit_a_brouillon');
select is(pg_temp.notees('A'), '/categorie/valises /produit/brouillon', 'publiée : la fiche, et le rayon où elle entre');
delete from plateforme.indexnow_pages;

update public.produits set publie = false where id = tests.id('produit_a_brouillon');
select is(pg_temp.notees('A'), '/categorie/valises /produit/brouillon', 'retirée de la vitrine : son adresse (qui mène au rayon), et le rayon d''où elle sort');
delete from plateforme.indexnow_pages;

update public.produits set slug = 'valise-cabine-55' where id = tests.id('produit_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine /produit/valise-cabine-55', 'renommée : la nouvelle adresse et l''ancienne');
delete from plateforme.indexnow_pages;

insert into public.categories (id, boutique_id, parent_id, slug, nom_fr) values (tests.nouvel_id('cat_cabine'), tests.id('A'), tests.id('cat_a'), 'cabine', 'Cabine');
delete from plateforme.indexnow_pages;
update public.produits set categorie_id = tests.id('cat_cabine') where id = tests.id('produit_a');
select is(pg_temp.notees('A'), '/categorie/cabine /categorie/valises /produit/valise-cabine-55',
  'changée de rayon : la fiche, le rayon qu''elle quitte, celui où elle entre et ses parents');
delete from plateforme.indexnow_pages;

insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie)
values (tests.nouvel_id('produit_ephemere'), tests.id('A'), tests.id('cat_cabine'), 'sac-ephemere', 'Sac éphémère', true);
insert into public.variantes (boutique_id, produit_id, sku, prix_millimes, stock) values (tests.id('A'), tests.id('produit_ephemere'), 'SAC-1', 50000, 1);
delete from plateforme.indexnow_pages;
delete from public.produits where id = tests.id('produit_ephemere');
select is(pg_temp.notees('A'), '/categorie/cabine /categorie/valises /produit/sac-ephemere',
  'supprimée : son adresse (désormais introuvable) et ses rayons ; ses déclinaisons emportées n''ajoutent rien');
delete from plateforme.indexnow_pages;

-- ---------------------------------------------------------------------
-- 3. Les avis publiés (la note se lit dans les résultats)
-- ---------------------------------------------------------------------
insert into public.avis (id, boutique_id, produit_id, commande_id, ligne_id, client_id, note, auteur, statut)
select tests.nouvel_id('avis_a'), tests.id('A'), tests.id('produit_a'), c.id, l.id, c.client_id, 4, 'Client A', 'en_attente'
  from public.commandes c join public.commande_lignes l on l.commande_id = c.id where c.id = tests.id('commande_a');
select is(pg_temp.notees('A'), '', 'un avis en attente : rien (il n''est pas sur la fiche)');
update public.avis set statut = 'publie' where id = tests.id('avis_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine-55', 'publié : la fiche est notée');
delete from plateforme.indexnow_pages;
update public.avis set reponse = 'Merci.', repondu_le = now() where id = tests.id('avis_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine-55', 'la réponse de la boutique à un avis publié : notée');
delete from plateforme.indexnow_pages;
delete from public.avis where id = tests.id('avis_a');
select is(pg_temp.notees('A'), '/produit/valise-cabine-55', 'un avis publié retiré : notée');
delete from plateforme.indexnow_pages;

-- ---------------------------------------------------------------------
-- 4. Les rayons et les pages de la boutique
-- ---------------------------------------------------------------------
update public.categories set slug = 'bagages-cabine', nom_fr = 'Bagages cabine' where id = tests.id('cat_cabine');
select is(pg_temp.notees('A'), '/categorie/bagages-cabine /categorie/cabine', 'un rayon renommé : sa nouvelle adresse et l''ancienne');
delete from plateforme.indexnow_pages;
update public.categories set position = 4 where id = tests.id('cat_cabine');
select is(pg_temp.notees('A'), '', 'son rang dans le menu : rien');
update public.categories set nom_fr = 'Archives anciennes' where id = tests.id('cat_a_inactive');
select is(pg_temp.notees('A'), '', 'un rayon inactif modifié : rien');
update public.categories set actif = false where id = tests.id('cat_cabine');
select is(pg_temp.notees('A'), '/categorie/bagages-cabine', 'un rayon désactivé : son adresse est notée');
delete from plateforme.indexnow_pages;

insert into public.pages_boutique (boutique_id, slug, titre_fr, corps_fr, publie) values
  (tests.id('A'), 'a-propos', 'À propos', 'Notre histoire.', true),
  (tests.id('A'), 'brouillon-page', 'Brouillon', 'À écrire.', false);
select is(pg_temp.notees('A'), '/a-propos', 'une page publiée : notée ; une page en brouillon : rien');
delete from plateforme.indexnow_pages;
update public.pages_boutique set corps_fr = 'Notre histoire, depuis 1998.' where boutique_id = tests.id('A') and slug = 'a-propos';
update public.pages_boutique set publie = false where boutique_id = tests.id('A') and slug = 'a-propos';
select is(pg_temp.notees('A'), '/a-propos', 'modifiée puis dépubliée : notée, une seule fois');

-- ---------------------------------------------------------------------
-- 5. Déjà en file : pas récrite (noter n'attend aucun verrou), elle garde l'instant où elle attend depuis
-- ---------------------------------------------------------------------
update plateforme.indexnow_pages set note_le = now() - interval '2 hours' where boutique_id = tests.id('A');
update public.pages_boutique set publie = true where boutique_id = tests.id('A') and slug = 'a-propos';
select is((select count(*)::int from plateforme.indexnow_pages where boutique_id = tests.id('A') and chemin = '/a-propos'), 1,
  'la même adresse changée encore, déjà en file : une seule ligne');
select is((select note_le from plateforme.indexnow_pages where boutique_id = tests.id('A') and chemin = '/a-propos'), now() - interval '2 hours',
  'elle garde l''instant où elle attend depuis (la plus ancienne part d''abord)');

-- ---------------------------------------------------------------------
-- 6. Une démonstration ne note rien ; une boutique supprimée n'empêche rien
-- ---------------------------------------------------------------------
update plateforme.boutiques set demonstration = true where id = tests.id('B');
update public.produits set nom_fr = 'Valise de démonstration' where id = tests.id('produit_b');
select is(pg_temp.notees('B'), '', 'une boutique de démonstration ne note rien : elle ne se référence jamais');

insert into plateforme.boutiques (id, slug, nom, statut) values (tests.nouvel_id('D'), 'essai-d', 'Essai D', 'active');
insert into public.categories (id, boutique_id, slug, nom_fr) values (tests.nouvel_id('cat_d'), tests.id('D'), 'rayon-d', 'Rayon D');
insert into public.produits (id, boutique_id, categorie_id, slug, nom_fr, publie) values (tests.nouvel_id('produit_d'), tests.id('D'), tests.id('cat_d'), 'piece-d', 'Pièce D', true);
select lives_ok($$ delete from plateforme.boutiques where id = tests.id('D') $$,
  'une boutique supprimée avec ses fiches publiées : rien n''empêche la suppression');
select is(pg_temp.notees('D'), '', 'et rien ne reste noté pour elle');

-- ---------------------------------------------------------------------
-- 7. Personne d'autre que la base n'y touche
-- ---------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'private.indexnow_noter(uuid, text[])', 'execute')
          and not has_function_privilege('anon', 'private.indexnow_noter(uuid, text[])', 'execute')
          and not has_function_privilege('authenticated', 'private.indexnow_changement()', 'execute'),
  'ni un visiteur ni un membre ne note une adresse à la main');

select * from finish();
rollback;
