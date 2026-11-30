-- =====================================================================
-- LES CARACTÉRISTIQUES, ACCOMPAGNÉES (30/11)
-- =====================================================================
-- L'écran des caractéristiques disait « 77 produits » sans dire combien
-- en manquaient, et rien n'aidait à les remplir : il fallait ouvrir les
-- fiches une à une. Trois gestes de lecture et un d'écriture :
--
--   · gestion_attributs_couverture : pour chaque caractéristique, les
--     produits concernés (ceux de ses rayons, sous-rayons compris ; aucun
--     rayon : tout le catalogue), ceux qui ont une valeur, ses valeurs les
--     plus fréquentes, et — pour un texte — la part de valeurs qui sont en
--     fait des nombres (« 18 V », « 1,6 ») : l'écran propose alors de la
--     passer en nombre, pour qu'elle se filtre par plage ;
--   · gestion_a_completer : les produits concernés sans valeur, pour les
--     remplir à la suite, comme un tableur ;
--   · gestion_completer_caracteristique : enregistre ces valeurs d'un coup
--     (même nettoyage que la fiche : unité retirée, virgule décimale).
-- =====================================================================

-- Un texte qui est en fait un nombre (« 2 000 W », « 5,4 kg », « 18 ») : sa valeur, sinon null.
create function private.nombre_lu(p_texte text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_texte ~ '^\s*-?[0-9][0-9 \u00a0\u202f]*([.,][0-9]+)?[\s\u00a0\u202f]*[[:alpha:]/%°]{0,6}[\s\u00a0\u202f]*$'
              then replace(regexp_replace((regexp_match(p_texte, '^\s*(-?[0-9][0-9 \u00a0\u202f]*([.,][0-9]+)?)'))[1], '[ \u00a0\u202f]', '', 'g'), ',', '.')::numeric end
$$;

-- Les produits concernés par une caractéristique (ses rayons et leurs sous-rayons ; aucun rayon : tous).
create function private.produits_concernes(p_boutique_id uuid, p_attribut_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive rayons as (
    select ra.categorie_id as id from public.rayon_attributs ra
     where ra.boutique_id = p_boutique_id and ra.attribut_id = p_attribut_id
    union
    select c.id from public.categories c join rayons r on c.parent_id = r.id where c.boutique_id = p_boutique_id
  )
  select p.id from public.produits p
   where p.boutique_id = p_boutique_id
     and (not exists (select 1 from public.rayon_attributs ra where ra.boutique_id = p_boutique_id and ra.attribut_id = p_attribut_id)
          or p.categorie_id in (select id from rayons))
$$;
revoke execute on function private.produits_concernes(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.nombre_lu(text) from public, anon, authenticated;

create function public.gestion_attributs_couverture(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_object_agg(a.id, jsonb_build_object(
             'concernes', x.concernes,
             'renseignes', x.renseignes,
             'valeurs', coalesce((
               select jsonb_agg(jsonb_build_object('valeur', v.valeur, 'n', v.n) order by v.n desc, v.valeur)
                 from (select p.caracteristiques ->> a.cle as valeur, count(*)::int as n
                         from public.produits p
                        where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle
                        group by 1 order by 2 desc, 1 limit 4) v), '[]'::jsonb),
             'part_nombres', case when a.type = 'texte' and x.renseignes > 0 then (
               select round(100.0 * count(*) filter (where private.nombre_lu(p.caracteristiques ->> a.cle) is not null) / count(*))::int
                 from public.produits p where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle) end,
             -- L'unité tapée dans les valeurs (« 2 000 W ») : la plus fréquente.
             'unite_lue', case when a.type = 'texte' and x.renseignes > 0 then (
               select u from (select (regexp_match(p.caracteristiques ->> a.cle, '[0-9][\s\u00a0\u202f]*([[:alpha:]/%°]{1,6})[\s\u00a0\u202f]*$'))[1] as u
                                from public.produits p where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle) t
                where u is not null group by u order by count(*) desc limit 1) end))
      from public.attributs a
     cross join lateral (
       select count(*)::int as concernes,
              count(*) filter (where p.caracteristiques ? a.cle)::int as renseignes
         from public.produits p
        where p.boutique_id = p_boutique_id and p.id in (select private.produits_concernes(p_boutique_id, a.id))
     ) x
     where a.boutique_id = p_boutique_id), '{}'::jsonb);
end;
$$;

create function public.gestion_a_completer(p_boutique_id uuid, p_attribut_id uuid, p_limite integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.attributs;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into a from public.attributs x where x.boutique_id = p_boutique_id and x.id = p_attribut_id;
  if a.id is null then return null; end if;
  return jsonb_build_object(
    'attribut', jsonb_build_object('id', a.id, 'cle', a.cle, 'label', a.label_fr, 'unite', a.unite, 'type', a.type),
    'reste', (select count(*) from public.produits p
               where p.boutique_id = p_boutique_id and not p.caracteristiques ? a.cle
                 and p.id in (select private.produits_concernes(p_boutique_id, a.id)))::int,
    'produits', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'nom', q.nom, 'reference', q.reference, 'rayon', q.rayon, 'photo', q.photo) order by q.rayon nulls last, q.nom)
        from (select p.id, coalesce(p.nom_fr, p.nom_ar) as nom,
                     (select v.sku from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id order by v.position, v.sku limit 1) as reference,
                     (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id) as rayon,
                     (select ph.chemin from public.produit_images ph where ph.boutique_id = p.boutique_id and ph.produit_id = p.id order by ph.position limit 1) as photo
                from public.produits p
               where p.boutique_id = p_boutique_id and not p.caracteristiques ? a.cle
                 and p.id in (select private.produits_concernes(p_boutique_id, a.id))
               order by 4 nulls last, 2
               limit greatest(1, least(coalesce(p_limite, 100), 300))) q), '[]'::jsonb));
