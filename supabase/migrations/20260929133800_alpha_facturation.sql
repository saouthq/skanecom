-- =====================================================================
-- SkanEcom · Migration : LE MATRICULE DE LA FICHE DU CLIENT, POUR LA FACTURATION
-- =====================================================================
-- L'écran Facturation ne proposait que le matricule des mentions légales de la boutique. Celui que
-- l'équipe SkanEcom avait noté sur la fiche du client n'y venait pas : il fallait le retaper (alpha,
-- 23/12). Il sert maintenant quand les mentions légales n'en ont pas, et l'écran dit d'où il vient.
-- Repris de 20260929111900_abonnement_skanfact.sql.
-- =====================================================================

create or replace function public.console_facturation(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with declare_legal as (
    select nullif(btrim(r.valeur #>> '{}'), '') as matricule from public.reglages r
     where r.boutique_id = p_boutique_id and r.cle = 'legal.matricule_fiscal'
  ), fiche as (
    select nullif(btrim(c.matricule), '') as matricule from plateforme.contacts_boutiques c where c.boutique_id = p_boutique_id
  )
  select jsonb_build_object(
    'lien', (select jsonb_build_object('client', l.client, 'raison_sociale', l.raison_sociale, 'identifiant', l.identifiant,
                                       'lie_le', l.lie_le, 'lie_par', u.email, 'contrat', l.contrat)
               from plateforme.facturation_liens l left join auth.users u on u.id = l.lie_par
              where l.boutique_id = p_boutique_id),
    'situation', (select s.situation from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'factures', (select s.factures from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'lue_le', (select s.lue_le from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'matricule', coalesce((select d.matricule from declare_legal d), (select f.matricule from fiche f)),
    'matricule_de', case when (select d.matricule from declare_legal d) is not null then 'mentions'
                         when (select f.matricule from fiche f) is not null then 'fiche' end,
    'dernier_avis', (select jsonb_build_object('evenement', a.evenement, 'recu_le', a.recu_le)
                       from plateforme.facturation_avis a order by a.recu_le desc limit 1));
$$;
