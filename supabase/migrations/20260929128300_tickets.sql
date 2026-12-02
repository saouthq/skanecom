-- =====================================================================
-- L'ASSISTANCE — les tickets entre l'équipe d'une boutique et SkanEcom.
--
-- Un problème, une question, une idée : la boutique écrit depuis son
-- backoffice (« Assistance »), SkanEcom répond depuis la console, et tout
-- reste écrit : qui a dit quoi, quand, qui a pris le ticket, quand il a
-- été résolu, rouvert. Un numéro unique sur toute la plateforme (« ticket
-- n° 37 » se dit au téléphone, des deux côtés).
--
-- Les états : ouvert (personne n'a encore répondu) · en_cours (SkanEcom
-- s'en occupe) · attente (SkanEcom a répondu et attend la boutique) ·
-- resolu. Un message de la boutique sur un ticket résolu le rouvre.
--
-- Qui voit quoi : toute l'équipe de la boutique voit ses tickets et peut
-- en ouvrir, sauf ceux de la catégorie « abonnement » (la formule, la
-- facture) : le propriétaire et l'administrateur seulement. Une note
-- interne de SkanEcom ne sort jamais de la console. En accès support,
-- un administrateur SkanEcom lit les tickets de la boutique mais n'écrit
-- pas à sa place : il répond depuis la console.
--
-- Les tables sont fermées (RLS sans règle) : tout passe par les fonctions
-- ci-dessous, tracées au journal (jamais le texte des messages).
-- =====================================================================

create sequence plateforme.tickets_numero as integer;

create table plateforme.tickets (
  id                  uuid primary key default gen_random_uuid(),
  numero              integer not null unique default nextval('plateforme.tickets_numero'),
  boutique_id         uuid not null references plateforme.boutiques (id) on delete cascade,
  sujet               text not null check (char_length(sujet) between 3 and 140),
  categorie           text not null default 'probleme' check (categorie in ('probleme', 'question', 'idee', 'abonnement')),
  bloquant            boolean not null default false,
  etat                text not null default 'ouvert' check (etat in ('ouvert', 'en_cours', 'attente', 'resolu')),
  origine             text not null default 'boutique' check (origine in ('boutique', 'skanecom')),
  page                text check (char_length(page) between 1 and 300),
  ouvert_par          uuid references auth.users (id) on delete set null,
  ouvert_le           timestamptz not null default clock_timestamp(),
  pris_par            uuid references auth.users (id) on delete set null,
  premiere_reponse_le timestamptz,
  -- Le dernier message que l'autre côté peut lire (une note interne n'y touche pas).
  dernier_le          timestamptz not null default clock_timestamp(),
  dernier_cote        text not null default 'boutique' check (dernier_cote in ('boutique', 'skanecom')),
  resolu_le           timestamptz,
  vu_boutique_le      timestamptz,
  vu_skanecom_le      timestamptz
);
alter sequence plateforme.tickets_numero owned by plateforme.tickets.numero;
create index tickets_boutique on plateforme.tickets (boutique_id, dernier_le desc);
create index tickets_etat on plateforme.tickets (etat, dernier_le);
alter table plateforme.tickets enable row level security;

create table plateforme.ticket_messages (
  id        uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references plateforme.tickets (id) on delete cascade,
  cote      text not null check (cote in ('boutique', 'skanecom')),
  auteur    uuid references auth.users (id) on delete set null,
  -- Une note de SkanEcom pour SkanEcom : la boutique ne la lit jamais.
  interne   boolean not null default false,
  texte     text check (char_length(texte) between 1 and 4000),
  -- Une capture d'écran (chemin dans le dépôt des fichiers, dossier de la boutique).
  capture   text check (char_length(capture) between 1 and 200),
  -- Une étape de la vie du ticket, écrite dans le fil : pris en charge, résolu, rouvert.
  evenement text check (evenement in ('pris', 'resolu', 'rouvert')),
  cree_le   timestamptz not null default clock_timestamp(),
  check (texte is not null or capture is not null or evenement is not null),
  check (not interne or cote = 'skanecom')
);
create index ticket_messages_fil on plateforme.ticket_messages (ticket_id, cree_le);
alter table plateforme.ticket_messages enable row level security;

comment on table plateforme.tickets is
  'Les tickets d''assistance entre l''équipe d''une boutique et SkanEcom ; lus et écrits par les fonctions gestion_*ticket* et console_*ticket*.';