end;
$$;

-- Des valeurs d'une caractéristique, produit par produit : {"<produit_id>": "18"} ; les vides sont ignorées.
create function public.gestion_completer_caracteristique(p_boutique_id uuid, p_attribut_id uuid, p_valeurs jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.attributs;
  e record;
  v_n integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into a from public.attributs x where x.boutique_id = p_boutique_id and x.id = p_attribut_id;
  if a.id is null then
    raise exception 'Caractéristique introuvable' using errcode = 'no_data_found', hint = 'caracteristique';
  end if;
  if p_valeurs is null or jsonb_typeof(p_valeurs) <> 'object' then
    raise exception 'Valeurs illisibles' using errcode = 'invalid_parameter_value';
  end if;
  for e in select * from jsonb_each_text(p_valeurs) where btrim(coalesce(value, '')) <> '' loop
    perform public.gestion_enregistrer_caracteristiques(p_boutique_id, e.key::uuid, null, jsonb_build_object(a.cle, e.value));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Un texte devenu nombre : chaque valeur réécrite (« 2 000 W » → 2000), l'unité posée. Refusé, sans
-- rien changer, si une valeur ne se lit pas comme un nombre : les produits en cause sont nommés.
create function public.gestion_convertir_en_nombre(p_boutique_id uuid, p_attribut_id uuid, p_unite text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.attributs;
  v_bloquants jsonb;
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into a from public.attributs x where x.boutique_id = p_boutique_id and x.id = p_attribut_id for update;
  if a.id is null then
    raise exception 'Caractéristique introuvable' using errcode = 'no_data_found', hint = 'caracteristique';
  end if;
  select jsonb_agg(jsonb_build_object('id', p.id, 'nom', coalesce(p.nom_fr, p.nom_ar), 'valeur', p.caracteristiques ->> a.cle))
    into v_bloquants
    from public.produits p
   where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle and private.nombre_lu(p.caracteristiques ->> a.cle) is null;
  if v_bloquants is not null then
    return jsonb_build_object('ok', false, 'bloquants', v_bloquants);
  end if;
  update public.produits p
     set caracteristiques = p.caracteristiques || jsonb_build_object(a.cle, private.nombre_lu(p.caracteristiques ->> a.cle)::text)
   where p.boutique_id = p_boutique_id and p.caracteristiques ? a.cle;
  get diagnostics v_n = row_count;
  update public.attributs set type = 'nombre', unite = coalesce(nullif(btrim(p_unite), ''), unite)
   where boutique_id = p_boutique_id and id = a.id;
  return jsonb_build_object('ok', true, 'produits', v_n);
end;
$$;

revoke execute on function public.gestion_convertir_en_nombre(uuid, uuid, text) from public, anon;
grant  execute on function public.gestion_convertir_en_nombre(uuid, uuid, text) to authenticated, service_role;
revoke execute on function public.gestion_attributs_couverture(uuid) from public, anon;
revoke execute on function public.gestion_a_completer(uuid, uuid, integer) from public, anon;
revoke execute on function public.gestion_completer_caracteristique(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.gestion_attributs_couverture(uuid) to authenticated, service_role;
grant  execute on function public.gestion_a_completer(uuid, uuid, integer) to authenticated, service_role;
grant  execute on function public.gestion_completer_caracteristique(uuid, uuid, jsonb) to authenticated, service_role;
