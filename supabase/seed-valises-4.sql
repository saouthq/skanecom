-- =====================================================================
-- Escale Bagages, quatrième passe : le FORMAT d'une valise devient un axe
-- à part (Sous-siège, Cabine, Soute M, Soute L, Soute XL), la taille garde
-- la cote. Les 32 tailles mêlaient les deux (« Soute M extensible 66 cm ») :
-- ni le filtre rapide ni la feuille des filtres ne pouvaient les regrouper.
-- Sur la fiche : Format, puis Taille (« 66 cm », « 66 cm, extensible »).
-- Les sacs (« 20 L ») n'ont pas de format : leur taille ne change pas.
-- Rejouable sans effet (une taille déjà découpée ne l'est plus).
-- =====================================================================
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'escale-bagages');
begin
  if b is null then
    return;
  end if;

  with decoupe as (
    select v.id, v.produit_id, v.options,
           m[1] as famille, nullif(m[2], '') as lettre, m[3] is not null as slim, m[4] is not null as extensible, m[5] as cote
      from public.variantes v
      cross join lateral regexp_match(v.options ->> 'taille',
        '^(Sous-siège|Cabine|Soute)(?: (M|L|XL|S))?( slim)?( extensible)? (\d.*)$') m
     where v.boutique_id = b and not v.options ? 'format' and m is not null
  )
  update public.variantes v
     set options = d.options
                   || jsonb_build_object('format', d.famille || coalesce(' ' || d.lettre, ''))
                   || jsonb_build_object('taille', d.cote
                        || case when d.slim and d.extensible then ', slim et extensible'
                                when d.slim then ', slim'
                                when d.extensible then ', extensible' else '' end)
    from decoupe d
   where v.id = d.id;

  -- L'axe « Format », avant la taille, sur chaque fiche qui en a.
  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, label_ar, position)
  select distinct b, v.produit_id, 'format', 'Format', 'الصنف', 0
    from public.variantes v
   where v.boutique_id = b and v.options ? 'format'
  on conflict (boutique_id, produit_id, cle) do nothing;
end
$$;
