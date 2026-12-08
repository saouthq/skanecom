-- =====================================================================
-- 237 · Les conseils de démonstration (supabase/seed-conseils.sql) ne
--       disent que ce que le catalogue dit : chaque chiffre cité est relu
--       ici dans la base (poids des déclinaisons, descriptions des fiches).
--       Sans le jeu de démonstration (une base de tests nue), ils sont
--       passés.
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

create function tests.demo(p_slug text) returns boolean
language sql stable as $$
  select exists (select 1 from public.conseils c join plateforme.boutiques b on b.id = c.boutique_id where b.slug = p_slug)
$$;
-- Le poids (en grammes) des déclinaisons cabine d'une valise d'Escale Bagages, pour une taille.
create function tests.poids(p_produit text, p_taille text) returns int[]
language sql stable as $$
  select array_agg(distinct v.poids_grammes order by v.poids_grammes)
    from public.variantes v join public.produits p on p.id = v.produit_id
    join plateforme.boutiques b on b.id = p.boutique_id and b.slug = 'escale-bagages'
   where p.slug = p_produit and v.actif and v.options ->> 'format' = 'Cabine' and v.options ->> 'taille' = p_taille
$$;
-- La description d'une fiche de DEWALT Tunisie, sur une ligne (les espaces insécables, « 45 Nm », comptent pour des espaces).
create function tests.fiche(p_produit text) returns text
language sql stable as $$
  select coalesce(p.marque, '') || ' · ' || regexp_replace(translate(coalesce(p.description_fr, ''), E'\u00a0\u202f', '  '), '\s+', ' ', 'g')
    from public.produits p join plateforme.boutiques b on b.id = p.boutique_id and b.slug = 'dewalt-tunisie'
   where p.slug = p_produit
$$;
create function tests.texte(p_slug text) returns text
language sql stable as $$ select c.chapo_fr || ' ' || c.corps_fr from public.conseils c where c.slug = p_slug $$;

-- ---------------------------------------------------------------------
-- Escale Bagages : « Comment choisir sa valise cabine »
-- ---------------------------------------------------------------------
create temp table cabines as
  select p.slug, k.slug as rayon, v.options ->> 'taille' as taille, v.poids_grammes as poids
    from public.variantes v join public.produits p on p.id = v.produit_id
    join public.categories k on k.id = p.categorie_id
    join plateforme.boutiques b on b.id = p.boutique_id and b.slug = 'escale-bagages'
   where v.actif and p.publie and v.options ->> 'format' = 'Cabine' and k.slug like 'valises-%';

select case when tests.demo('escale-bagages') then
  ok((select count(*) > 0 and bool_and(taille like '55 cm%') from cabines), '« 55 cm de haut pour toutes nos valises cabine » : chaque déclinaison cabine fait 55 cm')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is((select min(poids) || '-' || max(poids) from cabines), '2800-4900', '« de 2,8 à 4,9 kg à vide » : le plus léger et le plus lourd des valises cabine')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is((select string_agg(distinct slug, ',' order by slug) from cabines where poids = 2800),
     'valise-rigide-lutece-se,valise-rigide-turenne-2-0,valise-souple-montmartre-3', '« les plus légères : Turenne 2.0, Lutèce SE, Montmartre 3 »')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is((select string_agg(distinct slug, ',') from cabines where poids = 4900), 'valise-en-aluminium-alu-r', '« la plus lourde : la valise en aluminium Alu''R »')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is(tests.poids('valise-rigide-turenne-2-0', '55 cm, slim') || tests.poids('valise-rigide-turenne-2-0', '55 cm') || tests.poids('valise-rigide-turenne-2-0', '55 cm, extensible'),
     array[2800, 3100, 3960], '« Turenne 2.0 : 2,8 kg en slim, 3,1 kg en standard, 3,96 kg en extensible »')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is(tests.poids('valise-rigide-shadow-5-0', '55 cm, slim et extensible') || tests.poids('valise-rigide-shadow-5-0', '55 cm, extensible'),
     array[3700, 4280, 4480], '« Shadow 5.0 : 3,7 kg en slim et extensible, de 4,28 à 4,48 kg en extensible selon la couleur »')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is(tests.poids('valise-souple-montmartre-3', '55 cm, slim et extensible') || tests.poids('valise-rigide-lutece-se', '55 cm, extensible'),
     array[2800, 2800], '« Montmartre 3 en slim et extensible, Lutèce SE : 2,8 kg »')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  ok((select k.description_fr ilike 'Coque%' from public.categories k join plateforme.boutiques b on b.id = k.boutique_id and b.slug = 'escale-bagages' where k.slug = 'valises-rigides')
     and (select k.description_fr ilike 'Toile%poches extérieures%' from public.categories k join plateforme.boutiques b on b.id = k.boutique_id and b.slug = 'escale-bagages' where k.slug = 'valises-souples')
     and (select k.slug from public.produits p join public.categories k on k.id = p.categorie_id join plateforme.boutiques b on b.id = p.boutique_id and b.slug = 'escale-bagages' where p.slug = 'valise-souple-montmartre-3') = 'valises-souples',
     '« rigides à coque, souples en toile avec poches extérieures ; la Montmartre 3 est souple » : les rayons du catalogue le disent')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  ok(exists (select 1 from public.pages_boutique g join plateforme.boutiques b on b.id = g.boutique_id and b.slug = 'escale-bagages' where g.slug = 'bagage-cabine' and g.publie),
     'les limites des compagnies ne sont pas écrites dans le conseil : il renvoie à la page « Bagage cabine », qui existe')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  ok(tests.texte('choisir-sa-valise-cabine') ~ '2,8 kg' and tests.texte('choisir-sa-valise-cabine') ~ '4,9 kg' and tests.texte('choisir-sa-valise-cabine') ~ '3,96 kg'
     and tests.texte('choisir-sa-valise-cabine') !~ '(TND|dinars|avis)', 'le texte cite ces chiffres, et ni prix ni avis')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;
