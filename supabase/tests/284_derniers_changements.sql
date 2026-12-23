-- =====================================================================
-- 284 · « Derniers changements ici » ne dit jamais « rien » à tort (…_derniers_changements)
-- =====================================================================
begin;
\ir outils.psql

select plan(11);

create function tests.journal(p_qui text default 'A') returns setof jsonb language sql volatile as $$
  select j from jsonb_array_elements(public.gestion_reglages(tests.id(p_qui)) -> 'journal') j $$;
create function tests.change(p_cle text, p_fois integer) returns void language plpgsql as $$
begin
  for i in 1 .. p_fois loop
    perform public.gestion_enregistrer_reglages(tests.id('A'), jsonb_build_object(p_cle, coalesce(not (select (j ->> 'valeur')::boolean
      from jsonb_array_elements(public.gestion_reglages(tests.id('A')) -> 'reglages') j where j ->> 'cle' = p_cle), true)));
  end loop;
end $$;
-- Tout le test tient dans une transaction : chaque changement prend une date à lui, l'un après l'autre.
create function tests.etale() returns void language sql security definer set search_path = '' as $$
  update plateforme.journal_audit ja set at = timestamptz '2026-12-01 08:00+01' + r.rang * interval '1 minute'
    from (select id, row_number() over (order by id) as rang from plateforme.journal_audit where boutique_id = tests.id('A')) r where r.id = ja.id $$;

reset role; select tests.connecte('proprio_a');
select is((select count(*)::int from tests.journal()), 0, 'rien n''a changé : rien à montrer');

-- Deux réglages changés ensemble, puis une zone ; puis cent changements ailleurs.
select lives_ok($$ select public.gestion_enregistrer_reglages(tests.id('A'), '{"stock.seuil_alerte": 7, "compte.obligatoire": false}') $$, 'deux réglages d''un coup');
select lives_ok($$ select public.gestion_enregistrer_zone(tests.id('A'), tests.id('zone_a'), 'Grand Tunis', 7000, 2, 4, true) $$, 'une zone');
select tests.change('catalogue.favoris', 100);
reset role; select tests.etale(); select tests.connecte('proprio_a');

select is((select count(*)::int from tests.journal() j where j -> 'apres' ? 'stock.seuil_alerte'), 1, 'cent changements plus tard, celui du stock est toujours là');
select is((select count(*)::int from tests.journal() j where j -> 'apres' ? 'compte.obligatoire'), 1, 'celui du compte aussi (le même, une seule fois)');
select is((select count(*)::int from tests.journal() j where j ->> 'action' = 'reglages.zone'), 1, 'et celui de la zone');
select is((select count(*)::int from tests.journal() j where j -> 'apres' ? 'catalogue.favoris'), 60, 'les soixante derniers, pas les cent');
select is((select count(*)::int from tests.journal()), 62, 'rien en double');
select ok((select bool_and(le >= suivant) from (select (j ->> 'le')::timestamptz as le, lead((j ->> 'le')::timestamptz) over (order by rang) as suivant
             from jsonb_array_elements(public.gestion_reglages(tests.id('A')) -> 'journal') with ordinality x(j, rang)) t where suivant is not null), 'du plus récent au plus ancien');

-- La boutique d'à côté n'en voit rien.
reset role; select tests.connecte('proprio_b');
select is((select count(*)::int from tests.journal('B')), 0, 'la boutique B : rien');
select throws_ok($$ select public.gestion_reglages(tests.id('A')) $$, '42501', null, 'et pas ceux de A');

select * from finish();
rollback;