comment on table plateforme.ticket_messages is
  'Le fil d''un ticket : messages de la boutique, réponses et notes internes de SkanEcom, étapes (pris, résolu, rouvert).';


-- ---------------------------------------------------------------------
-- Outils
-- ---------------------------------------------------------------------

-- Un texte saisi, rangé : espaces de bord ôtés, pas plus de deux lignes vides de suite.
create function private.ticket_texte(p_texte text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(btrim(replace(coalesce(p_texte, ''), E'\r', ''), E' \n\t'), E'\n{3,}', E'\n\n', 'g'), '');
$$;

-- Écrire au nom de la boutique : un vrai membre actif (un accès support lit, il n'écrit pas).
create function private.ticket_exige_membre(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  if not exists (select 1 from plateforme.membres m
                  where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif) then
    raise exception 'En accès support, répondez depuis la console SkanEcom'
      using errcode = 'insufficient_privilege', hint = 'support';
  end if;
end;
$$;

-- La direction de la boutique (les tickets « abonnement » lui sont réservés).
create function private.ticket_direction(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.est_membre(p_boutique_id, array['proprietaire', 'admin']);
$$;

-- Le ticket d'une boutique par son numéro, s'il est visible de l'appelant.
create function private.ticket_de(p_boutique_id uuid, p_numero integer)
returns plateforme.tickets
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  select * into v_t from plateforme.tickets t where t.boutique_id = p_boutique_id and t.numero = p_numero;
  if v_t.id is null or (v_t.categorie = 'abonnement' and not private.ticket_direction(p_boutique_id)) then
    raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
  end if;
  return v_t;
end;
$$;

-- La capture d'un message : dans le dossier « assistance » de la boutique, rien d'autre.
create function private.ticket_capture(p_boutique_id uuid, p_capture text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c text := nullif(btrim(coalesce(p_capture, '')), '');
  v_slug text;
begin
  if v_c is null then
    return null;
  end if;
  select b.slug into v_slug from plateforme.boutiques b where b.id = p_boutique_id;
  if v_c !~ ('^' || v_slug || '/assistance/c-[a-f0-9]{32}\.(jpg|png|webp)$') then
    raise exception 'Capture refusée' using errcode = 'check_violation', hint = 'capture';
  end if;
  return v_c;
end;
$$;

-- À qui écrire chez SkanEcom : toute l'équipe de la plateforme.
create function private.ticket_adresses_skanecom()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct u.email::text), '[]'::jsonb)
    from plateforme.administrateurs a join auth.users u on u.id = a.user_id
   where u.email is not null;
$$;

-- À qui écrire à la boutique : ceux qui ont écrit dans le ticket et sont
-- toujours de l'équipe ; personne (ticket ouvert par SkanEcom) : la direction.
create function private.ticket_adresses_boutique(p_ticket plateforme.tickets)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_a jsonb;
begin
  select jsonb_agg(distinct u.email::text) into v_a
    from plateforme.membres m
    join auth.users u on u.id = m.user_id
   where m.boutique_id = p_ticket.boutique_id and m.actif and u.email is not null
     and (p_ticket.categorie <> 'abonnement' or m.role::text in ('proprietaire', 'admin'))
     and (m.user_id = p_ticket.ouvert_par
          or exists (select 1 from plateforme.ticket_messages x
                      where x.ticket_id = p_ticket.id and x.cote = 'boutique' and x.auteur = m.user_id));
  if v_a is null then
    select jsonb_agg(distinct u.email::text) into v_a
      from plateforme.membres m join auth.users u on u.id = m.user_id
     where m.boutique_id = p_ticket.boutique_id and m.actif and u.email is not null
       and m.role::text in ('proprietaire', 'admin');
  end if;
  return coalesce(v_a, '[]'::jsonb);
end;
$$;

-- Un ticket tel que les listes le montrent.
create function private.ticket_resume(t plateforme.tickets, p_console boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero', t.numero, 'sujet', t.sujet, 'categorie', t.categorie, 'bloquant', t.bloquant, 'etat', t.etat,
    'origine', t.origine, 'ouvert_le', t.ouvert_le,
    'ouvert_par', case when t.origine = 'skanecom' and not p_console then null else private.nom_affiche(t.ouvert_par) end,
    'dernier_le', t.dernier_le, 'dernier_cote', t.dernier_cote, 'resolu_le', t.resolu_le,
    'non_lu', case when p_console then t.dernier_cote = 'boutique' and (t.vu_skanecom_le is null or t.vu_skanecom_le < t.dernier_le)
                   else t.dernier_cote = 'skanecom' and (t.vu_boutique_le is null or t.vu_boutique_le < t.dernier_le) end,
    'messages', (select count(*) from plateforme.ticket_messages m
                  where m.ticket_id = t.id and m.evenement is null and (p_console or not m.interne)),
    'extrait', (select left(regexp_replace(coalesce(m.texte, 'Capture d''écran'), '\s+', ' ', 'g'), 160)
                  from plateforme.ticket_messages m
                 where m.ticket_id = t.id and m.evenement is null and not m.interne
                 order by m.cree_le desc limit 1));
$$;

revoke execute on function private.ticket_texte(text) from public, anon, authenticated;
revoke execute on function private.ticket_exige_membre(uuid) from public, anon, authenticated;
revoke execute on function private.ticket_direction(uuid) from public, anon, authenticated;
revoke execute on function private.ticket_de(uuid, integer) from public, anon, authenticated;
revoke execute on function private.ticket_capture(uuid, text) from public, anon, authenticated;
revoke execute on function private.ticket_adresses_skanecom() from public, anon, authenticated;
revoke execute on function private.ticket_adresses_boutique(plateforme.tickets) from public, anon, authenticated;
revoke execute on function private.ticket_resume(plateforme.tickets, boolean) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Le backoffice de la boutique
-- ---------------------------------------------------------------------

-- Pour le menu : les réponses de SkanEcom pas encore lues, les tickets en cours.
create function public.gestion_tickets_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_direction boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  v_direction := private.ticket_direction(p_boutique_id);
  return (
    select jsonb_build_object(
      'a_lire', count(*) filter (where t.dernier_cote = 'skanecom' and (t.vu_boutique_le is null or t.vu_boutique_le < t.dernier_le)),
      'en_cours', count(*) filter (where t.etat <> 'resolu'))
      from plateforme.tickets t
     where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement'));
end;
$$;

-- La liste : « en_cours » (tout ce qui n'est pas résolu, la réponse à lire
-- d'abord) ou « resolus » (le plus récent d'abord).
create function public.gestion_tickets(p_boutique_id uuid, p_vue text default 'en_cours')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_direction boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_vue not in ('en_cours', 'resolus') then
    raise exception 'Vue inconnue : %', p_vue using errcode = 'check_violation', hint = 'vue';
  end if;
  v_direction := private.ticket_direction(p_boutique_id);
  return jsonb_build_object(
    'direction', v_direction,
    'peut_ecrire', exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif),
    'compteurs', (
      select jsonb_build_object('en_cours', count(*) filter (where t.etat <> 'resolu'), 'resolus', count(*) filter (where t.etat = 'resolu'))
        from plateforme.tickets t
       where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement')),
    'tickets', coalesce((
      select jsonb_agg(private.ticket_resume(s.t, false)
               order by ((s.t).etat = 'attente') desc, (s.t).dernier_le desc)
        from (select t from plateforme.tickets t
               where t.boutique_id = p_boutique_id and (v_direction or t.categorie <> 'abonnement')
                 and (t.etat = 'resolu') = (p_vue = 'resolus')
               order by t.dernier_le desc limit 200) s), '[]'::jsonb));
end;
$$;

-- Un ticket et son fil (sans les notes internes) ; l'ouvrir le marque lu.
create function public.gestion_ticket(p_boutique_id uuid, p_numero integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
  v_membre boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  v_t := private.ticket_de(p_boutique_id, p_numero);
  v_membre := exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif);
  if v_membre then
    update plateforme.tickets set vu_boutique_le = clock_timestamp() where id = v_t.id;
  end if;
  return jsonb_build_object(
    'ticket', private.ticket_resume(v_t, false) || jsonb_build_object('page', v_t.page, 'pris', v_t.pris_par is not null),
    'peut_ecrire', v_membre,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'cote', m.cote,
               'auteur', case when m.cote = 'skanecom' then null else coalesce(private.nom_affiche(m.auteur), 'Un ancien membre') end,
               'moi', m.auteur = auth.uid(), 'texte', m.texte, 'capture', m.capture, 'evenement', m.evenement, 'cree_le', m.cree_le)
             order by m.cree_le, m.id)
        from plateforme.ticket_messages m where m.ticket_id = v_t.id and not m.interne), '[]'::jsonb));