select case when tests.demo('escale-bagages') then
  is((select jsonb_array_length(public.conseil_publique(c.boutique_id, c.slug) -> 'produits') from public.conseils c where c.slug = 'choisir-sa-valise-cabine'), 5,
     'ses cinq produits liés sont en vitrine')
  else skip('sans le jeu de démonstration d''Escale Bagages') end;

-- ---------------------------------------------------------------------
-- DEWALT Tunisie : « Perceuse-visseuse 18 V : comment la choisir »
-- ---------------------------------------------------------------------
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-scd20s2-18-v') ~ '^STANLEY .*45 Nm', '« STANLEY SCD20 : 45 Nm »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-sbd20-18-v-sans-charbon') ~ '^STANLEY .*55 Nm', '« STANLEY SBD20 : 55 Nm »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd796-18-v-sans-charbon') ~ '^DEWALT .*Couple \(Hard\) : 70 Nm.*Couple \(Soft\) : 27 Nm',
     '« DEWALT DCD796 : 70 Nm en serrage dur, 27 Nm en serrage mou »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon') ~ '^DEWALT .*Couple \(Dur/Mou\) : 90 / 27 Nm',
     '« DEWALT DCD805 : 90 Nm en serrage dur, 27 Nm en serrage mou »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd796-18-v-sans-charbon') ~ '/34000 cps/min.*\[Bois\] : 40 mm.*\[Métal\] : 13 mm.*\[Maçonnerie\] : 13 mm',
     '« DCD796 : 34 000 coups par minute, 13 mm dans la maçonnerie, 13 mm dans le métal, 40 mm dans le bois »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon') ~ '/34000 min-1', '« la DCD805 frappe jusqu''à 34 000 coups par minute »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon') ~ '2 Batteries 18 V, 5 Ah', '« la DCD796P2 est livrée avec deux batteries 18 V de 5 Ah »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon') ~ '1,7 Ah.*Poids : 1,6 kg', '« DCD805 : batterie de 1,7 Ah, 1,6 kg »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-sbd20-18-v-sans-charbon') ~ '2,0 Ah.*Poids : 1,54 kg', '« SBD20 : batterie de 2,0 Ah, 1,54 kg »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('perceuse-visseuse-scd20s2-18-v') ~ '1,5 Ah.*Poids : 1,66 kg', '« SCD20 : batterie de 1,5 Ah, 1,66 kg »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('visseuse-a-choc-dcf887-18-v-sans-charbon') ~ '^DEWALT .*3 vitesses.*Emmanchement : 1/4″.*Couple Max : 205 Nm',
     '« DEWALT DCF887 : 205 Nm, trois vitesses, emmanchement 1/4″ »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok(tests.fiche('visseuse-placo-dcf620d2k-18-v') ~ '4400 ?tr/min.*Couple Max : 5-30 Nm', '« DCF620 : de 5 à 30 Nm, jusqu''à 4 400 tours par minute »')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;
select case when tests.demo('dewalt-tunisie') then
  ok((select jsonb_array_length(public.conseil_publique(c.boutique_id, c.slug) -> 'produits') = 7
            and tests.texte(c.slug) !~ '(TND|dinars|avis)' from public.conseils c where c.slug = 'choisir-sa-perceuse-visseuse-18-v'),
     'ses sept produits liés sont en vitrine ; ni prix ni avis dans le texte')
  else skip('sans le jeu de démonstration de DEWALT Tunisie') end;

select * from finish();
rollback;
