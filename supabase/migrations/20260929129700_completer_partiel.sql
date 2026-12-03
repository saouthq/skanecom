-- =====================================================================
-- Compléter une caractéristique : les cases justes sont gardées (revue de
-- Luna, document 3, C11). Une seule valeur fausse (« abc » pour une
-- puissance) annulait toute la série : 40 valeurs à retaper. Chaque case
-- s'enregistre seule ; celles refusées reviennent, avec le produit, la
-- valeur et la raison. La fonction rend désormais un objet :
-- {"faits": n, "refusees": [{"id", "nom", "valeur", "message"}]}.
-- =====================================================================

drop function public.gestion_completer_caracteristique(uuid, uuid, jsonb);

create function public.gestion_completer_caracteristique(p_boutique_id uuid, p_attribut_id uuid, p_valeurs jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.attributs;
  e record;
  v_n integer := 0;
  v_refusees jsonb := '[]'::jsonb;
  v_message text;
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
    begin
      perform public.gestion_enregistrer_caracteristiques(p_boutique_id, e.key::uuid, null, jsonb_build_object(a.cle, e.value));
      v_n := v_n + 1;
    exception when check_violation or invalid_parameter_value or invalid_text_representation or no_data_found then
      get stacked diagnostics v_message = message_text;
      v_refusees := v_refusees || jsonb_build_object(
        'id', e.key, 'valeur', e.value, 'message', v_message,
        'nom', (select coalesce(p.nom_fr, p.nom_ar) from public.produits p
                 where p.boutique_id = p_boutique_id and p.id::text = e.key));
    end;
  end loop;
  return jsonb_build_object('faits', v_n, 'refusees', v_refusees);
end;
$$;
revoke execute on function public.gestion_completer_caracteristique(uuid, uuid, jsonb) from public, anon;
grant execute on function public.gestion_completer_caracteristique(uuid, uuid, jsonb) to authenticated, service_role;
