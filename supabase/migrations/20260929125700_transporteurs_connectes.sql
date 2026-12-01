-- ============================================================================
-- LES TRANSPORTEURS CONNECTÉS — préparés, coupés par défaut
--
-- Aujourd'hui la boutique écrit à la main le transporteur et le numéro de
-- suivi. Demain, avec son compte chez un transporteur (First Delivery,
-- Intigo, Aramex…), le backoffice crée le colis chez lui d'un geste et
-- relève son numéro de suivi. Comme Konnect : chaque boutique branche SON
-- compte, la clé est chiffrée par l'application, la base ne garde que le
-- chiffré et ses quatre derniers caractères.
--
-- Prêt aujourd'hui : le cadre (un adaptateur par transporteur, côté
-- application) et le transporteur « simulation », sans clé, qui crée des
-- colis fictifs (numéro SIM-…) pour essayer le geste de bout en bout. Les
-- vrais adaptateurs attendent la documentation et une clé de chaque
-- transporteur : branchés, ils le disent au lieu d'inventer.
-- ============================================================================

create table plateforme.transporteurs_comptes (
  boutique_id  uuid primary key references plateforme.boutiques (id) on delete cascade,
  transporteur text not null check (transporteur in ('simulation', 'first_delivery', 'intigo', 'aramex')),
  cle_chiffree text check (cle_chiffree is null or char_length(cle_chiffree) between 20 and 2000),
  cle_fin      text check (cle_fin is null or char_length(cle_fin) between 1 and 4),
  mode         text not null default 'essai' check (mode in ('essai', 'reel')),
  branche_le   timestamptz not null default now(),
  branche_par  uuid references auth.users (id) on delete set null,
  constraint transporteurs_comptes_cle check (transporteur = 'simulation' or cle_chiffree is not null)
);
alter table plateforme.transporteurs_comptes enable row level security;
comment on table plateforme.transporteurs_comptes is
  'Le compte d''une boutique chez un transporteur (création des colis, suivi) : clé chiffrée, essai ou réel.';

-- Le colis créé chez le transporteur, pour chaque commande.
alter table public.commandes
  add column colis_reference text check (colis_reference is null or char_length(colis_reference) <= 80),
  add column colis_etiquette text check (colis_etiquette is null or colis_etiquette ~ '^https?://');
comment on column public.commandes.colis_reference is 'La référence du colis chez le transporteur connecté (plateforme.transporteurs_comptes).';

-- L'état, pour l'écran Réglages → Livraison (propriétaire, administrateur).
create function public.gestion_transporteur(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return (select jsonb_build_object('transporteur', t.transporteur, 'cle_fin', t.cle_fin, 'mode', t.mode, 'branche_le', t.branche_le)
            from plateforme.transporteurs_comptes t where t.boutique_id = p_boutique_id);
end;
$$;

-- Ce que l'écran d'une commande sait : un transporteur est branché (lequel) — pour toute l'équipe qui expédie.
create function public.gestion_transporteur_branche(p_boutique_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return (select t.transporteur from plateforme.transporteurs_comptes t where t.boutique_id = p_boutique_id);
end;
$$;

create function public.gestion_transporteur_retirer(p_boutique_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  delete from plateforme.transporteurs_comptes where boutique_id = p_boutique_id;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'transporteur.retirer', null, null, null);
  end if;
  return v_n > 0;
end;
$$;

-- Brancher (l'application a chiffré la clé ; la base redit le rôle).
create function public.transporteur_brancher(p_boutique_id uuid, p_user uuid, p_transporteur text, p_cle_chiffree text, p_cle_fin text, p_mode text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from plateforme.membres m
                  where m.boutique_id = p_boutique_id and m.user_id = p_user and m.actif and m.role in ('proprietaire', 'admin')) then
    raise exception 'Seuls le propriétaire et les administrateurs branchent un transporteur' using errcode = '42501';
  end if;
  insert into plateforme.transporteurs_comptes (boutique_id, transporteur, cle_chiffree, cle_fin, mode, branche_par)
  values (p_boutique_id, p_transporteur, p_cle_chiffree, nullif(left(coalesce(p_cle_fin, ''), 4), ''), coalesce(p_mode, 'essai'), p_user)
  on conflict (boutique_id) do update
    set transporteur = excluded.transporteur, cle_chiffree = excluded.cle_chiffree, cle_fin = excluded.cle_fin,
        mode = excluded.mode, branche_le = now(), branche_par = p_user;
  perform private.console_trace(p_user, p_boutique_id, 'transporteur.brancher', null, null,
    jsonb_build_object('transporteur', p_transporteur, 'mode', p_mode));
end;
$$;

-- La clé chiffrée, pour l'application seule (clé de service).
create function public.transporteur_compte(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('transporteur', t.transporteur, 'cle_chiffree', t.cle_chiffree, 'mode', t.mode)
    from plateforme.transporteurs_comptes t where t.boutique_id = p_boutique_id;
$$;

-- Le colis créé : sa référence, son étiquette, et le transporteur et le suivi de la commande.
create function public.gestion_noter_colis(p_boutique_id uuid, p_numero text, p_transporteur text, p_reference text, p_suivi text, p_etiquette text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  update public.commandes c
     set colis_reference = left(p_reference, 80),
         colis_etiquette = case when p_etiquette ~ '^https?://' then p_etiquette end,
         transporteur = coalesce(nullif(btrim(p_transporteur), ''), c.transporteur),
         numero_suivi = coalesce(nullif(btrim(p_suivi), ''), c.numero_suivi)
   where c.boutique_id = p_boutique_id and c.numero = p_numero and c.statut = 'confirmee';
  if not found then
    raise exception 'Cette commande n''est plus à préparer' using errcode = 'check_violation', hint = 'etat';
  end if;
end;
$$;

revoke execute on function public.gestion_transporteur(uuid), public.gestion_transporteur_branche(uuid),
  public.gestion_transporteur_retirer(uuid), public.gestion_noter_colis(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.gestion_transporteur(uuid), public.gestion_transporteur_branche(uuid),
  public.gestion_transporteur_retirer(uuid), public.gestion_noter_colis(uuid, text, text, text, text, text) to authenticated;
revoke execute on function public.transporteur_brancher(uuid, uuid, text, text, text, text), public.transporteur_compte(uuid)
  from public, anon, authenticated;
grant execute on function public.transporteur_brancher(uuid, uuid, text, text, text, text), public.transporteur_compte(uuid) to service_role;