end;
$$;

-- Ouvrir un ticket. Rend son numéro et à qui l'annoncer chez SkanEcom.
create function public.gestion_ouvrir_ticket(
  p_boutique_id uuid, p_sujet text, p_categorie text, p_texte text,
  p_bloquant boolean default false, p_page text default null, p_capture text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sujet text := nullif(regexp_replace(btrim(coalesce(p_sujet, '')), '\s+', ' ', 'g'), '');
  v_texte text := private.ticket_texte(p_texte);
  v_cat   text := coalesce(nullif(p_categorie, ''), 'probleme');
  v_page  text := nullif(left(btrim(coalesce(p_page, '')), 300), '');
  v_capture text;
  v_t     plateforme.tickets;
begin
  perform private.ticket_exige_membre(p_boutique_id);
  if v_cat not in ('probleme', 'question', 'idee', 'abonnement') then
    raise exception 'Catégorie inconnue' using errcode = 'check_violation', hint = 'categorie';
  end if;
  if v_cat = 'abonnement' and not private.ticket_direction(p_boutique_id) then
    raise exception 'L''abonnement se discute avec le propriétaire ou l''administrateur de la boutique'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  if v_sujet is null or char_length(v_sujet) < 3 then
    raise exception 'Dites en quelques mots de quoi il s''agit' using errcode = 'check_violation', hint = 'sujet';
  end if;
  if char_length(v_sujet) > 140 then
    raise exception 'Le sujet tient en une ligne (140 caractères au plus) : le détail va dans le message'
      using errcode = 'check_violation', hint = 'sujet';
  end if;
  if v_texte is null or char_length(v_texte) < 10 then
    raise exception 'Décrivez ce qui se passe : ce que vous faisiez, ce que vous attendiez, ce que vous voyez'
      using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if (select count(*) from plateforme.tickets t
       where t.boutique_id = p_boutique_id and t.origine = 'boutique' and t.ouvert_le > clock_timestamp() - interval '1 hour') >= 8 then
    raise exception 'Beaucoup de tickets en une heure : ajoutez plutôt un message à un ticket déjà ouvert'
      using errcode = 'check_violation', hint = 'trop';
  end if;
  v_capture := private.ticket_capture(p_boutique_id, p_capture);
  if v_page is not null and v_page !~ '^/' then
    v_page := null;
  end if;

  insert into plateforme.tickets (boutique_id, sujet, categorie, bloquant, page, ouvert_par, vu_boutique_le)
  values (p_boutique_id, v_sujet, v_cat, coalesce(p_bloquant, false) and v_cat = 'probleme', v_page, auth.uid(), clock_timestamp())
  returning * into v_t;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, capture)
  values (v_t.id, 'boutique', auth.uid(), v_texte, v_capture);
  perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.ouvrir', 'n° ' || v_t.numero || ' · ' || v_sujet, null,
    jsonb_build_object('numero', v_t.numero, 'categorie', v_cat, 'bloquant', v_t.bloquant));
  return jsonb_build_object('numero', v_t.numero, 'bloquant', v_t.bloquant, 'prevenir', private.ticket_adresses_skanecom(),
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = p_boutique_id),
    'auteur', private.nom_affiche(auth.uid()));
