-- =====================================================================
-- « Rétabli · Dar Rim : les commandes sont de nouveau traitées », écrivait
-- la surveillance à l'équipe de SkanEcom. Rim avait touché une commande,
-- les autres attendaient toujours ; et la librairie, dans le même e-mail,
-- avait simplement fermé. L'incident se clôt au premier geste, ou à la
-- fermeture : c'est juste, mais ce n'est pas « traité » (alpha, console
-- N121 et N126, à côté de l'attente que la console montre).
--
-- Deux clés de plus sur un incident, pour que l'e-mail le dise :
-- · boutique.fermee : la boutique a fermé, il n'y a plus rien à surveiller ;
-- · restent : ce qui attend encore, à confirmer ou à préparer (les
--   commandes en attente d'un arrivage n'en sont pas).
-- =====================================================================

create or replace function private.incident_json(i plateforme.incidents)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'genre', i.genre, 'cible', i.cible, 'detail', i.detail, 'echecs', i.echecs,
    'ouvert_le', i.ouvert_le, 'dernier_le', i.dernier_le, 'clos_le', i.clos_le,
    'alerte_ouverture_le', i.alerte_ouverture_le, 'alerte_cloture_le', i.alerte_cloture_le,
    'alerte_erreur', i.alerte_erreur, 'seuil', private.incident_seuil(i.genre),
    'restent', case when i.genre = 'commandes' then
      (select count(*) from public.commandes c
        where c.boutique_id = i.boutique_id
          and (c.statut in ('a_arbitrer', 'recue') or (c.statut = 'confirmee' and not c.en_attente_arrivage))) end,
    'boutique', (select jsonb_build_object('nom', b.nom, 'slug', b.slug, 'fermee', b.statut = 'fermee') from plateforme.boutiques b where b.id = i.boutique_id))
$$;
revoke execute on function private.incident_json(plateforme.incidents) from public, anon, authenticated;
