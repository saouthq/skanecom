-- =====================================================================
-- SkanEcom · après la commande, le client peut dire, et la boutique répond
-- (testeurs du 28/12 : clients N039, N047, N048 ; nadia N072)
-- =====================================================================
-- « Livrée. Merci de votre confiance. » : Karim n'a rien reçu, et rien à
-- cliquer pour le dire. Il s'est servi de la rétractation. Bâtiplus attend
-- depuis cinq jours un colis annoncé en deux : la ligne « Écrire à la
-- boutique », présente avant et après, disparaît justement quand le colis est
-- en route. « Échange de taille possible sous 3 jours » est écrit partout, et
-- ne se demande nulle part. Et quand un client écrit trois lignes en colère,
-- Nadia n'a que « Marquer traitée » : il lit « traitée », sans un mot.
--
-- Trois choses se disent maintenant depuis « Mes commandes » ou le suivi sans
-- compte, chacune au moment où elle a un sens :
--   · non_recue : dite livrée, je ne l'ai pas (trente jours) ;
--   · retard    : en route depuis plus d'un jour, elle tarde ;
--   · echange   : une pièce contre une autre, si la boutique l'accepte
--     (commande.echange_client_jours, éteint d'origine), avec la version
--     voulue parmi celles qui sont en stock. La demande ne réserve rien : la
--     boutique fait l'échange (…_echange_contre), ou répond.
-- Une seule demande ouverte de chaque sorte par commande. L'équipe la voit
-- sur la commande et dans « Aujourd'hui », et la reçoit comme une nouvelle
-- commande (e-mail et notification, si elle les a).
--
-- La boutique répond avec ses mots, à une demande comme à une rétractation :
-- le client les lit sur sa commande, et les reçoit par e-mail s'il a une
-- adresse. Une réponse est écrite par quelqu'un, pour quelqu'un : elle part
-- même si les e-mails automatiques sont éteints.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.echange_client_jours', 'entier', null, '0', 'commande', null, true,
     'Échange demandé en ligne (jours)',
     'Combien de jours après la livraison le client peut demander un échange depuis sa commande. 0 = il vous le dit au téléphone ou par message. Sa demande ne réserve rien : vous faites l''échange, ou vous lui répondez.', 13);