end;
$$;

-- Ajouter un message. Sur un ticket résolu : il est rouvert. Sur un ticket
-- où SkanEcom attendait la boutique : il repart chez SkanEcom.
create function public.gestion_repondre_ticket(p_boutique_id uuid, p_numero integer, p_texte text, p_capture text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t       plateforme.tickets;
  v_texte   text := private.ticket_texte(p_texte);
  v_capture text;
  v_etat    text;
begin
  perform private.ticket_exige_membre(p_boutique_id);
  v_t := private.ticket_de(p_boutique_id, p_numero);
  v_capture := private.ticket_capture(p_boutique_id, p_capture);
  if v_texte is null and v_capture is null then
    raise exception 'Écrivez votre message' using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if (select count(*) from plateforme.ticket_messages m
       where m.ticket_id = v_t.id and m.cote = 'boutique' and m.cree_le > clock_timestamp() - interval '1 hour') >= 30 then
    raise exception 'Beaucoup de messages en une heure : SkanEcom a bien reçu les précédents'
      using errcode = 'check_violation', hint = 'trop';
  end if;
  v_etat := case when v_t.etat in ('resolu', 'attente') then case when v_t.pris_par is null then 'ouvert' else 'en_cours' end else v_t.etat end;
  if v_t.etat = 'resolu' then
    insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'boutique', auth.uid(), 'rouvert');
    perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.rouvrir', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
      jsonb_build_object('numero', v_t.numero));
  end if;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte, capture, cree_le)
  values (v_t.id, 'boutique', auth.uid(), v_texte, v_capture, clock_timestamp());
  update plateforme.tickets
     set etat = v_etat, resolu_le = null, dernier_le = clock_timestamp(), dernier_cote = 'boutique', vu_boutique_le = clock_timestamp()
   where id = v_t.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.repondre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
    jsonb_build_object('numero', v_t.numero));
  return jsonb_build_object('numero', v_t.numero, 'sujet', v_t.sujet, 'bloquant', v_t.bloquant, 'rouvert', v_t.etat = 'resolu',
    'prevenir', private.ticket_adresses_skanecom(),
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = p_boutique_id),
    'auteur', private.nom_affiche(auth.uid()));
