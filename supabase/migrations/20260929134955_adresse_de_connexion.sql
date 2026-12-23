-- =====================================================================
-- CHANGER SON ADRESSE DE CONNEXION (alpha, console N063)
-- =====================================================================
-- Un commerçant ne pouvait pas changer l'adresse e-mail avec laquelle il se
-- connecte, et SkanEcom non plus : il fallait inviter la nouvelle adresse
-- comme propriétaire, retirer l'ancienne, et refaire à la main la fiche du
-- client, le nom et la double authentification.
--
-- Depuis « Mon compte » : la nouvelle adresse et le mot de passe actuel, puis
-- DEUX confirmations, un lien dans chaque boîte. L'ancienne autorise (un
-- voleur du mot de passe ne déménage pas le compte), la nouvelle prouve
-- qu'elle existe. Rien ne change avant que les deux aient répondu.
--
--   * les liens valent 24 heures ; la base n'en garde que l'empreinte ;
--   * cinq demandes par jour, une seule en cours (la nouvelle annule l'autre) ;
--   * une adresse qui a déjà un compte : l'écran ne le dit pas à qui demande
--     (comme à l'invitation, audit du 07/12), elle l'apprend dans sa boîte, et
--     la demande n'aboutira jamais ;
--   * le changement lui-même passe par GoTrue (l'application l'appelle quand
--     les deux ont confirmé), puis la base met à jour la fiche du client qui
--     portait l'ancienne adresse, et trace dans chaque boutique de la personne.
-- =====================================================================

create table plateforme.changements_adresse (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  ancienne            text not null,
  nouvelle            text not null,
  -- (SHA-256 du jeton de chaque lien, en hexadécimal)
  empreinte_ancienne  text not null unique check (empreinte_ancienne ~ '^[0-9a-f]{64}$'),
  empreinte_nouvelle  text not null unique check (empreinte_nouvelle ~ '^[0-9a-f]{64}$'),
  -- La nouvelle adresse a déjà un compte : cette demande ne peut pas aboutir.
  prise               boolean not null default false,
  demande_le          timestamptz not null default now(),
  expire_le           timestamptz not null default now() + interval '24 hours',
  ancienne_le         timestamptz,
  nouvelle_le         timestamptz,
  termine_le          timestamptz,
  annule_le           timestamptz
);
comment on table plateforme.changements_adresse is
  'Les demandes de changement d''adresse de connexion : une par ligne, close quand les deux adresses ont confirmé, ou annulée, ou périmée.';
create index changements_adresse_user_idx on plateforme.changements_adresse (user_id, demande_le desc);
create unique index changements_adresse_une_en_cours on plateforme.changements_adresse (user_id) where termine_le is null and annule_le is null;
alter table plateforme.changements_adresse enable row level security;

-- Demander : l'application a vérifié la session et le mot de passe, et tiré les deux jetons.
create function public.compte_adresse_demander(p_user_id uuid, p_nouvelle text, p_empreinte_ancienne text, p_empreinte_nouvelle text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nouvelle text := private.adresse_lisible(p_nouvelle);
  v_ancienne text;
  v_demo     boolean;
  v_prise    boolean;
begin
  select lower(u.email), coalesce(u.raw_app_meta_data ->> 'demonstration', '') = 'true' into v_ancienne, v_demo
    from auth.users u where u.id = p_user_id for update;
  if v_ancienne is null then
    raise exception 'Compte introuvable' using errcode = 'no_data_found';
  end if;
  if v_demo then
    raise exception 'Un compte de démonstration sert à tous les visiteurs : son adresse ne change pas' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_nouvelle is null then
    raise exception 'Écrivez la nouvelle adresse' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_nouvelle = v_ancienne then
    raise exception 'C''est déjà l''adresse de votre compte' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if (select count(*) from plateforme.changements_adresse c where c.user_id = p_user_id and c.demande_le > now() - interval '24 hours') >= 5 then
    raise exception 'Cinq demandes déjà ces dernières 24 heures : réessayez demain' using errcode = 'check_violation', hint = 'adresse';
  end if;
  v_prise := exists (select 1 from auth.users u where lower(u.email) = v_nouvelle);
  update plateforme.changements_adresse c set annule_le = now() where c.user_id = p_user_id and c.termine_le is null and c.annule_le is null;
  insert into plateforme.changements_adresse (user_id, ancienne, nouvelle, empreinte_ancienne, empreinte_nouvelle, prise)
  values (p_user_id, v_ancienne, v_nouvelle, p_empreinte_ancienne, p_empreinte_nouvelle, v_prise);
  return jsonb_build_object('ancienne', v_ancienne, 'nouvelle', v_nouvelle, 'prise', v_prise);
end;
$$;

-- La demande en cours, pour « Mon compte ».
create function public.compte_adresse_en_cours(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('nouvelle', c.nouvelle, 'ancienne_ok', c.ancienne_le is not null, 'nouvelle_ok', c.nouvelle_le is not null, 'expire_le', c.expire_le)
    from plateforme.changements_adresse c
   where c.user_id = p_user_id and c.termine_le is null and c.annule_le is null and c.expire_le > now()
$$;

create function public.compte_adresse_annuler(p_user_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with fait as (
    update plateforme.changements_adresse c set annule_le = now()
     where c.user_id = p_user_id and c.termine_le is null and c.annule_le is null returning 1)
  select exists (select 1 from fait)
$$;

-- Ce que dit un lien, avant d'y répondre (l'ouvrir ne confirme rien : les messageries visitent les liens).
create function public.compte_adresse_lien(p_empreinte text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'cote', case when c.empreinte_ancienne = p_empreinte then 'ancienne' else 'nouvelle' end,
           'ancienne', c.ancienne, 'nouvelle', c.nouvelle,
           'ancienne_ok', c.ancienne_le is not null, 'nouvelle_ok', c.nouvelle_le is not null,
           'etat', case when c.termine_le is not null then 'fait' when c.annule_le is not null then 'annule'
                        when c.expire_le <= now() then 'perime' else 'en_cours' end)
    from plateforme.changements_adresse c
   where p_empreinte in (c.empreinte_ancienne, c.empreinte_nouvelle)
$$;

-- Répondre au lien. « complet » : les deux ont confirmé, l'application change l'adresse chez GoTrue.
create function public.compte_adresse_confirmer(p_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c plateforme.changements_adresse;
begin
  select * into c from plateforme.changements_adresse x
   where p_empreinte in (x.empreinte_ancienne, x.empreinte_nouvelle)
     and x.termine_le is null and x.annule_le is null and x.expire_le > now()
   for update;
  if c.id is null or (c.prise and p_empreinte = c.empreinte_nouvelle) then
    raise exception 'Ce lien ne marche plus' using errcode = 'check_violation', hint = 'lien';
  end if;
  update plateforme.changements_adresse x
     set ancienne_le = case when x.empreinte_ancienne = p_empreinte then coalesce(x.ancienne_le, now()) else x.ancienne_le end,
         nouvelle_le = case when x.empreinte_nouvelle = p_empreinte then coalesce(x.nouvelle_le, now()) else x.nouvelle_le end
   where x.id = c.id
   returning * into c;
  return jsonb_build_object('id', c.id, 'user_id', c.user_id, 'ancienne', c.ancienne, 'nouvelle', c.nouvelle,
    'complet', c.ancienne_le is not null and c.nouvelle_le is not null and not c.prise);
end;
$$;

-- Une fois l'adresse changée chez GoTrue : la fiche du client suit, et le journal de chaque boutique le dit.
create function public.compte_adresse_terminer(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c          plateforme.changements_adresse;
  v_boutique uuid;
  v_vu       boolean := false;
begin
  select * into c from plateforme.changements_adresse x where x.id = p_id and x.termine_le is null for update;
  if c.id is null then
    return;
  end if;
  if c.ancienne_le is null or c.nouvelle_le is null
     or not exists (select 1 from auth.users u where u.id = c.user_id and lower(u.email) = c.nouvelle) then
    raise exception 'L''adresse de ce compte n''a pas changé' using errcode = 'check_violation';
  end if;
  update plateforme.changements_adresse x set termine_le = now() where x.id = c.id;
  for v_boutique in select m.boutique_id from plateforme.membres m where m.user_id = c.user_id and m.actif loop
    update plateforme.contacts_boutiques f set email = c.nouvelle where f.boutique_id = v_boutique and lower(f.email) = c.ancienne;
    perform private.console_trace(c.user_id, v_boutique, 'compte.adresse', c.nouvelle,
      jsonb_build_object('email', c.ancienne), jsonb_build_object('email', c.nouvelle));
    v_vu := true;
  end loop;
  if not v_vu then
    perform private.console_trace(c.user_id, null, 'compte.adresse', c.nouvelle,
      jsonb_build_object('email', c.ancienne), jsonb_build_object('email', c.nouvelle));
  end if;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['compte_adresse_demander(uuid, text, text, text)', 'compte_adresse_en_cours(uuid)', 'compte_adresse_annuler(uuid)',
                           'compte_adresse_lien(text)', 'compte_adresse_confirmer(text)', 'compte_adresse_terminer(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end;
$$;
