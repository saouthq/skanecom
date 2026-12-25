-- =====================================================================
-- 20260929135883 · Une photo déjà arrivée ne se range pas deux fois
--
-- Un commerçant envoie quarante photos depuis son téléphone. Le réseau
-- coupe : la dixième était arrivée, c'est la réponse qui s'est perdue. La
-- page la croit restée, il touche « Reprendre », et l'article la montre
-- deux fois ; pour s'en apercevoir, il faut ouvrir la fiche.
--
-- La page donne maintenant à chaque photo un nom qui ne change pas d'un
-- essai à l'autre : renvoyée, elle revient sous le même chemin. La base
-- reconnaît ce chemin et rend la photo déjà rangée, sans rien ajouter, et
-- avant tout autre contrôle : la douzième photo d'un article, renvoyée,
-- n'est pas « une photo de trop ». `private.photos_produit` verrouille
-- l'article, deux envois à la même seconde passent donc l'un après l'autre.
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

select pg_temp.retouche('private.lot_photos_ajouter(uuid,uuid,uuid,uuid,uuid,text,text)',
  $a$  if p_variante_id is not null and not exists ($a$,
  $b$  select i.id into v_id from public.produit_images i
   where i.boutique_id = p_boutique_id and i.produit_id = p_produit_id and i.chemin = p_chemin
   order by i.position limit 1;
  if v_id is not null then
    return v_id;
  end if;
  if p_variante_id is not null and not exists ($b$);
