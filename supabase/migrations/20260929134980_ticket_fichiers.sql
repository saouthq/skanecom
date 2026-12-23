-- =====================================================================
-- JOINDRE UN FICHIER À UN TICKET, PAS SEULEMENT UNE CAPTURE (alpha, console N008)
-- =====================================================================
-- « Envoyez-nous votre fichier par un ticket » : le ticket ne prenait que des
-- images. On y joint maintenant un tableur (CSV, Excel) ou un PDF.
--
-- Un tableur porte des prix d'achat, des clients : plus de précautions que pour une
-- capture. L'application vérifie ce que contient le fichier (jamais son nom), le
-- chiffre avant de le déposer, et ne le rend que par une page qui revérifie qui
-- demande ; il se télécharge, il ne s'ouvre pas dans la page. Ici : son nom, son
-- poids, et qui peut le prendre. Le message effacé, le fichier part avec lui.
-- =====================================================================

create table plateforme.ticket_fichiers (
  chemin      text primary key check (chemin ~ '/assistance/f-[a-f0-9]{32}\.(csv|xlsx|pdf)$'),
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  nom         text not null check (char_length(nom) between 1 and 120),
  poids       integer not null check (poids between 1 and 10485760),
  depose_le   timestamptz not null default now()
);
create index ticket_fichiers_boutique on plateforme.ticket_fichiers (boutique_id);
comment on table plateforme.ticket_fichiers is
  'Les documents joints aux tickets : le nom que leur a donné la personne, leur poids. Le fichier lui-même est chiffré, dans le dépôt.';
alter table plateforme.ticket_fichiers enable row level security;
revoke all on plateforme.ticket_fichiers from public, anon, authenticated;
grant all on plateforme.ticket_fichiers to service_role;

create or replace function private.ticket_capture(p_boutique_id uuid, p_capture text)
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
  if v_c ~ ('^' || v_slug || '/assistance/f-[a-f0-9]{32}\.(csv|xlsx|pdf)$') then
    -- Un document : l'application l'a vérifié et noté avant (public.ticket_noter_fichier).
    if not exists (select 1 from plateforme.ticket_fichiers f where f.chemin = v_c and f.boutique_id = p_boutique_id) then
      raise exception 'Fichier refusé' using errcode = 'check_violation', hint = 'capture';
    end if;
    return v_c;
  end if;
  if v_c !~ ('^' || v_slug || '/assistance/c-[a-f0-9]{32}\.(jpg|png|webp)$') then
    raise exception 'Capture refusée' using errcode = 'check_violation', hint = 'capture';
  end if;
  return v_c;
end;
$$;

-- Le serveur note le document qu'il vient de vérifier et de chiffrer. Jamais appelé par un navigateur.
create function public.ticket_noter_fichier(p_slug text, p_chemin text, p_nom text, p_poids integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boutique uuid := (select b.id from plateforme.boutiques b where b.slug = p_slug);
begin
  if v_boutique is null or p_chemin not like p_slug || '/assistance/f-%' then
    raise exception 'Fichier refusé' using errcode = 'check_violation', hint = 'capture';
  end if;
  insert into plateforme.ticket_fichiers (chemin, boutique_id, nom, poids) values (p_chemin, v_boutique, left(btrim(p_nom), 120), p_poids);
end;
$$;
revoke execute on function public.ticket_noter_fichier(text, text, text, integer) from public, anon, authenticated;
grant  execute on function public.ticket_noter_fichier(text, text, text, integer) to service_role;

-- Un message effacé, un ticket supprimé, un envoi refusé : le nom du fichier part aussi.
create function private.ticket_fichier_retire()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.capture is not null and (tg_op = 'DELETE' or new.capture is distinct from old.capture) then
    delete from plateforme.ticket_fichiers f where f.chemin = old.capture;
  end if;
  return null;
end;
$$;
revoke execute on function private.ticket_fichier_retire() from public, anon, authenticated;
create trigger ticket_messages_fichier_retire
  after update of capture or delete on plateforme.ticket_messages
  for each row execute function private.ticket_fichier_retire();

create function private.ticket_fichier(p_capture text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('nom', f.nom, 'poids', f.poids) from plateforme.ticket_fichiers f where f.chemin = p_capture
$$;
revoke execute on function private.ticket_fichier(text) from public, anon, authenticated;

-- Prendre un document : celui qui peut lire le ticket, et le message n'est pas une note interne.
create function public.gestion_ticket_fichier(p_boutique_id uuid, p_numero integer, p_message uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commun'));
  v_t := private.ticket_de(p_boutique_id, p_numero);
  return (select jsonb_build_object('chemin', f.chemin, 'nom', f.nom)
            from plateforme.ticket_messages m join plateforme.ticket_fichiers f on f.chemin = m.capture
           where m.id = p_message and m.ticket_id = v_t.id and not m.interne);
end;
$$;
revoke execute on function public.gestion_ticket_fichier(uuid, integer, uuid) from public, anon;
grant  execute on function public.gestion_ticket_fichier(uuid, integer, uuid) to authenticated, service_role;

create function public.console_ticket_fichier(p_acteur uuid, p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_boutique uuid;
begin
  perform private.console_exige_admin(p_acteur);
  select jsonb_build_object('chemin', f.chemin, 'nom', f.nom), f.boutique_id into v, v_boutique
    from plateforme.ticket_messages m join plateforme.ticket_fichiers f on f.chemin = m.capture where m.id = p_message;
  if v is not null then
    perform private.console_trace(p_acteur, v_boutique, 'ticket.fichier_pris', v ->> 'nom', null, null);
  end if;
  return v;
end;
$$;
revoke execute on function public.console_ticket_fichier(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_ticket_fichier(uuid, uuid) to service_role;

-- Le fil d'un ticket dit le nom et le poids d'un document ; son chemin, jamais (il ne s'ouvre que par la page).
create or replace function public.gestion_ticket(p_boutique_id uuid, p_numero integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t plateforme.tickets;
  v_membre boolean;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commun'));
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
               'auteur', case when m.cote = 'skanecom' then null else coalesce(private.nom_dans_boutique(p_boutique_id, m.auteur), 'Un ancien membre') end,
               'moi', m.auteur = auth.uid(), 'texte', m.texte, 'capture', case when private.ticket_fichier(m.capture) is null then m.capture end, 'fichier', private.ticket_fichier(m.capture), 'evenement', m.evenement, 'cree_le', m.cree_le)
             order by m.cree_le, m.id)
        from plateforme.ticket_messages m where m.ticket_id = v_t.id and not m.interne), '[]'::jsonb));
end;
$$;

create or replace function public.console_ticket(p_acteur uuid, p_numero integer)
returns jsonb
language plpgsql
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
               'moi', m.auteur = p_acteur, 'interne', m.interne, 'texte', m.texte, 'capture', case when private.ticket_fichier(m.capture) is null then m.capture end, 'fichier', private.ticket_fichier(m.capture),
               'evenement', m.evenement, 'cree_le', m.cree_le)
             order by m.cree_le, m.id)
        from plateforme.ticket_messages m where m.ticket_id = v_t.id), '[]'::jsonb));
end;
$$;