-- ---------------------------------------------------------------------
-- 1. Ce que le client a dit, ce qu'on lui a répondu
-- ---------------------------------------------------------------------
create table public.commande_demandes (
  id           uuid primary key default gen_random_uuid(),
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id  uuid not null,
  genre        text not null check (genre in ('non_recue', 'retard', 'echange')),
  -- Un échange : la pièce rendue, la version voulue (elle peut manquer : « autre chose, je l'écris »).
  ligne_id     uuid,
  variante_id  uuid,
  quantite     integer not null default 1 check (quantite between 1 and 999),
  message      text check (char_length(message) <= 500),
  cree_le      timestamptz not null default now(),
  -- Répondue, ou servie par un échange.
  traitee_le   timestamptz,
  traitee_par  uuid references auth.users (id) on delete set null,
  issue        text check (issue in ('acceptee', 'refusee')),
  reponse      text check (char_length(reponse) <= 1000),
  echange_id   uuid,
  unique (boutique_id, id),
  constraint commande_demandes_commande_fk foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade,
  constraint commande_demandes_ligne_fk foreign key (boutique_id, ligne_id) references public.commande_lignes (boutique_id, id) on delete set null (ligne_id),
  constraint commande_demandes_variante_fk foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete set null (variante_id),
  constraint commande_demandes_echange_fk foreign key (boutique_id, echange_id) references public.commandes (boutique_id, id) on delete set null (echange_id),
  constraint commande_demandes_reponse check (traitee_le is not null or (issue is null and reponse is null and echange_id is null))
);
comment on table public.commande_demandes is 'Ce que le client dit d''une commande après l''avoir passée (pas reçue, en retard, un échange), et ce que la boutique lui a répondu.';
create unique index commande_demandes_ouverte on public.commande_demandes (commande_id, genre) where traitee_le is null;
create index commande_demandes_boutique on public.commande_demandes (boutique_id, cree_le) where traitee_le is null;
create trigger commande_demandes_boutique_immuable before update of boutique_id on public.commande_demandes
  for each row execute function private.boutique_immuable();
alter table public.commande_demandes enable row level security;
-- Aucune règle : elle se lit et s'écrit par les fonctions seules.
revoke insert, update, delete, truncate on public.commande_demandes from public, anon, authenticated;

alter table public.commandes add column retractation_reponse text check (char_length(retractation_reponse) <= 1000);
comment on column public.commandes.retractation_reponse is 'Ce que la boutique a répondu à la rétractation : le client le lit sur sa commande, et le reçoit s''il a une adresse e-mail.';

-- ---------------------------------------------------------------------
-- 2. Les e-mails : à l'équipe (une demande), au client (la réponse)
-- ---------------------------------------------------------------------
alter table public.courriels_commandes add column detail jsonb;
comment on column public.courriels_commandes.detail is 'Ce que cet e-mail raconte en plus de la commande : une demande, une réponse, ce qui a changé (une liste, dans l''ordre).';
alter table public.courriels_commandes drop constraint courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande'));

-- Un e-mail qui peut partir plusieurs fois pour la même commande ; encore en file, il raconte tout d'un coup.
create function private.courriel_commande(p_boutique_id uuid, p_commande_id uuid, p_evenement text, p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.courriels_commandes as e (boutique_id, commande_id, evenement, detail)
  values (p_boutique_id, p_commande_id, p_evenement, jsonb_build_array(p_detail))
  on conflict (commande_id, evenement) do update
     set detail = case when e.etat = 'a_envoyer' then coalesce(e.detail, '[]'::jsonb) || excluded.detail else excluded.detail end,
         etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now();
$$;
revoke execute on function private.courriel_commande(uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;

-- L'adresse où écrire au client de cette commande ; null : il n'en a pas donné.
create function private.courriel_du_client(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select nullif(btrim(u.email), '') from public.clients cl join auth.users u on u.id = cl.user_id where cl.id = p_c.client_id),
                  (select nullif(btrim(cl.email), '') from public.clients cl where cl.id = p_c.client_id),
                  nullif(btrim(p_c.contact_email), ''));
$$;
revoke execute on function private.courriel_du_client(public.commandes) from public, anon, authenticated, service_role;

-- La notification : une demande du client sur une commande.
alter table plateforme.notifications drop constraint notifications_genre_check;
alter table plateforme.notifications add constraint notifications_genre_check
  check (genre in ('commande', 'annulation', 'contact', 'sav', 'devis', 'compte_pro', 'demande', 'essai'));

create function private.demande_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from plateforme.appareils a where a.boutique_id = new.boutique_id) then
    insert into plateforme.notifications (boutique_id, genre, cible) values (new.boutique_id, 'demande', new.id);
  end if;
  if coalesce((private.reglage(new.boutique_id, 'commande.courriel_equipe') #>> '{}')::boolean, false) then
    perform private.courriel_commande(new.boutique_id, new.commande_id, 'equipe_demande', jsonb_build_object('genre', new.genre, 'message', new.message,
      'piece', (select concat_ws(' · ', l.produit_nom, nullif(l.variante_libelle, '')) from public.commande_lignes l where l.boutique_id = new.boutique_id and l.id = new.ligne_id),
      'voulue', (select private.libelle_variante(v.boutique_id, v.produit_id, v.options) from public.variantes v where v.boutique_id = new.boutique_id and v.id = new.variante_id)));
  end if;
  return null;
end;
$$;
revoke execute on function private.demande_previent() from public, anon, authenticated, service_role;
create trigger commande_demandes_previent after insert on public.commande_demandes for each row execute function private.demande_previent();

-- Une rétractation prévient pareil : elle a un délai légal, et ne se voyait qu'en ouvrant le backoffice.
create function private.retractation_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((private.reglage(new.boutique_id, 'commande.courriel_equipe') #>> '{}')::boolean, false) then
    perform private.courriel_commande(new.boutique_id, new.id, 'equipe_demande', jsonb_build_object('genre', 'retractation', 'message', new.retractation_message));
  end if;
  return null;
end;
$$;
revoke execute on function private.retractation_previent() from public, anon, authenticated, service_role;
create trigger commandes_retractation_previent after update of retractation_demandee_le on public.commandes
  for each row when (old.retractation_demandee_le is null and new.retractation_demandee_le is not null) execute function private.retractation_previent();

create or replace function private.roles_prevenus(p_genre text)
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
    -- Un colis pas reçu ou en retard, un échange demandé : ceux qui répondent au client.
    when 'demande'    then '{proprietaire,admin,confirmateur}'::text[]
  end
$$;

-- ---------------------------------------------------------------------
-- 3. Ce que le client peut dire, et quand
-- ---------------------------------------------------------------------
create function private.echange_jusqu_a(p_c public.commandes)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  -- Jusqu'à la fin du dernier jour, à l'heure de Tunis.
  select case when j.n > 0 and p_c.statut = 'livree' and p_c.livree_at is not null
              then ((p_c.livree_at at time zone 'Africa/Tunis')::date + j.n + 1)::timestamp at time zone 'Africa/Tunis' end
    from (select coalesce((private.reglage(p_c.boutique_id, 'commande.echange_client_jours') #>> '{}')::integer, 0) as n) j;
$$;
revoke execute on function private.echange_jusqu_a(public.commandes) from public, anon, authenticated, service_role;

-- Pourquoi cette demande-là n'a pas lieu d'être ; null : elle se fait.
create function private.demande_refusee(p_c public.commandes, p_genre text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = p_genre and d.traitee_le is null) then 'deja'
    when p_genre = 'non_recue' then case when p_c.statut <> 'livree' or p_c.sur_place or p_c.livree_at is null then 'etape' when p_c.livree_at < now() - interval '30 days' then 'delai' end
    when p_genre = 'retard' then case when p_c.statut <> 'expediee' or p_c.mode_livraison <> 'domicile' then 'etape' when p_c.expediee_at > now() - interval '24 hours' then 'tot' end
    when p_genre = 'echange' then case
      when private.echange_jusqu_a(p_c) is null then case when p_c.statut = 'livree' then 'reglage' else 'etape' end
      when now() >= private.echange_jusqu_a(p_c) then 'delai'
      when p_c.retractation_demandee_le is not null then 'retractation'
      when not exists (select 1 from public.commande_lignes l where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id
                         and l.quantite > coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0)) then 'revenue' end
    else 'genre' end;
$$;
revoke execute on function private.demande_refusee(public.commandes, text) from public, anon, authenticated, service_role;

create function private.demande_client(p_c public.commandes, p_champs jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_genre    text := p_champs ->> 'genre';
  v_mot      text := left(nullif(btrim(coalesce(p_champs ->> 'message', '')), ''), 500);
  v_raison   text := private.demande_refusee(p_c, p_champs ->> 'genre');
  v_ligne    uuid;
  v_voulue   uuid;
  v_quantite integer := greatest(1, least(999, coalesce((p_champs ->> 'quantite')::integer, 1)));
  v_reste    integer;
begin
  -- Deux clics : la demande est déjà là, on le dit comme une réussite.
  if v_raison = 'deja' then return jsonb_build_object('ok', true, 'deja', true); end if;
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  if v_genre = 'echange' then
    v_ligne := nullif(p_champs ->> 'ligne_id', '')::uuid;
    v_voulue := nullif(p_champs ->> 'variante_id', '')::uuid;
    select l.quantite - coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0) into v_reste
      from public.commande_lignes l where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id and l.id = v_ligne;
    if coalesce(v_reste, 0) <= 0 then return jsonb_build_object('ok', false, 'raison', 'piece'); end if;
    v_quantite := least(v_quantite, v_reste);
    -- La version voulue : du même article, en vente, avec du stock ; sinon, il l'écrit.
    if v_voulue is not null and not exists (
         select 1 from public.commande_lignes l
           join public.variantes a on a.boutique_id = l.boutique_id and a.id = l.variante_id
           join public.variantes v on v.boutique_id = a.boutique_id and v.produit_id = a.produit_id and v.actif and v.stock > 0 and v.id <> a.id
          where l.boutique_id = p_c.boutique_id and l.id = v_ligne and v.id = v_voulue) then
      return jsonb_build_object('ok', false, 'raison', 'version');
    end if;
    if v_voulue is null and v_mot is null then return jsonb_build_object('ok', false, 'raison', 'contre'); end if;
  end if;
  insert into public.commande_demandes (boutique_id, commande_id, genre, ligne_id, variante_id, quantite, message)
  values (p_c.boutique_id, p_c.id, v_genre, v_ligne, v_voulue, v_quantite, v_mot)
  on conflict (commande_id, genre) where traitee_le is null do nothing;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function private.demande_client(public.commandes, jsonb) from public, anon, authenticated, service_role;

create function public.demander_a_la_boutique(p_boutique_id uuid, p_numero text, p_champs jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  return private.demande_client(v_c, coalesce(p_champs, '{}'::jsonb));
end;
$$;
comment on function public.demander_a_la_boutique(uuid, text, jsonb) is 'Le client connecté dit que sa commande n''est pas arrivée, qu''elle tarde, ou demande un échange ; une seule demande ouverte de chaque sorte.';
revoke execute on function public.demander_a_la_boutique(uuid, text, jsonb) from public, anon;
grant  execute on function public.demander_a_la_boutique(uuid, text, jsonb) to authenticated;

create function public.demander_suivie(p_boutique_id uuid, p_numero text, p_telephone text, p_champs jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Le même contrôle que le suivi, ses essais manqués compris (il lève « essais » au-delà).
  v_suivie jsonb := public.suivre_commande(p_boutique_id, p_numero, p_telephone);
  v_c      public.commandes;
begin
  if v_suivie is null then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_suivie ->> 'numero' for update;
  return private.demande_client(v_c, coalesce(p_champs, '{}'::jsonb));
end;
$$;
comment on function public.demander_suivie(uuid, text, text, jsonb) is 'La même demande, sans compte : le numéro de la commande et le téléphone qui l''a passée. Réservée au serveur de la vitrine.';
revoke execute on function public.demander_suivie(uuid, text, text, jsonb) from public, anon, authenticated;
grant  execute on function public.demander_suivie(uuid, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 4. La boutique répond
-- ---------------------------------------------------------------------
-- Une pièce échangée répond à la demande : la commande d'échange en est la suite.
create function private.echange_repond()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.commande_demandes d set traitee_le = now(), traitee_par = auth.uid(), issue = 'acceptee', echange_id = new.id
   where d.boutique_id = new.boutique_id and d.commande_id = new.echange_de and d.genre = 'echange' and d.traitee_le is null;
  -- « C'est d'accord », dit d'avance, puis l'échange enregistré : le client en trouve le numéro.
  update public.commande_demandes d set echange_id = new.id
   where d.boutique_id = new.boutique_id and d.commande_id = new.echange_de and d.genre = 'echange' and d.issue = 'acceptee' and d.echange_id is null;
  return null;
end;
$$;
revoke execute on function private.echange_repond() from public, anon, authenticated, service_role;
create trigger commandes_echange_repond after insert on public.commandes for each row when (new.echange_de is not null) execute function private.echange_repond();

create function public.gestion_repondre_demande(p_boutique_id uuid, p_demande_id uuid, p_reponse text, p_issue text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_d       public.commande_demandes;
  v_c       public.commandes;
  v_reponse text := nullif(btrim(coalesce(p_reponse, '')), '');
  v_a       text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
  if v_d.traitee_le is not null then
    raise exception 'Un collègue lui a déjà répondu' using errcode = 'check_violation', hint = 'deja';
  end if;
  if v_reponse is null then
    raise exception 'Écrivez votre réponse : le client la lit sur sa commande' using errcode = 'check_violation', hint = 'reponse';
  end if;
  if char_length(v_reponse) > 1000 then
    raise exception 'La réponse compte 1 000 caractères au plus' using errcode = 'check_violation', hint = 'reponse';
  end if;
  if p_issue is not null and p_issue not in ('acceptee', 'refusee') then
    raise exception 'Issue inconnue' using errcode = 'check_violation', hint = 'issue';
  end if;
  update public.commande_demandes set traitee_le = now(), traitee_par = auth.uid(), reponse = v_reponse, issue = p_issue where boutique_id = p_boutique_id and id = v_d.id;
  v_a := private.courriel_du_client(v_c);
  if v_a is not null then
    perform private.courriel_commande(p_boutique_id, v_c.id, 'reponse', jsonb_build_object('genre', v_d.genre, 'message', v_d.message, 'reponse', v_reponse));
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.demande_repondue', v_c.numero, null, jsonb_build_object('genre', v_d.genre, 'issue', p_issue));
  return jsonb_build_object('ok', true, 'numero', v_c.numero, 'courriel', v_a is not null);
end;
$$;
comment on function public.gestion_repondre_demande(uuid, uuid, text, text) is 'Répond à ce que le client a dit de sa commande : il le lit dans son compte, et le reçoit s''il a une adresse e-mail.';
revoke execute on function public.gestion_repondre_demande(uuid, uuid, text, text) from public, anon;
grant  execute on function public.gestion_repondre_demande(uuid, uuid, text, text) to authenticated;

-- La rétractation, traitée avec des mots.
drop function public.gestion_retractation_traitee(uuid, text, boolean);
create function public.gestion_retractation_traitee(p_boutique_id uuid, p_numero text, p_traitee boolean default true, p_reponse text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_traitee boolean := coalesce(p_traitee, true);
  v_reponse text := case when coalesce(p_traitee, true) then nullif(btrim(coalesce(p_reponse, '')), '') end;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) and c.retractation_demandee_le is not null
   for update;
  if v_c.id is null then
    raise exception 'Aucune rétractation demandée sur cette commande' using errcode = 'no_data_found', hint = 'retractation';
  end if;
  if char_length(coalesce(v_reponse, '')) > 1000 then
    raise exception 'La réponse compte 1 000 caractères au plus' using errcode = 'check_violation', hint = 'reponse';
  end if;
  update public.commandes set
    retractation_traitee_le  = case when v_traitee then now() end,
    retractation_traitee_par = case when v_traitee then auth.uid() end,
    -- Rouverte, la réponse d'avant ne vaut plus.
    retractation_reponse     = v_reponse
   where boutique_id = p_boutique_id and id = v_c.id;
  if v_reponse is not null and private.courriel_du_client(v_c) is not null then
    perform private.courriel_commande(p_boutique_id, v_c.id, 'reponse', jsonb_build_object('genre', 'retractation', 'message', v_c.retractation_message, 'reponse', v_reponse));
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id,
    case when v_traitee then 'commande.retractation_traitee' else 'commande.retractation_rouverte' end, p_numero, null,
    case when v_reponse is not null then jsonb_build_object('reponse', left(v_reponse, 200)) end);
end;
$$;
comment on function public.gestion_retractation_traitee(uuid, text, boolean, text) is 'Marque la rétractation traitée, avec un mot au client (il le lit et le reçoit), ou la rouvre.';
revoke execute on function public.gestion_retractation_traitee(uuid, text, boolean, text) from public, anon;
grant  execute on function public.gestion_retractation_traitee(uuid, text, boolean, text) to authenticated;

-- Ce que l'équipe lit : les demandes d'une commande, la plus récente d'abord.
create function public.gestion_demandes_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'genre', d.genre, 'message', d.message, 'cree_le', d.cree_le, 'traitee_le', d.traitee_le, 'issue', d.issue,
             'reponse', d.reponse, 'auteur', (select u.email from auth.users u where u.id = d.traitee_par),
             'ligne_id', d.ligne_id, 'variante_id', d.variante_id, 'quantite', d.quantite,
             'piece', (select concat_ws(' · ', l.produit_nom, nullif(l.variante_libelle, '')) from public.commande_lignes l where l.boutique_id = d.boutique_id and l.id = d.ligne_id),
             'voulue', (select private.libelle_variante(v.boutique_id, v.produit_id, v.options) from public.variantes v where v.boutique_id = d.boutique_id and v.id = d.variante_id),
             'voulue_stock', (select v.stock from public.variantes v where v.boutique_id = d.boutique_id and v.id = d.variante_id),
             'echange', (select e.numero from public.commandes e where e.boutique_id = d.boutique_id and e.id = d.echange_id),
             -- A-t-il une adresse e-mail où recevoir la réponse ?
             'courriel', private.courriel_du_client(c) is not null)
           order by d.traitee_le is not null, d.cree_le desc)
      from public.commandes c join public.commande_demandes d on d.boutique_id = c.boutique_id and d.commande_id = c.id
     where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id)), '[]'::jsonb);
end;
$$;
comment on function public.gestion_demandes_commande(uuid, text) is 'Ce que le client a dit de cette commande (pas reçue, en retard, un échange), et ce qu''on lui a répondu.';
revoke execute on function public.gestion_demandes_commande(uuid, text) from public, anon;
grant  execute on function public.gestion_demandes_commande(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Ce que le client en lit (assemblé par private.commande_pour_acheteur)
-- ---------------------------------------------------------------------
create function private.demandes_pour_acheteur(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    -- Celles qu'il peut faire maintenant.
    'peut_dire', (select coalesce(jsonb_agg(g), '[]'::jsonb) from unnest('{non_recue,retard,echange}'::text[]) g where private.demande_refusee(p_c, g) is null),
    'demandes', coalesce((select jsonb_agg(jsonb_build_object('genre', d.genre, 'message', d.message, 'cree_le', d.cree_le, 'traitee_le', d.traitee_le, 'issue', d.issue, 'reponse', d.reponse,
                    'piece', (select concat_ws(' · ', l.produit_nom, nullif(l.variante_libelle, '')) from public.commande_lignes l where l.boutique_id = d.boutique_id and l.id = d.ligne_id),
                    'voulue', (select private.libelle_variante(v.boutique_id, v.produit_id, v.options) from public.variantes v where v.boutique_id = d.boutique_id and v.id = d.variante_id),
                    'echange', (select e.numero from public.commandes e where e.boutique_id = d.boutique_id and e.id = d.echange_id)) order by d.cree_le)
                  from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id), '[]'::jsonb),
    'retractation_reponse', p_c.retractation_reponse,
    -- L'échange, s'il se demande encore : jusqu'à quand, et les autres versions en stock de chaque pièce.
    'echange_possible', case when private.demande_refusee(p_c, 'echange') is null then jsonb_build_object(
      'jusqu_a', private.echange_jusqu_a(p_c) - interval '1 second',
      'versions', (select coalesce(jsonb_object_agg(l.id, (
                     select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'libelle', coalesce(private.libelle_variante(v.boutique_id, v.produit_id, v.options), v.sku)) order by v.position, v.sku), '[]'::jsonb)
                       from public.variantes a join public.variantes v on v.boutique_id = a.boutique_id and v.produit_id = a.produit_id and v.actif and v.stock > 0 and v.id <> a.id
                      where a.boutique_id = l.boutique_id and a.id = l.variante_id)), '{}'::jsonb)
                     from public.commande_lignes l where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id
                      and l.quantite > coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0))) end);
$$;
revoke execute on function private.demandes_pour_acheteur(public.commandes) from public, anon, authenticated, service_role;

-- Un échange, vu du client : ce qu'il a rendu, ce qu'il reçoit à la place.
create function private.echange_pour_acheteur(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'echange_de', (select o.numero from public.commandes o where o.boutique_id = p_c.boutique_id and o.id = p_c.echange_de),
    'a_rendre', case when p_c.echange_de is not null then (
       select jsonb_agg(jsonb_build_object('nom', l.produit_nom, 'libelle', nullif(l.variante_libelle, ''), 'quantite', t.quantite))
         from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_c.id
         join public.commande_lignes l on l.boutique_id = t.boutique_id and l.id = t.ligne_id where t.boutique_id = p_c.boutique_id and t.attendue) end,
    'echanges', (select jsonb_agg(jsonb_build_object('numero', e.numero, 'statut', e.statut) order by e.created_at) from public.commandes e
                  where e.boutique_id = p_c.boutique_id and e.echange_de = p_c.id and e.statut <> 'annulee'));
$$;
revoke execute on function private.echange_pour_acheteur(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. La notification sur le téléphone
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.push_file(p_boutique_id uuid DEFAULT NULL::uuid, p_limite integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    elsif v_n.genre = 'demande' then
      select jsonb_build_object('numero', c.numero, 'sujet', d.genre), c.lieu_id into v_faits, v_lieu
        from public.commande_demandes d join public.commandes c on c.id = d.commande_id where d.id = v_n.cible;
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
$function$;
