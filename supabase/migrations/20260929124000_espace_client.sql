-- =====================================================================
-- SkanEcom · Migration : L'ESPACE CLIENT DE LA VITRINE
-- =====================================================================
-- « Mes commandes » ne montrait que des commandes : un acheteur ne pouvait
-- ni dire son nom, ni tenir ses adresses (demandé par Skander, 30/11 : « un
-- peu comme les boutiques en ligne »). Le carnet existait déjà (chaque
-- commande y range son adresse, le tunnel reprend la dernière) ; il lui
-- manquait des gestes, sûrs et vérifiés par la base :
--   · mon_profil : qui je suis ici (mon nom, mon numéro, mon e-mail de
--     contact, depuis quand, combien de commandes) et mon carnet ;
--   · modifier_mon_profil : mon nom, mon e-mail de contact (et mon numéro,
--     s'il n'est pas celui que le code SMS a prouvé) ;
--   · enregistrer_mon_adresse / supprimer_mon_adresse : ajouter, corriger,
--     retirer une adresse, choisir celle par défaut (dix au plus).
-- Une personne connectée sans fiche dans la boutique (jamais commandé) en
-- reçoit une à son premier geste : au numéro prouvé par SMS, sinon au numéro
-- qu'elle donne. Tout reste borné à SA fiche : auth.uid(), jamais un
-- identifiant passé en paramètre.
-- =====================================================================

-- Ma fiche dans la boutique : retrouvée, rattachée (une fiche sans compte au
-- numéro prouvé), ou créée au numéro donné.
create function private.mon_client(p_boutique_id uuid, p_telephone text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
  v_tel text;
  v_email text;
begin
  if v_uid is null then
    raise exception 'Connectez-vous d''abord.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  select c.id into v_id from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  if v_id is not null then
    return v_id;
  end if;
  perform public.rattacher_mon_client(p_boutique_id);
  select c.id into v_id from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  if v_id is not null then
    return v_id;
  end if;
  select case when u.phone_confirmed_at is not null then private.telephone_tunisien(u.phone) end,
         case when u.email_confirmed_at is not null then lower(u.email) end
    into v_tel, v_email
    from auth.users u where u.id = v_uid;
  v_tel := coalesce(v_tel, private.telephone_tunisien(p_telephone));
  if v_tel is null then
    raise exception 'Un numéro de téléphone tunisien est nécessaire : la boutique vous appelle pour confirmer.'
      using errcode = 'check_violation', hint = 'telephone';
  end if;
  insert into public.clients (boutique_id, user_id, telephone, email)
  values (p_boutique_id, v_uid, v_tel, v_email)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function private.mon_client(uuid, text) from public, anon, authenticated;

-- Ce que je vois de moi dans la boutique.
create function public.mon_profil(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_u   record;
  v_c   public.clients;
begin
  if v_uid is null then
    raise exception 'Connectez-vous d''abord.' using errcode = 'insufficient_privilege';
  end if;
  select u.phone, u.email, u.phone_confirmed_at is not null as par_sms into v_u from auth.users u where u.id = v_uid;
  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.user_id = v_uid;
  return jsonb_build_object(
    'connexion', case when v_u.par_sms then 'sms' else 'email' end,
    'identifiant', case when v_u.par_sms then private.telephone_tunisien(v_u.phone) else lower(v_u.email) end,
    'client', case when v_c.id is null then null else jsonb_build_object(
      'nom', v_c.nom, 'telephone', v_c.telephone, 'email', v_c.email,
      'nb_commandes', v_c.nb_commandes, 'depuis', v_c.created_at) end,
    'adresses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'nom_destinataire', a.nom_destinataire, 'telephone', a.telephone, 'ligne1', a.ligne1,
               'ligne2', a.ligne2, 'ville', a.ville, 'gouvernorat_code', a.gouvernorat_code,
               'gouvernorat', g.nom_fr, 'code_postal', a.code_postal, 'par_defaut', a.par_defaut)
             order by a.par_defaut desc, a.updated_at desc)
        from public.adresses a left join public.gouvernorats g on g.code = a.gouvernorat_code
       where a.boutique_id = p_boutique_id and a.client_id = v_c.id), '[]'::jsonb));
