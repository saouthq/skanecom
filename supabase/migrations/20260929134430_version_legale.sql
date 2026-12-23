-- =====================================================================
-- La date des pages légales est celle de la boutique
--
-- Alpha, 23/12 : deux boutiques nées le matin même affichaient des
-- conditions de vente « Version du 29 septembre 2026 », la date du modèle
-- de SkanEcom, alors que leurs zones, leur poids et leur identité, que ces
-- pages reprennent, venaient de changer. Un acheteur croit lire un texte
-- vieux de trois mois.
--
-- La date affichée est celle du dernier réglage que la page reprend (lu au
-- journal : un réglage rendu à son défaut a quitté la table des réglages),
-- à défaut celle de la création de la boutique ; jamais avant le modèle
-- (src/lib/legal.ts). La version du MODÈLE, gardée sur chaque commande
-- avec l'accord de l'acheteur, ne change pas.
-- =====================================================================

create function public.vitrine_version_legale(p_boutique_id uuid, p_page text)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (greatest(b.created_at, (
           select max(j.at) from plateforme.journal_audit j
            where j.boutique_id = b.id
              and (
                -- Les conditions de vente décrivent la livraison : zones, gouvernorats, tranches de poids.
                (p_page = 'conditions-de-vente' and j.action in ('reglages.zone', 'reglages.zone_supprimee', 'reglages.tranche_poids', 'reglages.tranche_poids_supprimee', 'reglages.gouvernorats'))
                or (j.action = 'reglages.modifier' and exists (
                      select 1 from jsonb_object_keys(coalesce(j.apres, '{}'::jsonb)) c
                       where c ~ case p_page
                                   when 'mentions-legales' then '^(legal\.(raison_sociale|forme_juridique|adresse|identifiant_rne|matricule_fiscal|email)|contact\.(telephone|whatsapp))$'
                                   when 'confidentialite' then '^(legal\.|contact\.(telephone|whatsapp)$|compte\.|commande\.(relance_paniers|courriels_client|messages_client)$|vitrine\.(lettre|statistiques|formulaire_contact)$|avis\.|pub\.)'
                                   else '^(legal\.|livraison\.|retrait\.|paiement\.|compte\.obligatoire$|commande\.(mode_confirmation|annulation_client|expiration_heures|facture_societe)$|catalogue\.precommandes$|sav\.|fidelite\.|contact\.(telephone|whatsapp)$)'
                                 end)))
         )) at time zone 'Africa/Tunis')::date
    from plateforme.boutiques b
   where b.id = p_boutique_id
$$;
comment on function public.vitrine_version_legale(uuid, text) is
  'La date affichée en tête d''une page légale de la vitrine : le dernier changement d''un réglage que cette page reprend.';
revoke all on function public.vitrine_version_legale(uuid, text) from public;
grant execute on function public.vitrine_version_legale(uuid, text) to anon, authenticated, service_role;
