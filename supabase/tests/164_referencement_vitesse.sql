-- =====================================================================
-- 164 · La marque de la boutique ; la vitesse réelle des pages
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

-- La marque de la boutique : ses produits sans marque ne sont plus « sans marque ».
update public.produits set marque = null where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select cmp_ok((public.gestion_referencement(tests.id('A')) #>> '{manques,marque}')::integer, '>', 0, 'sans le réglage : des fiches sans marque');
reset role;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'seo.marque_boutique', '"Essai A"');
select tests.connecte('proprio_a');
select is((public.gestion_referencement(tests.id('A')) #>> '{manques,marque}')::integer, 0, 'avec la marque de la boutique : plus aucune');
reset role;

-- La vitesse : rien sans le réglage des statistiques.
select tests.anonyme();
select lives_ok(format($$ select public.compter_vitesse(%L, 'fiche', 'telephone', 1800, 120, 0.04) $$, tests.id('A')), 'une mesure envoyée sans le réglage ne casse rien');
reset role;
select is((select count(*) from public.vitesse_pages where boutique_id = tests.id('A')), 0::bigint, '… et n''est pas comptée');

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'vitrine.statistiques', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
select tests.anonyme();
-- Quatre pages vues sur téléphone : trois rapides, une lente.
select public.compter_vitesse(tests.id('A'), 'fiche', 'telephone', 1800, 120, 0.04);
select public.compter_vitesse(tests.id('A'), 'fiche', 'telephone', 1900, 90, 0.02);
select public.compter_vitesse(tests.id('A'), 'accueil', 'telephone', 2100, 0, 0.0);
select public.compter_vitesse(tests.id('A'), 'rayon', 'telephone', 6400, 700, 0.4);
-- Des valeurs absurdes ou un genre inconnu ne comptent pas, ou sont rangés à part.
select public.compter_vitesse(tests.id('A'), 'n''importe quoi', 'grille-pain', -5, 99999999, -1);
select is((select count(*) from public.vitesse_pages where boutique_id = tests.id('A')), 0::bigint, 'le public ne lit aucune mesure');
select throws_ok($$ select public.gestion_vitesse(tests.id('A')) $$, '42501', null, 'ni leur synthèse');
reset role;

select is((select sum(n) from public.vitesse_pages where boutique_id = tests.id('A') and mesure = 'lcp'), 4::bigint, 'quatre affichages comptés, par tranches');
select is((select sum(n) from public.vitesse_pages where boutique_id = tests.id('A') and mesure = 'inp'), 3::bigint, 'une réaction absente (0) n''est pas comptée');
select is((select count(*) from public.vitesse_pages where boutique_id = tests.id('A') and genre = 'autre'), 0::bigint, 'une mesure absurde ne laisse rien');

select tests.connecte('proprio_a');
select is((public.gestion_vitesse(tests.id('A')) #>> '{appareils,telephone,lcp,n}')::integer, 4, 'l''équipe lit le nombre de pages mesurées');
select is((public.gestion_vitesse(tests.id('A')) #>> '{appareils,telephone,lcp,p75}')::numeric, 2250::numeric,
  'la valeur que trois pages sur quatre ne dépassent pas : 2,25 s (la tranche de la troisième)');
reset role;
select tests.connecte('proprio_b');
select throws_ok($$ select public.gestion_vitesse(tests.id('A')) $$, '42501', null, 'une autre boutique ne lit pas cette vitesse');
reset role;

select * from finish();
rollback;
