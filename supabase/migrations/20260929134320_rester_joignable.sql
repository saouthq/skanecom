-- =====================================================================
-- SkanEcom · le client connecté par SMS reste joignable, et se retrouve
-- (testeurs du 23/12 : N013, N019)
-- =====================================================================
-- Le SMS est le choix proposé d'office pour se connecter. Or qui s'est
-- connecté ainsi n'a donné aucun e-mail : la confirmation de sa commande n'a
-- nulle part où aller, et la page « merci » ne le lui dit pas (Amira, Hichem,
-- Karim, dans trois boutiques). Et Leïla, qui a commandé par e-mail, se
-- connecte par SMS avec le même numéro : « 0 commande », sans un mot.
--
--   1. commande_suivie (la page « merci ») dit si une confirmation part, et
--      si elle a une adresse où aller ; le client en donne une
--      (public.commande_donner_email, par le serveur : le jeton de la
--      commande ne quitte jamais le cookie), et l'e-mail « reçue » part. Une
--      seule fois : ensuite, elle se change dans « Mes informations ».
--   2. public.commandes_autre_compte : au numéro PROUVÉ par SMS, une commande
--      existe-t-elle dans un compte ouvert par e-mail ? Oui ou non, rien
--      d'autre. Jamais dans l'autre sens : un compte e-mail déclare un numéro
--      sans le prouver (audit du 07/12, constat 1).
-- =====================================================================

create function private.confirmation_commande(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    -- « non » : la boutique n'envoie pas d'e-mail ; « connue » : une adresse la reçoit ; « a_donner » : il en manque une.
    'courriel', case
      when not coalesce((private.reglage(p_c.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) then 'non'
      when nullif(btrim(p_c.contact_email), '') is not null
        or exists (select 1 from public.clients cl left join auth.users u on u.id = cl.user_id
                    where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id
                      and (nullif(btrim(cl.email), '') is not null or nullif(btrim(u.email), '') is not null)) then 'connue'
      else 'a_donner' end,
    'message', coalesce(private.reglage(p_c.boutique_id, 'commande.messages_client') #>> '{}', 'aucun'));
$$;
revoke execute on function private.confirmation_commande(public.commandes) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.commande_suivie(p_boutique_id uuid, p_numero text, p_jeton text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'numero',        c.numero,
    'statut',        c.statut,
    'cree_le',       c.created_at,
    'mode_paiement', c.mode_paiement,
    'mode_livraison', c.mode_livraison,
    'retrait',       case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end,
    'contact',       jsonb_build_object('nom', c.contact_nom, 'telephone', c.contact_telephone, 'email', c.contact_email),
    'livraison',     jsonb_build_object(
                       'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
                       'code_postal', c.livraison_code_postal, 'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat),
                       'zone', c.livraison_zone_nom),
    'note_client',   c.note_client,
    'sous_total_millimes',      c.sous_total_millimes,
    'frais_livraison_millimes', c.frais_livraison_millimes,
    'remise_millimes',          c.remise_millimes,
    'code_promo',               c.code_promo,
    'total_millimes',           c.total_millimes,
    -- La confirmation qui part, et si elle a une adresse où aller (…_rester_joignable).
    'confirmation',             private.confirmation_commande(c),
    'arrivage_prevu',           case when c.en_attente_arrivage then (select max(a.date_prevue) from public.commande_lignes l2
                         join public.arrivages a on a.boutique_id = l2.boutique_id and a.id = l2.precommande_arrivage_id
                        where l2.boutique_id = c.boutique_id and l2.commande_id = c.id
                          and l2.precommande and l2.precommande_servie_le is null) end,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'sku', l.sku,
               'quantite', l.quantite, 'prix_unitaire_millimes', l.prix_unitaire_millimes,
               'total_ligne_millimes', l.total_ligne_millimes, 'lot', l.lot_nom, 'remise_lot_millimes', l.remise_lot_millimes,
               'precommande', l.precommande and l.precommande_servie_le is null,
               'image', coalesce(v.image_chemin,
                 (select i.chemin from public.produit_images i
                   where i.boutique_id = v.boutique_id and i.produit_id = v.produit_id
                   order by (i.variante_id is not distinct from v.id) desc, i.position, i.created_at
                   limit 1)))
             order by l.created_at, l.produit_nom)
      from public.commande_lignes l
      left join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
      where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb)
  )
  from public.commandes c
  join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
  left join public.gouvernorats g on g.code = c.livraison_gouvernorat
  where c.boutique_id = p_boutique_id
    and c.numero = p_numero
    and p_jeton ~ '^[0-9a-f]{64}$'
    and c.jeton_suivi_hash = sha256(convert_to(p_jeton, 'UTF8'));
$function$

;

create function public.commande_donner_email(p_boutique_id uuid, p_numero text, p_jeton text, p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('ok', false, 'raison', 'email');
  end if;
  select c.* into v_c from public.commandes c
    join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
   where c.boutique_id = p_boutique_id and c.numero = p_numero and p_jeton ~ '^[0-9a-f]{64}$'
     and c.jeton_suivi_hash = sha256(convert_to(p_jeton, 'UTF8'))
   for update of c;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if private.confirmation_commande(v_c) ->> 'courriel' <> 'a_donner' then
    return jsonb_build_object('ok', false, 'raison', 'deja');
  end if;
  update public.commandes set contact_email = v_email where boutique_id = p_boutique_id and id = v_c.id;
  -- La même pour ses prochaines commandes (« Mes informations ») ; seulement s'il a un compte ici.
  update public.clients cl set email = v_email
   where cl.boutique_id = p_boutique_id and cl.id = v_c.client_id and cl.user_id is not null and nullif(btrim(cl.email), '') is null;
  -- L'étape du moment, que la file avait laissée faute d'adresse.
  insert into public.courriels_commandes (boutique_id, commande_id, evenement)
  select p_boutique_id, v_c.id, e.evenement
    from (select case v_c.statut::text when 'recue' then 'recue' when 'a_arbitrer' then 'recue' when 'confirmee' then 'confirmee'
                                       when 'expediee' then 'expediee' when 'livree' then 'livree' end) e(evenement)
   where e.evenement is not null
  on conflict (commande_id, evenement) do update
     set etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null
   where public.courriels_commandes.etat <> 'fait';
  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.commande_donner_email(uuid, text, text, text) is
  'L''adresse où envoyer la confirmation d''une commande qui n''en a pas (client connecté par SMS), donnée sur la page de fin. Une seule fois. Réservée au serveur de la vitrine, qui tient le jeton.';
revoke execute on function public.commande_donner_email(uuid, text, text, text) from public, anon, authenticated;
grant  execute on function public.commande_donner_email(uuid, text, text, text) to service_role;

create function public.commandes_autre_compte(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from auth.users moi
      join public.commandes c on c.boutique_id = p_boutique_id and c.contact_telephone = private.telephone_tunisien(moi.phone)
      join public.clients cl on cl.boutique_id = c.boutique_id and cl.id = c.client_id
      join auth.users u on u.id = cl.user_id and u.email is not null
     where moi.id = auth.uid() and moi.phone_confirmed_at is not null and cl.user_id <> moi.id);
$$;
comment on function public.commandes_autre_compte(uuid) is
  'Le numéro que cette personne a prouvé par SMS a-t-il passé une commande depuis un compte ouvert par e-mail ? Oui ou non : ni laquelle, ni l''adresse.';
revoke execute on function public.commandes_autre_compte(uuid) from public, anon;
grant  execute on function public.commandes_autre_compte(uuid) to authenticated;