end;
$$;

-- « C'est réglé » : la boutique clôt son ticket.
create function public.gestion_resoudre_ticket(p_boutique_id uuid, p_numero integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  perform private.ticket_exige_membre(p_boutique_id);
  v_t := private.ticket_de(p_boutique_id, p_numero);
  if v_t.etat = 'resolu' then
    return jsonb_build_object('numero', v_t.numero, 'deja', true);
  end if;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'boutique', auth.uid(), 'resolu');
  update plateforme.tickets set etat = 'resolu', resolu_le = clock_timestamp(), vu_boutique_le = clock_timestamp() where id = v_t.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'ticket.resoudre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
    jsonb_build_object('numero', v_t.numero, 'par', 'boutique'));
  return jsonb_build_object('numero', v_t.numero, 'deja', false);
end;
$$;

revoke execute on function public.gestion_tickets_etat(uuid) from public, anon;
revoke execute on function public.gestion_tickets(uuid, text) from public, anon;
revoke execute on function public.gestion_ticket(uuid, integer) from public, anon;
revoke execute on function public.gestion_ouvrir_ticket(uuid, text, text, text, boolean, text, text) from public, anon;
revoke execute on function public.gestion_repondre_ticket(uuid, integer, text, text) from public, anon;
revoke execute on function public.gestion_resoudre_ticket(uuid, integer) from public, anon;
grant  execute on function public.gestion_tickets_etat(uuid) to authenticated;
grant  execute on function public.gestion_tickets(uuid, text) to authenticated;
grant  execute on function public.gestion_ticket(uuid, integer) to authenticated;
grant  execute on function public.gestion_ouvrir_ticket(uuid, text, text, text, boolean, text, text) to authenticated;
grant  execute on function public.gestion_repondre_ticket(uuid, integer, text, text) to authenticated;
grant  execute on function public.gestion_resoudre_ticket(uuid, integer) to authenticated;


-- ---------------------------------------------------------------------
-- La console SkanEcom
-- ---------------------------------------------------------------------

