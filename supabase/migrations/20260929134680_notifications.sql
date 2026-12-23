-- =====================================================================
-- Être prévenu sur son téléphone, l'application fermée
--
-- Alpha, 23/12 (Nadia, N052) : « Je vends entre deux clientes. Il faut que
-- j'ouvre le backoffice pour savoir qu'on m'a commandé. » L'e-mail existe
-- (commande.courriel_equipe) ; une notification, celle qui fait sonner le
-- téléphone, n'existait pas.
--
--   · chacun l'allume pour lui, appareil par appareil (« Mon compte ») :
--     rien ne part tant qu'une personne ne l'a pas demandé ;
--   · une commande passée sur la vitrine, une commande annulée par le client,
--     une demande de contact, de service après-vente, de devis, de compte
--     professionnel : à ceux dont c'est le travail, et, pour qui ne
--     travaille que dans un magasin, seulement ses commandes ;
--   · la base met l'événement en file, le serveur l'envoie (src/lib/push.ts :
--     Web Push chiffré, RFC 8291) au service du navigateur, qui le remet à
--     l'appareil ; un appareil qui n'existe plus s'efface tout seul ;
--   · passé une heure, une notification n'a plus de sens : elle est laissée.
--
-- Rien de personnel n'y paraît (un téléphone verrouillé se lit par-dessus
-- l'épaule) : un numéro, un montant, un gouvernorat ; ni nom, ni téléphone.
-- =====================================================================

-- La paire de clés de la plateforme (VAPID) : le serveur la crée une fois ; perdue, chaque appareil devrait redire oui.
create table private.cles_push (
  seule     boolean primary key default true check (seule),
  publique  text not null check (publique ~ '^[A-Za-z0-9_-]{87}$'),
  privee    text not null check (privee ~ '^[A-Za-z0-9_-]{43}$'),
  creee_le  timestamptz not null default now()
);
revoke all on private.cles_push from public, anon, authenticated;

-- La paire gardée ; sans elle, celle qu'on propose devient la bonne (deux serveurs en même temps : la première).
create function public.push_cles(p_publique text default null, p_privee text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_publique is not null and p_privee is not null then
    insert into private.cles_push (publique, privee) values (p_publique, p_privee) on conflict (seule) do nothing;
  end if;
  return (select jsonb_build_object('publique', c.publique, 'privee', c.privee) from private.cles_push c);
end;
$$;
revoke all on function public.push_cles(text, text) from public, anon, authenticated;
grant execute on function public.push_cles(text, text) to service_role;

-- Les services d'envoi des navigateurs, et eux seuls : le serveur écrit à cette adresse.
create function private.adresse_push(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(char_length(p_endpoint) <= 1000 and p_endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]]+$', false)
$$;
revoke all on function private.adresse_push(text) from public, anon, authenticated;

create table plateforme.appareils (
  id          uuid primary key default gen_random_uuid(),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null check (private.adresse_push(endpoint)),
  p256dh      text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth        text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  -- « iPhone », « Chrome sur Windows » : pour le reconnaître dans la liste.
  nom         text not null default 'Appareil' check (char_length(nom) between 1 and 60),
  cree_le     timestamptz not null default now(),
  unique (boutique_id, user_id, endpoint)
);
create index appareils_user_idx on plateforme.appareils (user_id);
create index appareils_endpoint_idx on plateforme.appareils (endpoint);
alter table plateforme.appareils enable row level security;
revoke all on plateforme.appareils from public, anon, authenticated;

-- À qui l'événement parle : ceux qui le traitent.
create function private.roles_prevenus(p_genre text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_genre
    when 'commande'   then '{proprietaire,admin,confirmateur,vendeur}'::text[]
    when 'annulation' then '{proprietaire,admin,confirmateur,vendeur}'::text[]
    when 'contact'    then '{proprietaire,admin,confirmateur}'::text[]
    when 'sav'        then '{proprietaire,admin,confirmateur,preparateur}'::text[]
    when 'devis'      then '{proprietaire,admin}'::text[]
    when 'compte_pro' then '{proprietaire,admin}'::text[]
  end
$$;
revoke all on function private.roles_prevenus(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- « Mon compte » : ses appareils, à soi seul
-- ---------------------------------------------------------------------
-- Membre pour de vrai : un accès support de SkanEcom ne s'abonne pas aux commandes d'une boutique.
create function private.membre_vrai(p_boutique_id uuid)
returns plateforme.membres
language sql
stable
security definer
set search_path = ''
as $$
  select m.* from plateforme.membres m
   where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif and private.session_membre_suffisante()
$$;
revoke all on function private.membre_vrai(uuid) from public, anon, authenticated;

create function public.gestion_mes_appareils(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m plateforme.membres := private.membre_vrai(p_boutique_id);
begin
  if v_m.user_id is null then return null; end if;
  return jsonb_build_object(
    -- Ce dont son rôle est prévenu ; vide : rien (la lecture, la comptabilité).
    'genres', (select coalesce(jsonb_agg(g order by n), '[]'::jsonb)
                 from unnest('{commande,annulation,contact,sav,devis,compte_pro}'::text[]) with ordinality as x(g, n)
                where v_m.role::text = any (private.roles_prevenus(g))
                  and case g when 'sav' then private.sav_actif(p_boutique_id) when 'devis' then private.devis_actif(p_boutique_id)
                             when 'compte_pro' then private.comptes_pro_actif(p_boutique_id) else true end),
    'appareils', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nom', a.nom, 'cree_le', a.cree_le,
                           -- De quoi reconnaître celui-ci, sans rendre son adresse d'envoi.
                           'empreinte', encode(sha256(convert_to(a.endpoint, 'UTF8')), 'hex')) order by a.cree_le), '[]'::jsonb)
                    from plateforme.appareils a where a.boutique_id = p_boutique_id and a.user_id = v_m.user_id));
