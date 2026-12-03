-- =====================================================================
-- LES ADRESSES DANS UNE DÉMONSTRATION, SUITE — l'écran Équipe liste aussi
-- les accès support que SkanEcom a ouverts dans la boutique, chacun par
-- l'adresse de l'administrateur. Dans une boutique de démonstration (compte
-- commun, donné à tout visiteur), cette adresse est masquée comme celle
-- des membres ; l'administrateur lit toujours la sienne. Rien ne change
-- pour une boutique cliente : elle doit savoir qui est entré chez elle.
-- =====================================================================
create or replace function public.gestion_acces_support(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_liste jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  v_liste := private.acces_support_de(p_boutique_id, auth.uid(), 20);
  if coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false) then
    select coalesce(jsonb_agg(
             case when (x ->> 'vous')::boolean then x
                  else x || jsonb_build_object(
                         'qui', case when x ->> 'qui' is null then null else private.masquer_adresse(x ->> 'qui') end,
                         'ferme_par', case when x ->> 'ferme_par' is null then null else private.masquer_adresse(x ->> 'ferme_par') end)
             end order by o), '[]'::jsonb)
      into v_liste
      from jsonb_array_elements(v_liste) with ordinality e(x, o);
  end if;
  return v_liste;
end;
$$;
