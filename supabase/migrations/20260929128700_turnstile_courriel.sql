-- =====================================================================
-- TURNSTILE DEVANT LES CODES PAR E-MAIL — la même garde que pour les SMS.
--
-- Le code de connexion d'un client part de Supabase Auth, que n'importe qui
-- peut appeler avec la clé publique : un robot pouvait faire envoyer des
-- codes au nom d'une boutique, à qui il voulait, et épuiser la limite
-- d'envoi de tout le projet (les vrais clients n'entraient plus).
-- Quand la plateforme a ses clés Turnstile, la vitrine vérifie le visiteur
-- en annonçant l'adresse (/compte/code-email) ; le crochet des e-mails
-- (/crochets/courriel) refuse alors un code de connexion dont l'annonce n'a
-- pas été vérifiée. Sans clés : rien ne change.
-- La base ne garde qu'une empreinte de l'adresse, un quart d'heure.
-- =====================================================================

create table plateforme.courriel_annonces (
  -- L'empreinte de l'adresse (sha256, en minuscules) : jamais l'adresse.
  empreinte   text primary key check (empreinte ~ '^[0-9a-f]{64}$'),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  verifiee    boolean not null default false,
  le          timestamptz not null default now()
);
alter table plateforme.courriel_annonces enable row level security;
comment on table plateforme.courriel_annonces is
  'Les adresses annoncées par une vitrine juste avant de demander un code par e-mail (empreinte, un quart d''heure).';

create function private.empreinte_courriel(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when btrim(coalesce(p_email, '')) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(btrim(p_email)) <= 320
              then encode(sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex') end
$$;
revoke execute on function private.empreinte_courriel(text) from public, anon, authenticated;

create function public.vitrine_annoncer_courriel(p_boutique_id uuid, p_email text, p_verifiee boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_empreinte text := private.empreinte_courriel(p_email);
begin
  if v_empreinte is null or not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut <> 'fermee') then
    return;
  end if;
  insert into plateforme.courriel_annonces (empreinte, boutique_id, verifiee) values (v_empreinte, p_boutique_id, coalesce(p_verifiee, false))
  on conflict (empreinte) do update set boutique_id = excluded.boutique_id, verifiee = excluded.verifiee, le = now();
  delete from plateforme.courriel_annonces where le < now() - interval '15 minutes';
end;
$$;
revoke execute on function public.vitrine_annoncer_courriel(uuid, text, boolean) from public, anon, authenticated;
grant  execute on function public.vitrine_annoncer_courriel(uuid, text, boolean) to service_role;

/** L'annonce de cette adresse dans le quart d'heure ({ boutique, verifiee }, ou null) ; elle est consommée. */
create function public.console_annonce_du_courriel(p_email text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  with lue as (
    delete from plateforme.courriel_annonces a
     where a.empreinte = private.empreinte_courriel(p_email) and a.le >= now() - interval '15 minutes'
    returning a.boutique_id, a.verifiee
  )
  select jsonb_build_object('boutique', lue.boutique_id, 'verifiee', lue.verifiee) from lue
$$;
revoke execute on function public.console_annonce_du_courriel(text) from public, anon, authenticated;
grant  execute on function public.console_annonce_du_courriel(text) to service_role;
