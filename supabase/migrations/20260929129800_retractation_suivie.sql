-- =====================================================================
-- LA RÉTRACTATION SUIVIE (revue de Luna, document 2)
-- =====================================================================
-- « Vous avez changé d'avis ? » menait à WhatsApp : la demande vivait dans
-- un fil de discussion, rien au backoffice. Désormais le client la dépose
-- depuis « Mes commandes » (le lien WhatsApp reste) : elle s'inscrit sur
-- la commande (date, mot du client), la boutique la voit sur la fiche et
-- dans « Aujourd'hui », et la marque traitée — le retour de la pièce et
-- l'argent rendu se saisissent par « Retour d'un client », comme tout
-- retour. Le délai légal (dix jours ouvrables au moins) se lit côté
-- vitrine, fêtes comprises ; la base refuse au-delà d'un mois.
-- =====================================================================

alter table public.commandes
  add column retractation_demandee_le timestamptz,
  add column retractation_message     text constraint commandes_retractation_message check (retractation_message is null or char_length(retractation_message) <= 500),
  add column retractation_traitee_le  timestamptz,
  add column retractation_traitee_par uuid references auth.users (id) on delete set null;
comment on column public.commandes.retractation_demandee_le is
  'Le client a demandé à se rétracter, depuis son compte (public.demander_retractation).';

create index commandes_retractations_idx on public.commandes (boutique_id)
  where retractation_demandee_le is not null and retractation_traitee_le is null;

-- Le client connecté, sur sa commande livrée (pas au comptoir) : la demande.
create function public.demander_retractation(p_boutique_id uuid, p_numero text, p_message text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_mot text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_c.retractation_demandee_le is not null then return jsonb_build_object('ok', true, 'deja', true); end if;
  if v_c.statut <> 'livree' or v_c.sur_place or v_c.livree_at is null then
    return jsonb_build_object('ok', false, 'raison', 'pas_livree');
  end if;
  if v_c.livree_at < now() - interval '1 month' then return jsonb_build_object('ok', false, 'raison', 'delai'); end if;
  update public.commandes set retractation_demandee_le = now(), retractation_message = left(v_mot, 500)
   where boutique_id = p_boutique_id and id = v_c.id;
  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.demander_retractation(uuid, text, text) is
  'Le client connecté demande à se rétracter pour sa commande livrée (vente à distance) : la demande s''inscrit sur la commande.';
revoke execute on function public.demander_retractation(uuid, text, text) from public, anon;
grant  execute on function public.demander_retractation(uuid, text, text) to authenticated;

-- La boutique la marque traitée (ou la rouvre).
create function public.gestion_retractation_traitee(p_boutique_id uuid, p_numero text, p_traitee boolean default true)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select c.id into v_id from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero and c.retractation_demandee_le is not null
   for update;
  if v_id is null then
    raise exception 'Aucune rétractation demandée sur cette commande' using errcode = 'no_data_found', hint = 'retractation';
  end if;
  update public.commandes set
    retractation_traitee_le  = case when coalesce(p_traitee, true) then now() end,
    retractation_traitee_par = case when coalesce(p_traitee, true) then auth.uid() end
   where boutique_id = p_boutique_id and id = v_id;
  perform private.console_trace(auth.uid(), p_boutique_id,
    case when coalesce(p_traitee, true) then 'commande.retractation_traitee' else 'commande.retractation_rouverte' end, p_numero, null, null);
end;
$$;
revoke execute on function public.gestion_retractation_traitee(uuid, text, boolean) from public, anon;
grant  execute on function public.gestion_retractation_traitee(uuid, text, boolean) to authenticated;

-- La vue de l'acheteur dit la demande (reprise de 20260929122900, deux champs de plus).
create or replace function private.commande_pour_acheteur(p_boutique_id uuid, p_commande_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero',         c.numero,
    'statut',         c.statut,
    'cree_le',        c.created_at,
    'mode_livraison', c.mode_livraison,
    'ville',          case when c.mode_livraison = 'domicile' then c.livraison_ville end,
    'gouvernorat',    case when c.mode_livraison = 'domicile' then coalesce(g.nom_fr, c.livraison_gouvernorat) end,
    'magasin',        case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end,
    'total_millimes', c.total_millimes,
    'payee_en_ligne', c.mode_paiement = 'konnect' and c.statut_paiement = 'paye',
    'transporteur',   c.transporteur,
    'numero_suivi',   c.numero_suivi,
    'expediee_le',    c.expediee_at,
    'livree_le',      c.livree_at,
    -- Vendue au comptoir : pas une vente à distance (pas de rétractation à dire).
    'sur_place',      c.sur_place,
    -- Une rétractation demandée depuis le compte : le client voit qu'elle est partie, et traitée.
    'retractation_demandee_le', c.retractation_demandee_le,
    'retractation_traitee_le',  c.retractation_traitee_le,
    'refus_origine',  case when c.statut = 'refusee' then c.refus_origine::text end,
    'arrivage_prevu', case when c.en_attente_arrivage then (select max(a.date_prevue) from public.commande_lignes l2
                         join public.arrivages a on a.boutique_id = l2.boutique_id and a.id = l2.precommande_arrivage_id
                        where l2.boutique_id = c.boutique_id and l2.commande_id = c.id
                          and l2.precommande and l2.precommande_servie_le is null) end,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'quantite', l.quantite,
               'precommande', l.precommande and l.precommande_servie_le is null,
               'image', coalesce(v.image_chemin,
                 (select i.chemin from public.produit_images i
                   where i.boutique_id = v.boutique_id and i.produit_id = v.produit_id
                   order by (i.variante_id is not distinct from v.id) desc, i.position, i.created_at
                   limit 1)))
             order by l.created_at, l.produit_nom)
        from public.commande_lignes l
        left join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
       where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb))
  from public.commandes c
  left join public.gouvernorats g on g.code = c.livraison_gouvernorat
  where c.boutique_id = p_boutique_id and c.id = p_commande_id;
$$;

