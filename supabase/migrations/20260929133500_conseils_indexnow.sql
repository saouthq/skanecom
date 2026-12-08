-- =====================================================================
-- SkanEcom · les conseils annoncés à Bing (IndexNow), comme les fiches
-- =====================================================================
-- Les deux lots du 08/12 se rejoignent : un conseil publié, modifié,
-- renommé ou retiré (…_conseils) change sa page, la liste /conseils, et
-- les fiches et les rayons qu'il cite (ils le montrent). Tout cela est noté
-- pour la tâche « indexnow » (…_indexnow), qui l'annonce dans l'heure. Un
-- brouillon qui ne touche pas la version publiée ne note rien.
-- =====================================================================

create function private.indexnow_conseil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boutique uuid;
  v_chemins  text[] := array['/conseils'];
  v_produit  uuid;
  v_rayon    uuid;
begin
  if tg_op = 'DELETE' then v_boutique := old.boutique_id; else v_boutique := new.boutique_id; end if;
  -- Sa page, et son ancienne adresse quand il est retiré, supprimé ou renommé.
  if tg_op <> 'DELETE' and new.publie then v_chemins := v_chemins || ('/conseils/' || new.slug); end if;
  if tg_op <> 'INSERT' and old.publie and (tg_op = 'DELETE' or not new.publie or old.slug <> new.slug) then
    v_chemins := v_chemins || ('/conseils/' || old.slug);
  end if;
  -- Les fiches et les rayons qu'il cite, avant comme après.
  foreach v_produit in array (case when tg_op <> 'DELETE' then new.produits else '{}'::uuid[] end
                              || case when tg_op <> 'INSERT' then old.produits else '{}'::uuid[] end) loop
    v_chemins := v_chemins || private.indexnow_fiche(v_boutique, v_produit);
  end loop;
  foreach v_rayon in array (case when tg_op <> 'DELETE' then new.rayons else '{}'::uuid[] end
                            || case when tg_op <> 'INSERT' then old.rayons else '{}'::uuid[] end) loop
    v_chemins := v_chemins || private.indexnow_rayons(v_boutique, v_rayon);
  end loop;
  perform private.indexnow_noter(v_boutique, v_chemins);
  return null;
end;
$$;
revoke execute on function private.indexnow_conseil() from public, anon, authenticated;

create trigger conseils_indexnow after insert on public.conseils
  for each row when (new.publie) execute function private.indexnow_conseil();
create trigger conseils_indexnow_retire after delete on public.conseils
  for each row when (old.publie) execute function private.indexnow_conseil();
create trigger conseils_indexnow_maj after update on public.conseils
  for each row when ((old.publie or new.publie)
    and (old.slug, old.titre_fr, old.chapo_fr, old.corps_fr, old.couverture, old.auteur, old.produits, old.rayons,
         old.meta_titre_fr, old.meta_description_fr, old.publie)
        is distinct from (new.slug, new.titre_fr, new.chapo_fr, new.corps_fr, new.couverture, new.auteur, new.produits, new.rayons,
                          new.meta_titre_fr, new.meta_description_fr, new.publie))
  execute function private.indexnow_conseil();