end;
$$;

create function public.gestion_prevenir_appareil(p_boutique_id uuid, p_endpoint text, p_p256dh text, p_auth text, p_nom text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m  plateforme.membres := private.membre_vrai(p_boutique_id);
  v_id uuid;
begin
  if v_m.user_id is null then
    raise exception 'Réservé à l''équipe de la boutique' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  if not private.adresse_push(p_endpoint) or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth !~ '^[A-Za-z0-9_-]{22}$'
     or p_p256dh is null or p_auth is null then
    raise exception 'Cet appareil ne sait pas recevoir de notification' using errcode = 'check_violation', hint = 'appareil';
  end if;
  -- Un téléphone prêté : il prévient celui qui s'en sert maintenant, plus celui d'avant.
  delete from plateforme.appareils a where a.endpoint = p_endpoint and a.user_id <> v_m.user_id;
  insert into plateforme.appareils as a (boutique_id, user_id, endpoint, p256dh, auth, nom)
  values (p_boutique_id, v_m.user_id, p_endpoint, p_p256dh, p_auth, coalesce(nullif(left(btrim(p_nom), 60), ''), 'Appareil'))
  on conflict (boutique_id, user_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, nom = excluded.nom
  returning a.id into v_id;
  -- Dix appareils au plus par personne et par boutique : les plus anciens s'effacent.
  delete from plateforme.appareils a
   where a.boutique_id = p_boutique_id and a.user_id = v_m.user_id
     and a.id not in (select x.id from plateforme.appareils x where x.boutique_id = p_boutique_id and x.user_id = v_m.user_id
                       order by (x.id = v_id) desc, x.cree_le desc limit 10);
  return v_id;
end;
$$;

create function public.gestion_oublier_appareil(p_boutique_id uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from plateforme.appareils a where a.boutique_id = p_boutique_id and a.id = p_id and a.user_id = auth.uid();
  return found;
end;
$$;

revoke all on function public.gestion_mes_appareils(uuid), public.gestion_prevenir_appareil(uuid, text, text, text, text),
  public.gestion_oublier_appareil(uuid, uuid) from public, anon;
grant execute on function public.gestion_mes_appareils(uuid), public.gestion_prevenir_appareil(uuid, text, text, text, text),
  public.gestion_oublier_appareil(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- La file
-- ---------------------------------------------------------------------
create table plateforme.notifications (
  id             bigint generated always as identity primary key,
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  genre          text not null check (genre in ('commande', 'annulation', 'contact', 'sav', 'devis', 'compte_pro', 'essai')),
  -- L'objet, relu au moment d'écrire : public.commandes, demandes_contact, sav_demandes, devis, comptes_pro (.id) ; un essai : l'appareil.
  cible          uuid not null,
  etat           text not null default 'a_envoyer' check (etat in ('a_envoyer', 'fait', 'refuse', 'sans_objet')),
  essais         integer not null default 0 check (essais >= 0),
  prochain_essai timestamptz not null default now(),
  cree_le        timestamptz not null default now(),
  fait_le        timestamptz
);
create index notifications_file_idx on plateforme.notifications (prochain_essai) where etat = 'a_envoyer';
create index notifications_boutique_idx on plateforme.notifications (boutique_id, cree_le);
alter table plateforme.notifications enable row level security;
revoke all on plateforme.notifications from public, anon, authenticated;

create function private.notifie_equipe()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Personne n'a demandé à être prévenu : rien à écrire.
  if exists (select 1 from plateforme.appareils a where a.boutique_id = new.boutique_id) then
    insert into plateforme.notifications (boutique_id, genre, cible) values (new.boutique_id, tg_argv[0], new.id);
  end if;
  return null;
end;
$$;
revoke all on function private.notifie_equipe() from public, anon, authenticated;

create trigger commandes_notifie after insert on public.commandes
  for each row when (new.origine = 'vitrine') execute function private.notifie_equipe('commande');
create trigger commandes_notifie_annulation after update of statut on public.commandes
  for each row when (new.statut = 'annulee' and old.statut in ('recue', 'a_arbitrer') and new.motif_annulation = 'Annulée par le client, depuis son compte')
  execute function private.notifie_equipe('annulation');
create trigger demandes_contact_notifie after insert on public.demandes_contact
  for each row execute function private.notifie_equipe('contact');
create trigger sav_demandes_notifie after insert on public.sav_demandes
  for each row execute function private.notifie_equipe('sav');
create trigger devis_notifie after insert on public.devis
  for each row when (new.statut = 'demande') execute function private.notifie_equipe('devis');
create trigger comptes_pro_notifie after insert on public.comptes_pro
  for each row when (new.statut = 'demande') execute function private.notifie_equipe('compte_pro');

-- Un essai, sur un de ses appareils : une fois par demi-minute.
create function public.gestion_essayer_appareil(p_boutique_id uuid, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (private.membre_vrai(p_boutique_id)).user_id is null
     or not exists (select 1 from plateforme.appareils a where a.id = p_id and a.boutique_id = p_boutique_id and a.user_id = auth.uid()) then
    raise exception 'Appareil introuvable' using errcode = 'no_data_found', hint = 'appareil';
  end if;
  if exists (select 1 from plateforme.notifications n where n.genre = 'essai' and n.cible = p_id and n.cree_le > now() - interval '30 seconds') then
    return false;
  end if;
  insert into plateforme.notifications (boutique_id, genre, cible) values (p_boutique_id, 'essai', p_id);
  return true;
end;
$$;
revoke all on function public.gestion_essayer_appareil(uuid, uuid) from public, anon;
grant execute on function public.gestion_essayer_appareil(uuid, uuid) to authenticated;

-- Ce qui est dû : l'événement relu, et les appareils de ceux qu'il regarde.
create function public.push_file(p_boutique_id uuid default null, p_limite integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n      plateforme.notifications;
  v_faits  jsonb;
  v_lieu   uuid;
  v_a      jsonb;
  v_sortie jsonb := '[]'::jsonb;
begin
  -- Trop tard pour prévenir.
  update plateforme.notifications n set etat = 'sans_objet', fait_le = now()
   where n.etat = 'a_envoyer' and n.cree_le < now() - interval '1 hour';
  -- Gardées trente jours (le ménage, aux tâches de fond seulement).
  if p_boutique_id is null then
    delete from plateforme.notifications n where n.etat <> 'a_envoyer' and n.cree_le < now() - interval '30 days';
  end if;
  for v_n in
    select * from plateforme.notifications n
     where n.etat = 'a_envoyer' and n.prochain_essai <= now() and (p_boutique_id is null or n.boutique_id = p_boutique_id)
     order by n.id limit least(greatest(coalesce(p_limite, 10), 1), 20)
     for update skip locked
  loop
    v_faits := null; v_lieu := null;
    if v_n.genre in ('commande', 'annulation') then
      select jsonb_build_object('numero', c.numero, 'total_millimes', c.total_millimes, 'retrait', c.mode_livraison = 'retrait',
               'gouvernorat', (select g.nom_fr from public.gouvernorats g where g.code = c.livraison_gouvernorat),
               'pieces', (select coalesce(sum(l.quantite), 0) from public.commande_lignes l where l.commande_id = c.id)), c.lieu_id
        into v_faits, v_lieu
        from public.commandes c where c.id = v_n.cible;
    elsif v_n.genre = 'contact' then
      select jsonb_build_object('numero', d.numero, 'sujet', d.sujet) into v_faits from public.demandes_contact d where d.id = v_n.cible;
    elsif v_n.genre = 'sav' then
      select jsonb_build_object('numero', d.numero, 'article', d.produit_nom) into v_faits from public.sav_demandes d where d.id = v_n.cible;
    elsif v_n.genre = 'devis' then
      select jsonb_build_object('numero', d.numero, 'pieces', (select coalesce(sum(l.quantite), 0) from public.devis_lignes l where l.devis_id = d.id))
        into v_faits from public.devis d where d.id = v_n.cible;
    elsif v_n.genre = 'compte_pro' then
      select jsonb_build_object('client_id', p.client_id, 'societe', p.raison_sociale) into v_faits from public.comptes_pro p where p.id = v_n.cible;
    else
      v_faits := '{}'::jsonb;
    end if;
    select jsonb_agg(jsonb_build_object('id', a.id, 'endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth)) into v_a
      from (select x.* from plateforme.appareils x
              join plateforme.membres m on m.boutique_id = x.boutique_id and m.user_id = x.user_id and m.actif
             where x.boutique_id = v_n.boutique_id
               and case when v_n.genre = 'essai' then x.id = v_n.cible
                        else m.role::text = any (private.roles_prevenus(v_n.genre)) and (m.lieu_id is null or v_lieu is null or m.lieu_id = v_lieu) end
             order by x.cree_le limit 20) a;
    if v_faits is null or v_a is null then
      update plateforme.notifications set etat = 'sans_objet', fait_le = now() where id = v_n.id;
      continue;
    end if;
    update plateforme.notifications set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_n.id;
    v_sortie := v_sortie || jsonb_build_object('id', v_n.id, 'genre', v_n.genre, 'faits', v_faits, 'appareils', v_a,
      'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_n.boutique_id));
  end loop;
  return v_sortie;
end;
$$;

-- Partie (au moins un appareil l'a prise), ou à retenter ; les appareils que leur service ne connaît plus s'effacent.
create function public.push_noter(p_id bigint, p_ok boolean, p_disparus uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from plateforme.appareils a where a.id = any (coalesce(p_disparus, '{}'));
  update plateforme.notifications n
     set etat = case when p_ok then 'fait' when n.essais >= 3 then 'refuse' else 'a_envoyer' end,
         fait_le = case when p_ok or n.essais >= 3 then now() end
   where n.id = p_id and n.etat = 'a_envoyer';
end;
$$;
revoke all on function public.push_file(uuid, integer), public.push_noter(bigint, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.push_file(uuid, integer), public.push_noter(bigint, boolean, uuid[]) to service_role;