-- Pour le menu : ce qui attend SkanEcom, et s'il y a du bloquant.
create function public.console_tickets_etat(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (
    select jsonb_build_object(
      'a_traiter', count(*) filter (where t.etat in ('ouvert', 'en_cours')),
      'bloquants', count(*) filter (where t.etat in ('ouvert', 'en_cours') and t.bloquant))
      from plateforme.tickets t);
end;
$$;

-- La file : « a_traiter » (le bloquant d'abord, puis celui qui attend
-- depuis le plus longtemps), « attente » (la boutique doit répondre),
-- « resolus ». p_boutique : les tickets d'une seule boutique.
create function public.console_tickets(p_acteur uuid, p_vue text default 'a_traiter', p_boutique text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_boutique uuid;
begin
  perform private.console_exige_admin(p_acteur);
  if p_vue not in ('a_traiter', 'attente', 'resolus') then
    raise exception 'Vue inconnue : %', p_vue using errcode = 'check_violation', hint = 'vue';
  end if;
  if nullif(p_boutique, '') is not null then
    select b.id into v_boutique from plateforme.boutiques b where b.slug = p_boutique;
    if v_boutique is null then
      raise exception 'Boutique introuvable' using errcode = 'no_data_found', hint = 'boutique';
    end if;
  end if;
  return jsonb_build_object(
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_boutique),
    'compteurs', (
      select jsonb_build_object(
               'a_traiter', count(*) filter (where t.etat in ('ouvert', 'en_cours')),
               'attente', count(*) filter (where t.etat = 'attente'),
               'resolus', count(*) filter (where t.etat = 'resolu'))
        from plateforme.tickets t where v_boutique is null or t.boutique_id = v_boutique),
    'tickets', coalesce((
      select jsonb_agg(private.ticket_resume(s.t, true)
                       || jsonb_build_object('boutique', jsonb_build_object('slug', b.slug, 'nom', b.nom),
                                             'pris_par', private.nom_affiche((s.t).pris_par))
               order by case when p_vue = 'a_traiter' then (not (s.t).bloquant)::int else 0 end,
                        case when p_vue = 'resolus' then null else (s.t).dernier_le end asc nulls last,
                        (s.t).dernier_le desc)
        from (select t from plateforme.tickets t
               where (v_boutique is null or t.boutique_id = v_boutique)
                 and case p_vue when 'a_traiter' then t.etat in ('ouvert', 'en_cours')
                                when 'attente' then t.etat = 'attente' else t.etat = 'resolu' end
               order by case when p_vue = 'resolus' then t.dernier_le end desc nulls last, t.dernier_le asc
               limit 300) s
        join plateforme.boutiques b on b.id = (s.t).boutique_id), '[]'::jsonb));
end;
$$;

-- Un ticket, tout son fil (notes internes comprises) ; l'ouvrir le marque lu.
create function public.console_ticket(p_acteur uuid, p_numero integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  perform private.console_exige_admin(p_acteur);
  select * into v_t from plateforme.tickets t where t.numero = p_numero;
  if v_t.id is null then
    raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
  end if;
  update plateforme.tickets set vu_skanecom_le = clock_timestamp() where id = v_t.id;
  return jsonb_build_object(
    'ticket', private.ticket_resume(v_t, true) || jsonb_build_object(
      'page', v_t.page, 'pris_par', private.nom_affiche(v_t.pris_par), 'premiere_reponse_le', v_t.premiere_reponse_le,
      'vu_boutique_le', v_t.vu_boutique_le),
    'boutique', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut::text,
                                            'autres', (select count(*) from plateforme.tickets x
                                                        where x.boutique_id = b.id and x.id <> v_t.id and x.etat <> 'resolu'))
                   from plateforme.boutiques b where b.id = v_t.boutique_id),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'cote', m.cote, 'auteur', coalesce(private.nom_affiche(m.auteur), 'Un ancien compte'),
               'moi', m.auteur = p_acteur, 'interne', m.interne, 'texte', m.texte, 'capture', m.capture,
               'evenement', m.evenement, 'cree_le', m.cree_le)
             order by m.cree_le, m.id)
        from plateforme.ticket_messages m where m.ticket_id = v_t.id), '[]'::jsonb));
end;
$$;

-- Répondre (ou noter pour l'équipe). Une réponse dit aussi où en est le
-- ticket : « attente » (à la boutique de répondre, par défaut), « en_cours »
-- (SkanEcom continue), « resolu ». Une note interne ne change rien pour la
-- boutique. Rend à qui annoncer la réponse.
create function public.console_repondre_ticket(
  p_acteur uuid, p_numero integer, p_texte text, p_interne boolean default false,
  p_etat text default 'attente', p_capture text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t       plateforme.tickets;
  v_texte   text := private.ticket_texte(p_texte);
  v_capture text;
  v_etat    text := coalesce(nullif(p_etat, ''), 'attente');
  v_interne boolean := coalesce(p_interne, false);
begin
  perform private.console_exige_admin(p_acteur);
  select * into v_t from plateforme.tickets t where t.numero = p_numero for update;
  if v_t.id is null then
    raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
  end if;
  v_capture := private.ticket_capture(v_t.boutique_id, p_capture);
  if v_texte is null and v_capture is null then
    raise exception 'Écrivez votre réponse' using errcode = 'check_violation', hint = 'texte';
  end if;
  if char_length(v_texte) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  if v_etat not in ('attente', 'en_cours', 'resolu') then
    raise exception 'État inconnu : %', v_etat using errcode = 'check_violation', hint = 'etat';
  end if;

  insert into plateforme.ticket_messages (ticket_id, cote, auteur, interne, texte, capture)
  values (v_t.id, 'skanecom', p_acteur, v_interne, v_texte, v_capture);
  if v_interne then
    update plateforme.tickets set vu_skanecom_le = clock_timestamp() where id = v_t.id;
    perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.note', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
      jsonb_build_object('numero', v_t.numero));
    return jsonb_build_object('numero', v_t.numero, 'interne', true, 'prevenir', '[]'::jsonb);
  end if;

  if v_etat = 'resolu' and v_t.etat <> 'resolu' then
    insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement, cree_le)
    values (v_t.id, 'skanecom', p_acteur, 'resolu', clock_timestamp());
  elsif v_etat <> 'resolu' and v_t.etat = 'resolu' then
    insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement, cree_le)
    values (v_t.id, 'skanecom', p_acteur, 'rouvert', clock_timestamp());
  end if;
  update plateforme.tickets
     set etat = v_etat,
         resolu_le = case when v_etat = 'resolu' then coalesce(resolu_le, clock_timestamp()) else null end,
         pris_par = coalesce(pris_par, p_acteur),
         premiere_reponse_le = coalesce(premiere_reponse_le, clock_timestamp()),
         dernier_le = clock_timestamp(), dernier_cote = 'skanecom', vu_skanecom_le = clock_timestamp()
   where id = v_t.id;
  perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.repondre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
    jsonb_build_object('numero', v_t.numero, 'etat', v_etat));
  return jsonb_build_object('numero', v_t.numero, 'interne', false, 'sujet', v_t.sujet, 'etat', v_etat,
    'prevenir', private.ticket_adresses_boutique(v_t),
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_t.boutique_id));
end;
$$;

