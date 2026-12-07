-- =====================================================================
-- SkanEcom · l'échéance d'une commande jamais confirmée, sur sa fiche
-- =====================================================================
-- Le réglage commande.expiration_heures (…_expiration_commandes) annule
-- d'office une commande de la vitrine jamais confirmée. La fiche de la
-- commande, au backoffice, ne le disait pas : l'équipe découvrait
-- l'annulation après coup. Elle dit maintenant quand elle tombera.
--
-- Une seule règle, en un seul endroit : private.echeance_expiration dit si
-- une commande est concernée et quand ; la tâche de l'heure
-- (private.commandes_a_expirer) et la fiche (public.gestion_echeance_commande)
-- la lisent toutes deux — l'écran ne peut pas annoncer autre chose que ce que
-- la tâche fera.
-- =====================================================================

-- { echeance, heures } pour une commande que le réglage annulera d'office si
-- personne ne la confirme ; null sinon (réglage éteint, boutique pas active,
-- commande déjà traitée, payée en ligne, précommande, saisie par l'équipe,
-- issue d'un devis).
create function private.echeance_expiration(p_commande_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('echeance', c.created_at + make_interval(hours => r.heures), 'heures', r.heures)
    from public.commandes c
    join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
    cross join lateral (select coalesce((private.reglage(b.id, 'commande.expiration_heures') #>> '{}')::integer, 0) as heures) r
   where c.id = p_commande_id
     and r.heures > 0
     and c.statut in ('recue', 'a_arbitrer')
     and c.origine = 'vitrine'
     and c.mode_paiement = 'cod'
     and c.statut_paiement <> 'paye'
     and not coalesce(c.en_attente_arrivage, false)
     and not exists (select 1 from public.devis d where d.commande_id = c.id)
$$;
revoke execute on function private.echeance_expiration(uuid) from public, anon, authenticated;

-- La tâche de l'heure (reprise de …_expiration_commandes) : les commandes dont
-- l'échéance est passée — la même règle, lue au même endroit.
create or replace function private.commandes_a_expirer()
returns table (boutique_id uuid, commande_id uuid, heures integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.boutique_id, c.id, (e.v ->> 'heures')::integer
    from public.commandes c
    cross join lateral (select private.echeance_expiration(c.id) as v) e
   where c.statut in ('recue', 'a_arbitrer')
     and e.v is not null
     and (e.v ->> 'echeance')::timestamptz < now()
$$;

-- La fiche de la commande, au backoffice : son échéance, pour toute l'équipe
-- de la boutique (elle lit déjà la commande).
create function public.gestion_echeance_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.est_membre(p_boutique_id) then
    raise exception 'Accès refusé' using errcode = 'insufficient_privilege';
  end if;
  return (select private.echeance_expiration(c.id) from public.commandes c
           where c.boutique_id = p_boutique_id and c.numero = p_numero);
end;
$$;
revoke execute on function public.gestion_echeance_commande(uuid, text) from public, anon;
grant  execute on function public.gestion_echeance_commande(uuid, text) to authenticated;
