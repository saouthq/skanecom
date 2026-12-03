-- =====================================================================
-- L'ÉTAT D'UNE BOUTIQUE, PAR SON NOM COURT — pour l'annuaire de la vitrine.
--
-- La vitrine embarque à chaque déploiement la liste des domaines ouverts
-- (outils/annuaire.mjs) et s'y fiait sans rien redemander : une boutique
-- suspendue après un déploiement restait servie (ses pages en cache), ou
-- tombait en « page introuvable » au lieu de « momentanément fermée ».
-- Elle redemande maintenant l'état de la boutique (gardé cinq minutes) ;
-- l'annuaire embarqué reste la réponse quand la base ne répond pas.
-- Par le nom court et non par le domaine : les adresses de l'aperçu
-- (workers.dev) sont dans l'annuaire embarqué sans être dans la base.
-- Ce que la fonction dit (nom, statut) est ce que public.resoudre_domaine
-- dit déjà à n'importe quel visiteur du domaine.
-- =====================================================================

create function public.etat_boutique(p_slug text)
returns table (slug text, nom text, statut text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.slug, b.nom, b.statut::text
  from plateforme.boutiques b
  where b.slug = lower(btrim(p_slug));
$$;

comment on function public.etat_boutique(text) is
  'Appelée par la vitrine pour un domaine de son annuaire embarqué : la boutique est-elle toujours ouverte ?';

revoke execute on function public.etat_boutique(text) from public;
grant  execute on function public.etat_boutique(text) to anon, authenticated, service_role;
