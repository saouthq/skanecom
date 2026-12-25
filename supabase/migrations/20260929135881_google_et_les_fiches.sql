-- =====================================================================
-- PERSONNE N'EST VALIDÉ CHEZ GOOGLE, ET RIEN NE LE DIT (alpha, console N115)
--
-- Sept semaines après l'ouverture : « Validées chez Google : 0 sur 6 », « fiches
-- complètes : 0 % », sur une page que personne n'ouvre. Rien « À surveiller », et
-- la page ne disait pas ce qu'il manque aux fiches : une marque ? une photo ?
-- Le site public, lui, promet « première sur son propre nom en quelques
-- semaines ».
--
-- 1. Le bilan des fiches dit combien n'ont pas de photo, de prix, de
--    description, de marque, ou portent le nom d'une autre.
-- 2. La santé d'une boutique dit si son code Google est posé, et depuis quand
--    elle est ouverte (sa PREMIÈRE ouverture : une suspension ne remet pas la
--    promesse à zéro). Quoi en dire, et quand : lib/console/pilotage.ts.
-- 3. Le Diagnostic compte le silence d'une boutique depuis sa réouverture : une
--    vitrine suspendue ne pouvait pas vendre (alpha, console N118 ; l'accueil le
--    faisait déjà, pas lui).
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- Les cinq manques qui empêchent une fiche d'être complète (private.referencement_complete), et eux seuls.
create or replace function private.referencement_bilan(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    with juges as materialized (select j.problemes from private.referencement_juges(p_boutique_id) j)
    select jsonb_build_object('total', count(*), 'pretes', count(*) filter (where private.referencement_complete(j.problemes)),
             'manques', coalesce((select jsonb_object_agg(x.p, x.n)
                                    from (select u.p, count(*) as n from juges k cross join lateral unnest(k.problemes) as u(p)
                                           where not private.referencement_complete(array[u.p]) group by u.p) x), '{}'::jsonb))
      from juges j);
end;
$$;
revoke execute on function private.referencement_bilan(uuid) from public, anon, authenticated, service_role;
comment on function private.referencement_bilan(uuid) is
  'Les fiches en vente, les complètes, et ce qui manque aux autres (photo, prix, description, marque, doublon).';

-- Son code Google, et sa première ouverture : absente du journal (ouverte dès sa création), le jour où elle est née.
select pg_temp.retouche('public.console_sante(uuid)',
  $a$      'sav', (select jsonb_build_object('n', count(*)$a$,
  $b$      'google', jsonb_build_object('valide', coalesce(btrim(private.reglage(b.id, 'seo.google_verification') #>> '{}'), '') <> '',
                   'depuis', coalesce((select min(j.at) from plateforme.journal_audit j where j.boutique_id = b.id and j.action = 'boutique.statut' and j.cible = 'active'), b.created_at)),
      'sav', (select jsonb_build_object('n', count(*)$b$);

select pg_temp.retouche('public.console_diagnostic(uuid,uuid)',
  $a$      'derniere', (select max(c.created_at) from public.commandes c where c.boutique_id = b.id),$a$,
  $b$      'derniere', (select max(c.created_at) from public.commandes c where c.boutique_id = b.id),
      'ouverte_le', (select max(j.at) from plateforme.journal_audit j where j.boutique_id = b.id and j.action = 'boutique.statut' and j.cible = 'active'),$b$);
