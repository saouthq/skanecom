-- =====================================================================
-- SkanEcom — LE NUMÉRO QU'ON RECONNAÎT
-- (testeurs du 4/01 : mourad N061, console N083)
-- =====================================================================
--
-- Walid (Bâtiplus) a ouvert son compte pro sur la boutique, par e-mail. Au comptoir, on tape son
-- numéro : « Nouveau client », prix public, pas de paiement à 30 jours. Un compte ne se retrouve que
-- sur un numéro PROUVÉ par SMS (…_audit_donnees : sinon, déclarer le numéro d'un autre suffisait à
-- recevoir ses commandes dans son compte), et Walid n'a jamais eu de code SMS à taper.
--
--   · L'écran propose le compte (« C'est peut-être Walid, Bâtiplus SARL ? ») et l'équipe répond
--     « C'est lui » : une fois suffit, le numéro est reconnu pour la suite.
--   · Jamais d'office, même pour un compte pro validé : le numéro d'un faux professionnel n'est pas
--     prouvé non plus (l'attaque, pgTAP 216).
--   · Le numéro change, ou le compte s'en va : plus rien n'est reconnu.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

alter table public.clients add column numero_reconnu_le timestamptz;
comment on column public.clients.numero_reconnu_le is
  'Le jour où l''équipe a reconnu le numéro déclaré par ce compte (« C''est lui » à la saisie). Vide : seul un code SMS le prouve.';

create function private.numero_a_reconnaitre()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.numero_reconnu_le := null;
  return new;
end;
$$;
revoke execute on function private.numero_a_reconnaitre() from public, anon, authenticated, service_role;
create trigger clients_numero_a_reconnaitre before update of telephone, user_id on public.clients
  for each row when (old.telephone is distinct from new.telephone or old.user_id is distinct from new.user_id)
  execute function private.numero_a_reconnaitre();

create or replace function private.fiche_du_numero(p_boutique_id uuid, p_telephone text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
    from public.clients c
    left join auth.users u on u.id = c.user_id
   where c.boutique_id = p_boutique_id and c.telephone = p_telephone
     and (c.user_id is null or c.numero_reconnu_le is not null
          or (u.phone_confirmed_at is not null and private.telephone_tunisien(u.phone) = p_telephone))
   order by coalesce(u.phone_confirmed_at is not null and private.telephone_tunisien(u.phone) = p_telephone, false) desc,
            (c.user_id is not null) desc, c.created_at, c.id
   limit 1;
$$;
comment on function private.fiche_du_numero(uuid, text) is
  'La fiche client d''un numéro (normalisé) pour une saisie de l''équipe : celle du compte qui a prouvé ce numéro par SMS, puis d''un compte dont l''équipe a reconnu le numéro, sinon la plus ancienne fiche sans compte ; jamais celle d''un compte qui l''a seulement déclaré. Null : une fiche neuve est à créer.';

-- Les comptes qui déclarent ce numéro sans l'avoir prouvé ni que l'équipe l'ait reconnu : proposés, jamais choisis.
create function private.comptes_du_numero(p_boutique_id uuid, p_telephone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.v order by x.nb desc, x.cree), '[]'::jsonb) from (
    select c.nb_commandes as nb, c.created_at as cree,
           jsonb_build_object('id', c.id, 'nom', private.nom_du_client(c), 'raison_sociale', private.raison_du_client(c),
                              'email', coalesce(c.email, u.email), 'nb_commandes', c.nb_commandes, 'depuis', c.created_at,
                              'pro', exists (select 1 from public.comptes_pro cp where cp.boutique_id = c.boutique_id and cp.client_id = c.id and cp.statut = 'valide')) as v
      from public.clients c
      join auth.users u on u.id = c.user_id
     where c.boutique_id = p_boutique_id and c.telephone = p_telephone and c.numero_reconnu_le is null
       and not (u.phone_confirmed_at is not null and private.telephone_tunisien(u.phone) = p_telephone)
     order by c.nb_commandes desc, c.created_at limit 3) x;
$$;
comment on function private.comptes_du_numero(uuid, text) is
  'Les comptes clients qui ont déclaré ce numéro sans code SMS et que l''équipe n''a pas reconnus : la saisie les propose (« C''est lui »).';
revoke execute on function private.comptes_du_numero(uuid, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_saisie_client(uuid, text)',
  $a$    return jsonb_build_object('telephone', v_tel, 'connu', false);$a$,
  $b$    return jsonb_build_object('telephone', v_tel, 'connu', false, 'peut_etre', private.comptes_du_numero(p_boutique_id, v_tel));$b$,
  $a$    'compte', v_client.user_id is not null,$a$,
  $b$    'compte', v_client.user_id is not null,
    -- (une fiche sans compte : le même numéro a peut-être aussi ouvert un compte)
    'peut_etre', case when v_client.user_id is null then private.comptes_du_numero(p_boutique_id, v_tel) else '[]'::jsonb end,$b$);

create function public.gestion_reconnaitre_client(p_boutique_id uuid, p_client_id uuid, p_telephone text, p_reconnu boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.clients;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.id = p_client_id for update;
  if v_c.id is null then
    raise exception 'Client introuvable' using errcode = 'no_data_found', hint = 'client';
  end if;
  if v_c.user_id is null or v_c.telephone is distinct from private.telephone_tunisien(p_telephone) then
    raise exception 'Ce compte a changé de numéro entre-temps : retapez le numéro du client' using errcode = 'check_violation', hint = 'change';
  end if;
  if (v_c.numero_reconnu_le is not null) = coalesce(p_reconnu, true) then return; end if;
  update public.clients c set numero_reconnu_le = case when coalesce(p_reconnu, true) then now() end
   where c.boutique_id = p_boutique_id and c.id = v_c.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'client.numero_reconnu', coalesce(private.nom_du_client(v_c), v_c.telephone),
    jsonb_build_object('reconnu', v_c.numero_reconnu_le is not null), jsonb_build_object('reconnu', coalesce(p_reconnu, true)));
end;
$$;
comment on function public.gestion_reconnaitre_client(uuid, uuid, text, boolean) is
  '« C''est lui » : l''équipe reconnaît le numéro déclaré par un compte ; la saisie le retrouve ensuite (prix pro, échéance, avoirs). Faux : on revient dessus.';
revoke execute on function public.gestion_reconnaitre_client(uuid, uuid, text, boolean) from public, anon;
grant  execute on function public.gestion_reconnaitre_client(uuid, uuid, text, boolean) to authenticated;
