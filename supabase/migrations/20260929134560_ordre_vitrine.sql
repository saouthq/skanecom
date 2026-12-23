-- =====================================================================
-- « NOM, DE A À Z » SUR LA VITRINE : L'ORDRE DU FRANÇAIS (mourad N018)
--
-- « Écrou » se rangeait après « Vis » : l'ordre était celui des octets.
-- La migration …134440_rayons_et_ordre le corrige pour le backoffice ; la
-- liste de la vitrine (public.liste_produits) vient ici, parce que
-- …134520_recherche_rayon_taille la réécrit entre les deux. On ne change
-- que la ligne du tri, dans sa définition du moment : une réécriture à
-- venir de cette fonction doit garder ce « collate » (test 258).
-- =====================================================================
do $$
declare
  f record;
  v_def text;
  v_neuf text;
begin
  for f in select p.oid from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'liste_produits' loop
    v_def := pg_catalog.pg_get_functiondef(f.oid);
    v_neuf := regexp_replace(v_def, 'case when v_tri = ''nom''\s+then r\.nom end asc,',
                             '(case when v_tri = ''nom'' then r.nom end) collate pg_catalog."fr-x-icu" asc,');
    if v_neuf = v_def then
      raise exception 'liste_produits : la ligne du tri par nom est introuvable';
    end if;
    execute v_neuf;
  end loop;
end;
$$;