-- Changer l'état sans écrire : « pris » (je m'en occupe), « resolu », « rouvert ».
create function public.console_etat_ticket(p_acteur uuid, p_numero integer, p_geste text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  perform private.console_exige_admin(p_acteur);
  select * into v_t from plateforme.tickets t where t.numero = p_numero for update;
  if v_t.id is null then
    raise exception 'Ticket introuvable' using errcode = 'no_data_found', hint = 'ticket';
  end if;
  if p_geste = 'pris' then
    if v_t.etat = 'resolu' then
      raise exception 'Ce ticket est résolu : rouvrez-le d''abord' using errcode = 'check_violation', hint = 'etat';
    end if;
    update plateforme.tickets set etat = 'en_cours', pris_par = p_acteur, vu_skanecom_le = clock_timestamp() where id = v_t.id;
    insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'skanecom', p_acteur, 'pris');
    perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.prendre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
      jsonb_build_object('numero', v_t.numero));
  elsif p_geste = 'resolu' then
    if v_t.etat <> 'resolu' then
      update plateforme.tickets set etat = 'resolu', resolu_le = clock_timestamp(), pris_par = coalesce(pris_par, p_acteur), vu_skanecom_le = clock_timestamp() where id = v_t.id;
      insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'skanecom', p_acteur, 'resolu');
      perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.resoudre', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
        jsonb_build_object('numero', v_t.numero, 'par', 'skanecom'));
    end if;
  elsif p_geste = 'rouvert' then
    if v_t.etat = 'resolu' then
      update plateforme.tickets set etat = 'en_cours', resolu_le = null, pris_par = coalesce(pris_par, p_acteur), vu_skanecom_le = clock_timestamp() where id = v_t.id;
      insert into plateforme.ticket_messages (ticket_id, cote, auteur, evenement) values (v_t.id, 'skanecom', p_acteur, 'rouvert');
      perform private.console_trace(p_acteur, v_t.boutique_id, 'ticket.rouvrir', 'n° ' || v_t.numero || ' · ' || v_t.sujet, null,
        jsonb_build_object('numero', v_t.numero));
    end if;
  else
    raise exception 'Geste inconnu : %', p_geste using errcode = 'check_violation', hint = 'geste';
  end if;
  return jsonb_build_object('numero', v_t.numero);
end;
$$;