end;
$$;
revoke execute on function public.mon_profil(uuid) from public, anon;
grant  execute on function public.mon_profil(uuid) to authenticated;

-- Mon nom, mon e-mail de contact ; mon numéro, s'il n'est pas celui que le code SMS a prouvé.
create function public.modifier_mon_profil(p_boutique_id uuid, p_nom text, p_email text default null, p_telephone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_nom   text := nullif(btrim(coalesce(p_nom, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tel   text;
  v_sms   boolean;
begin
  if v_nom is not null and char_length(v_nom) not between 2 and 80 then
    raise exception 'Votre nom : entre 2 et 80 caractères.' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Cette adresse e-mail ne semble pas valide.' using errcode = 'check_violation', hint = 'email';
  end if;
  if nullif(btrim(coalesce(p_telephone, '')), '') is not null then
    v_tel := private.telephone_tunisien(p_telephone);
    if v_tel is null then
      raise exception 'Un numéro tunisien à 8 chiffres (par exemple 22 123 456).' using errcode = 'check_violation', hint = 'telephone';
    end if;
  end if;
  v_id := private.mon_client(p_boutique_id, v_tel);
  select u.phone_confirmed_at is not null into v_sms from auth.users u where u.id = auth.uid();
  update public.clients
     set nom = coalesce(v_nom, nom),
         email = v_email,
         -- Le numéro prouvé par SMS est l'identité du compte : il ne se change pas ici.
         telephone = case when v_sms or v_tel is null then telephone else v_tel end
   where boutique_id = p_boutique_id and id = v_id;
  return public.mon_profil(p_boutique_id);
end;
$$;
revoke execute on function public.modifier_mon_profil(uuid, text, text, text) from public, anon;
grant  execute on function public.modifier_mon_profil(uuid, text, text, text) to authenticated;

-- Ajouter (p_id nul) ou corriger une de mes adresses ; « par défaut » : celle que le tunnel propose.
create function public.enregistrer_mon_adresse(p_boutique_id uuid, p_id uuid, p_adresse jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_nom    text := nullif(btrim(coalesce(p_adresse ->> 'nom_destinataire', '')), '');
  v_tel    text := private.telephone_tunisien(p_adresse ->> 'telephone');
  v_l1     text := nullif(btrim(coalesce(p_adresse ->> 'ligne1', '')), '');
  v_l2     text := nullif(btrim(coalesce(p_adresse ->> 'ligne2', '')), '');
  v_ville  text := nullif(btrim(coalesce(p_adresse ->> 'ville', '')), '');
  v_gouv   text := nullif(btrim(coalesce(p_adresse ->> 'gouvernorat_code', '')), '');
  v_cp     text := nullif(btrim(coalesce(p_adresse ->> 'code_postal', '')), '');
  v_defaut boolean := coalesce((p_adresse ->> 'par_defaut')::boolean, false);
  v_id     uuid;
begin
  if v_nom is null or char_length(v_nom) not between 2 and 80 then
    raise exception 'Le nom du destinataire : entre 2 et 80 caractères.' using errcode = 'check_violation', hint = 'nom_destinataire';
  end if;
  if v_tel is null then
    raise exception 'Un numéro tunisien à 8 chiffres, pour le livreur.' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_l1 is null or char_length(v_l1) not between 3 and 160 then
    raise exception 'L''adresse : la rue et le numéro, l''immeuble, l''étage.' using errcode = 'check_violation', hint = 'ligne1';
  end if;
  if v_l2 is not null and char_length(v_l2) > 160 then
    raise exception 'Le complément d''adresse : 160 caractères au plus.' using errcode = 'check_violation', hint = 'ligne2';
  end if;
  if v_ville is null or char_length(v_ville) not between 2 and 80 then
    raise exception 'La ville, ou la délégation.' using errcode = 'check_violation', hint = 'ville';
  end if;
  if v_gouv is null or not exists (select 1 from public.gouvernorats g where g.code = v_gouv) then
    raise exception 'Choisissez le gouvernorat.' using errcode = 'check_violation', hint = 'gouvernorat_code';
  end if;
  if v_cp is not null and v_cp !~ '^[0-9]{4}$' then
    raise exception 'Le code postal : quatre chiffres.' using errcode = 'check_violation', hint = 'code_postal';
  end if;
  v_client := private.mon_client(p_boutique_id, v_tel);

  if p_id is null then
    if (select count(*) from public.adresses a where a.boutique_id = p_boutique_id and a.client_id = v_client) >= 10 then
      raise exception 'Dix adresses au plus : retirez-en une d''abord.' using errcode = 'check_violation', hint = 'limite';
    end if;
    -- La première adresse est celle par défaut.
    v_defaut := v_defaut or not exists (select 1 from public.adresses a where a.boutique_id = p_boutique_id and a.client_id = v_client);
    -- Une seule par défaut (index adresses_une_seule_par_defaut) : l'ancienne cède d'abord sa place.
    if v_defaut then
      update public.adresses set par_defaut = false where boutique_id = p_boutique_id and client_id = v_client and par_defaut;
    end if;
    insert into public.adresses (boutique_id, client_id, nom_destinataire, telephone, ligne1, ligne2, ville, gouvernorat_code, code_postal, par_defaut)
    values (p_boutique_id, v_client, v_nom, v_tel, v_l1, v_l2, v_ville, v_gouv, v_cp, v_defaut)
    returning id into v_id;
  else
    if v_defaut then
      update public.adresses set par_defaut = false
       where boutique_id = p_boutique_id and client_id = v_client and par_defaut and id <> p_id;
    end if;
    update public.adresses
       set nom_destinataire = v_nom, telephone = v_tel, ligne1 = v_l1, ligne2 = v_l2, ville = v_ville,
           gouvernorat_code = v_gouv, code_postal = v_cp, par_defaut = par_defaut or v_defaut, updated_at = now()
     where boutique_id = p_boutique_id and client_id = v_client and id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Adresse introuvable.' using errcode = 'no_data_found';
    end if;
  end if;
  return public.mon_profil(p_boutique_id);
end;
$$;
revoke execute on function public.enregistrer_mon_adresse(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.enregistrer_mon_adresse(uuid, uuid, jsonb) to authenticated;

-- Retirer une de mes adresses ; si c'était celle par défaut, la plus récente prend sa place.
create function public.supprimer_mon_adresse(p_boutique_id uuid, p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_client uuid;
  v_defaut boolean;
begin
  select c.id into v_client from public.clients c where c.boutique_id = p_boutique_id and c.user_id = auth.uid();
  if v_client is null then
    raise exception 'Adresse introuvable.' using errcode = 'no_data_found';
  end if;
  delete from public.adresses a
   where a.boutique_id = p_boutique_id and a.client_id = v_client and a.id = p_id
  returning a.par_defaut into v_defaut;
  if v_defaut is null then
    raise exception 'Adresse introuvable.' using errcode = 'no_data_found';
  end if;
  if v_defaut then
    update public.adresses set par_defaut = true
     where id = (select a.id from public.adresses a where a.boutique_id = p_boutique_id and a.client_id = v_client
                  order by a.updated_at desc limit 1);
  end if;
  return public.mon_profil(p_boutique_id);
end;
$$;
revoke execute on function public.supprimer_mon_adresse(uuid, uuid) from public, anon;
grant  execute on function public.supprimer_mon_adresse(uuid, uuid) to authenticated;
