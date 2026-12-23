-- =====================================================================
-- SkanEcom · les comptes professionnels, de la demande à la réponse
-- (testeurs du 23/12 : N031, N033)
-- =====================================================================
-- Bâtiplus demande un compte pro avec le matricule « 7654321 » : accepté sans
-- remarque, puis refusé à la commande (« sept chiffres et une lettre »). La
-- demande vérifie désormais la même chose que la facture
-- (public.facturation_lisible) ; il reste facultatif, et une demande déjà
-- envoyée ne bouge pas.
--
-- Validé une minute après, Bâtiplus l'a découvert en voyant les prix changer.
-- Le client reçoit maintenant la réponse, par les moyens que la boutique a
-- choisis pour ses commandes (commande.courriels_client, et le SMS de
-- commande.messages_client) : public.compte_pro_reponse dit au serveur à qui
-- et par où. Rien d'allumé : rien ne part, et l'écran le dit à l'équipe.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.demander_compte_pro(p_boutique_id uuid, p_raison_sociale text, p_matricule_fiscal text DEFAULT NULL::text, p_metier text DEFAULT NULL::text, p_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid       uuid := auth.uid();
  v_raison    text := nullif(btrim(regexp_replace(coalesce(p_raison_sociale, ''), '\s+', ' ', 'g')), '');
  v_matricule text := nullif(upper(regexp_replace(coalesce(p_matricule_fiscal, ''), '\s+', '', 'g')), '');
  v_metier    text := nullif(btrim(coalesce(p_metier, '')), '');
  v_message   text := nullif(btrim(coalesce(p_message, '')), '');
  v_tel       text;
  v_client    public.clients;
  v_avant     text;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour demander un compte professionnel'
      using errcode = 'insufficient_privilege', hint = 'compte';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active')
     or not private.comptes_pro_actif(p_boutique_id) then
    raise exception 'Cette boutique n''ouvre pas de compte professionnel en ligne' using errcode = 'check_violation', hint = 'module';
  end if;
  if v_raison is null or char_length(v_raison) not between 2 and 120 then
    raise exception 'Indiquez le nom de votre entreprise (2 à 120 caractères)' using errcode = 'check_violation', hint = 'raison_sociale';
  end if;
  -- La même règle que la facture (public.facturation_lisible) : sept ou huit chiffres, la lettre de contrôle, le reste.
  if v_matricule is not null
     and (char_length(v_matricule) > 30 or regexp_replace(v_matricule, '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z][A-Z0-9]{0,8}$') then
    raise exception 'Le matricule fiscal : sept chiffres et une lettre, puis le reste (par exemple 1234567A/M/000). Laissez vide si vous ne l''avez pas sous la main.'
      using errcode = 'check_violation', hint = 'matricule';
  end if;
  if char_length(coalesce(v_metier, '')) > 80 then
    raise exception 'Métier trop long (80 caractères au plus)' using errcode = 'check_violation', hint = 'metier';
  end if;
  if char_length(coalesce(v_message, '')) > 500 then
    raise exception 'Message trop long (500 caractères au plus)' using errcode = 'check_violation', hint = 'message';
  end if;

  -- La fiche client du compte : créée si le client n'a encore rien commandé.
  -- Un compte ouvert par e-mail n'a pas de numéro : il le donne d'abord
  -- (public.renseigner_telephone).
  v_tel := private.telephone_tunisien((select u.phone from auth.users u where u.id = v_uid));
  select * into v_client from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  if not found then
    if v_tel is null then
      raise exception 'Indiquez votre numéro de téléphone : la boutique vous rappelle sur ce numéro'
        using errcode = 'check_violation', hint = 'telephone';
    end if;
    insert into public.clients (boutique_id, user_id, telephone) values (p_boutique_id, v_uid, v_tel)
    returning * into v_client;
  end if;
  if v_client.niveau_risque = 'bloque' then
    raise exception 'Ce compte ne peut pas faire de demande en ligne : contactez la boutique'
      using errcode = 'insufficient_privilege', hint = 'bloque';
  end if;

  select cp.statut into v_avant from public.comptes_pro cp
   where cp.boutique_id = p_boutique_id and cp.client_id = v_client.id for update;
  if v_avant = 'valide' then
    raise exception 'Votre compte professionnel est déjà ouvert' using errcode = 'check_violation', hint = 'deja';
  end if;

  -- Une demande en attente se complète ; après un refus ou un retrait, on
  -- redemande (la boutique tranche de nouveau).
  insert into public.comptes_pro as cp (boutique_id, client_id, raison_sociale, matricule_fiscal, metier, message)
  values (p_boutique_id, v_client.id, v_raison, v_matricule, v_metier, v_message)
  on conflict (boutique_id, client_id) do update
    set statut = 'demande', raison_sociale = excluded.raison_sociale, matricule_fiscal = excluded.matricule_fiscal,
        metier = excluded.metier, message = excluded.message,
        motif = null, decide_le = null, decide_par = null,
        demande_le = case when cp.statut = 'demande' then cp.demande_le else now() end;

  return public.mon_compte_pro(p_boutique_id);
end;
$function$;

create function public.compte_pro_reponse(p_boutique_id uuid, p_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'statut', cp.statut, 'raison_sociale', cp.raison_sociale,
           'motif', case when cp.statut = 'refuse' then cp.motif end,
           'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom),
           'email', case when coalesce((private.reglage(p_boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false)
                         then coalesce(nullif(btrim(u.email), ''), nullif(btrim(cl.email), '')) end,
           'telephone', case when private.reglage(p_boutique_id, 'commande.messages_client') #>> '{}' = 'sms' then cl.telephone end)
    from public.comptes_pro cp
    join public.clients cl on cl.boutique_id = cp.boutique_id and cl.id = cp.client_id
    join plateforme.boutiques b on b.id = cp.boutique_id and b.statut = 'active'
    left join auth.users u on u.id = cl.user_id
   where cp.boutique_id = p_boutique_id and cp.client_id = p_client_id and cp.statut in ('valide', 'refuse');
$$;
comment on function public.compte_pro_reponse(uuid, uuid) is
  'La réponse à une demande de compte professionnel, et par où la dire au client : son e-mail si la boutique écrit à ses clients (commande.courriels_client), son numéro si elle leur envoie des SMS (commande.messages_client). Réservée au serveur.';
revoke execute on function public.compte_pro_reponse(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.compte_pro_reponse(uuid, uuid) to service_role;