-- Ouvrir un ticket pour une boutique (elle a appelé, écrit sur WhatsApp,
-- ou SkanEcom a vu le problème avant elle) : la trace existe des deux
-- côtés. Il naît pris en charge par celui qui l'écrit.
create function public.console_ouvrir_ticket(p_acteur uuid, p_boutique text, p_sujet text, p_categorie text, p_texte text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_boutique uuid;
  v_sujet text := nullif(regexp_replace(btrim(coalesce(p_sujet, '')), '\s+', ' ', 'g'), '');
  v_texte text := private.ticket_texte(p_texte);
  v_cat   text := coalesce(nullif(p_categorie, ''), 'probleme');
  v_t     plateforme.tickets;
begin
  perform private.console_exige_admin(p_acteur);
  select b.id into v_boutique from plateforme.boutiques b where b.slug = p_boutique;
  if v_boutique is null then
    raise exception 'Choisissez la boutique' using errcode = 'check_violation', hint = 'boutique';
  end if;
  if v_cat not in ('probleme', 'question', 'idee', 'abonnement') then
    raise exception 'Catégorie inconnue' using errcode = 'check_violation', hint = 'categorie';
  end if;
  if v_sujet is null or char_length(v_sujet) < 3 or char_length(v_sujet) > 140 then
    raise exception 'Le sujet : une ligne, de 3 à 140 caractères' using errcode = 'check_violation', hint = 'sujet';
  end if;
  if v_texte is null or char_length(v_texte) > 4000 then
    raise exception 'Écrivez ce qui a été dit ou constaté (4 000 caractères au plus)' using errcode = 'check_violation', hint = 'texte';
  end if;
  insert into plateforme.tickets (boutique_id, sujet, categorie, etat, origine, ouvert_par, pris_par, premiere_reponse_le,
                                  dernier_cote, vu_skanecom_le)
  values (v_boutique, v_sujet, v_cat, 'en_cours', 'skanecom', p_acteur, p_acteur, clock_timestamp(), 'skanecom', clock_timestamp())
  returning * into v_t;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte) values (v_t.id, 'skanecom', p_acteur, v_texte);
  perform private.console_trace(p_acteur, v_boutique, 'ticket.ouvrir', 'n° ' || v_t.numero || ' · ' || v_sujet, null,
    jsonb_build_object('numero', v_t.numero, 'categorie', v_cat, 'par', 'skanecom'));
  return jsonb_build_object('numero', v_t.numero, 'sujet', v_sujet, 'etat', 'en_cours',
    'prevenir', private.ticket_adresses_boutique(v_t),
    'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_boutique));
end;
$$;

revoke execute on function public.console_tickets_etat(uuid) from public, anon, authenticated;
revoke execute on function public.console_tickets(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.console_ticket(uuid, integer) from public, anon, authenticated;
revoke execute on function public.console_repondre_ticket(uuid, integer, text, boolean, text, text) from public, anon, authenticated;
revoke execute on function public.console_etat_ticket(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.console_ouvrir_ticket(uuid, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.console_tickets_etat(uuid) to service_role;
grant  execute on function public.console_tickets(uuid, text, text) to service_role;
grant  execute on function public.console_ticket(uuid, integer) to service_role;
grant  execute on function public.console_repondre_ticket(uuid, integer, text, boolean, text, text) to service_role;
grant  execute on function public.console_etat_ticket(uuid, integer, text) to service_role;
grant  execute on function public.console_ouvrir_ticket(uuid, text, text, text, text) to service_role;


-- ---------------------------------------------------------------------
-- La coquille du backoffice lit aussi l'état de l'assistance et le nom du
-- membre connecté (toujours une seule lecture).
-- ---------------------------------------------------------------------
create or replace function public.gestion_coquille(p_boutique_id uuid, p_suspendue boolean default false)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_r jsonb := '{}'::jsonb;
  v_v jsonb;
  v_nom text;
begin
  foreach v_nom in array array['gestion_sav_etat', 'gestion_pro_etat', 'gestion_devis_etat', 'gestion_avis_etat',
    'gestion_promotions_etat', 'gestion_alertes_etat', 'gestion_paniers_etat', 'gestion_visites_etat',
    'gestion_lettre_etat', 'gestion_skanfact_etat', 'gestion_annonces', 'gestion_demandes_etat',
    'gestion_conditions_etat', 'gestion_tickets_etat', 'gestion_acces_etat'] || case when p_suspendue then array['gestion_suspension'] else array[]::text[] end
  loop
    begin
      execute format('select public.%I($1)', v_nom) into v_v using p_boutique_id;
    exception when others then
      v_v := null;
    end;
    v_r := v_r || jsonb_build_object(v_nom, v_v);
  end loop;
  begin
    v_v := public.maintenance_etat();
  exception when others then
    v_v := null;
  end;
  v_r := v_r || jsonb_build_object('maintenance_etat', v_v);
  -- Le nom que le membre s'est donné (Mon compte), pour la pastille de son compte.
  begin
    v_v := public.mon_profil();
  exception when others then
    v_v := null;
  end;
  return v_r || jsonb_build_object('mon_profil', v_v);
end;
$$;
