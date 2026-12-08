-- =====================================================================
-- SkanEcom · LA PREUVE : ce que Google voit de chaque boutique (08/12)
-- =====================================================================
-- Skander vend « la visibilité sur Google et les IA » : il doit pouvoir le
-- PROUVER au commerçant. Google Search Console le dit — combien de fois la
-- boutique est apparue dans les résultats, combien de clics, à quelle
-- position, sur quelles recherches, quelles pages sont indexées. La
-- plateforme le relève, chaque jour, par un compte de service Google (le
-- secret GOOGLE_SEARCH_CONSOLE_COMPTE du Worker, src/lib/search-console.ts) ;
-- le commerçant l'ajoute en lecture à sa propriété Search Console.
--
--   · deux réglages : la propriété à lire, quand elle ne se trouve pas
--     d'elle-même (vide par défaut), et le rapport mensuel par e-mail au
--     propriétaire (éteint par défaut) ;
--   · l'historique, jour par jour (apparitions, clics, CTR, position, et la
--     part des recherches qui nomment la boutique), les principales
--     recherches et pages des 28 derniers jours, les plans du site,
--     l'indexation d'un échantillon de pages : en base, lus par l'équipe de
--     la boutique (RLS) ;
--   · la file de la tâche de fond « search_console » (…_taches_referencement :
--     private.search_console_restants et private.search_console_dus,
--     remplacées ici) : une boutique référençable est relevée une fois par
--     jour ; un relevé en erreur se retente trois heures plus tard ;
--   · l'écran du backoffice (« Votre boutique dans Google ») et la page
--     « Référencement » de la console : toutes les boutiques d'un coup d'œil.
--
-- Rien d'inventé : chaque chiffre vient de Google ; sans relevé, ni chiffre
-- ni rapport. La logique de « Vos fiches, vues par Google » passe dans
-- private.referencement_juges, partagée avec la console.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Les deux réglages
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('seo.search_console_propriete', 'texte', null, '""', 'vitrine', null, false,
     'Propriété Google Search Console',
     'La propriété de la boutique dans Search Console, quand elle ne se trouve pas d''elle-même (« sc-domain:maymar.tn » ou « https://www.maymar.tn/ »). Vide : SkanEcom la cherche parmi celles qu''on lui a ouvertes (le domaine, puis l''adresse de la boutique).', 68),
  ('seo.rapport_mensuel', 'booleen', null, 'false', 'vitrine', null, false,
     'Rapport mensuel de Google par e-mail',
     'Oui = au début de chaque mois, le propriétaire reçoit les chiffres de Google du mois écoulé (apparitions, clics, position), comparés au mois d''avant — seulement s''ils ont été relevés. Non = aucun e-mail.', 69);

-- La propriété réglée est lisible, ou elle n'est pas enregistrée (reprise de …_referencement_boutique, à l'identique pour le reste).
create or replace function private.valide_reglages_seo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text := btrim(coalesce(new.valeur #>> '{}', ''));
begin
  if jsonb_typeof(new.valeur) <> 'string' or v = '' then
    return new;
  end if;
  if new.cle = 'seo.google_verification' and v !~ '^[A-Za-z0-9_-]{20,120}$' then
    raise exception 'Code de validation Google illisible : collez le contenu de la balise (lettres, chiffres, tirets)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.bing_verification' and v !~ '^[A-Fa-f0-9]{20,64}$' then
    raise exception 'Code de validation Bing illisible : collez le contenu de la balise (chiffres et lettres de A à F)'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.titre' and char_length(v) > 70 then
    raise exception 'Titre pour Google trop long : 70 caractères au plus' using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.description' and char_length(v) > 200 then
    raise exception 'Description pour Google trop longue : 200 caractères au plus' using errcode = 'check_violation', hint = 'seo';
  end if;
  if new.cle = 'seo.search_console_propriete'
     and v !~ '^(sc-domain:[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+|https?://[a-z0-9.-]+(:[0-9]+)?/[^[:space:]]*)$' then
    raise exception 'Propriété Search Console illisible : « sc-domain:votre-domaine.tn », ou l''adresse complète « https://www.votre-domaine.tn/ »'
      using errcode = 'check_violation', hint = 'seo';
  end if;
  return new;
end;
$$;

drop trigger reglages_valide_seo on public.reglages;
create trigger reglages_valide_seo
  before insert or update on public.reglages
  for each row when (new.cle in ('seo.google_verification', 'seo.bing_verification', 'seo.titre', 'seo.description', 'seo.search_console_propriete'))
  execute function private.valide_reglages_seo();

-- ---------------------------------------------------------------------
-- 2. Ce que Google dit de chaque boutique
-- ---------------------------------------------------------------------
-- L'état de la liaison : la propriété lue, le dernier essai, le dernier relevé.
create table public.search_console_etats (
  boutique_id       uuid primary key references plateforme.boutiques (id) on delete cascade,
  -- reliee : relevée ; introuvable : aucune propriété lisible ; erreur : Google a refusé ou n'a pas répondu.
  -- (vide : prise par un tour, jamais encore essayée)
  etat              text check (etat in ('reliee', 'introuvable', 'erreur')),
  propriete         text,
  permission        text,
  detail            text,
  pris_le           timestamptz,
  essai_le          timestamptz,
  releve_le         timestamptz,
  -- Les 28 jours des principales recherches et pages ; « au » : le dernier jour complet chez Google.
  du                date,
  au                date,
  -- Le premier jour demandé à Google : avant lui, aucun chiffre n'est connu (ce n'est pas zéro).
  historique_depuis date
);

-- Jour par jour, tel que Google le donne ; « nom_* » : les recherches qui contiennent le nom de la boutique.
create table public.search_console_jours (
  boutique_id     uuid not null references plateforme.boutiques (id) on delete cascade,
  jour            date not null,
  clics           integer not null default 0 check (clics >= 0),
  apparitions     integer not null default 0 check (apparitions >= 0),
  ctr             numeric(7, 5),
  position        numeric(7, 2),
  nom_clics       integer check (nom_clics >= 0),
  nom_apparitions integer check (nom_apparitions >= 0),
  nom_position    numeric(7, 2),
  releve_le       timestamptz not null default now(),
  primary key (boutique_id, jour)
);

-- Les principales recherches et pages des 28 jours du dernier relevé (remplacées à chaque relevé).
create table public.search_console_requetes (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  genre       text not null check (genre in ('recherche', 'page')),
  rang        smallint not null check (rang between 1 and 50),
  cle         text not null,
  clics       integer not null default 0 check (clics >= 0),
  apparitions integer not null default 0 check (apparitions >= 0),
  ctr         numeric(7, 5),
  position    numeric(7, 2),
  primary key (boutique_id, genre, rang)
);

-- Les plans du site que Google connaît (remplacés à chaque relevé).
create table public.search_console_plans (
  boutique_id    uuid not null references plateforme.boutiques (id) on delete cascade,
  adresse        text not null,
  soumis_le      timestamptz,
  lu_le          timestamptz,
  en_attente     boolean not null default false,
  index_de_plans boolean not null default false,
  erreurs        integer not null default 0 check (erreurs >= 0),
  avertissements integer not null default 0 check (avertissements >= 0),
  soumises       integer check (soumises >= 0),
  primary key (boutique_id, adresse)
);

-- L'indexation d'un échantillon : l'accueil et quelques fiches récentes (URL Inspection, remplacé à chaque relevé).
create table public.search_console_inspections (
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  adresse          text not null,
  genre            text not null check (genre in ('accueil', 'fiche')),
  nom              text,
  verdict          text,
  couverture       text,
  indexation       text,
  robots           text,
  exploration      text,
  explore_le       timestamptz,
  canonique_google text,
  inspecte_le      timestamptz not null default now(),
  primary key (boutique_id, adresse)
);

-- Les rapports mensuels envoyés au propriétaire (un par mois au plus).
create table public.search_console_rapports (
  boutique_id   uuid not null references plateforme.boutiques (id) on delete cascade,
  mois          date not null check (mois = date_trunc('month', mois)::date),
  essais        integer not null default 1 check (essais >= 0),
  envoye_le     timestamptz,
  destinataires integer not null default 0 check (destinataires >= 0),
  erreur        text,
  primary key (boutique_id, mois)
);

do $$
declare
  t text;
begin
  foreach t in array array['search_console_etats', 'search_console_jours', 'search_console_requetes',
                           'search_console_plans', 'search_console_inspections', 'search_console_rapports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "search console : l'équipe lit la sienne" on public.%I for select
                    using (boutique_id in (select private.mes_boutiques()))$p$, t);
    -- (La lecture reste accordée : la règle ci-dessus masque les lignes — un visiteur n'en voit aucune.)
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('create trigger %I before update of boutique_id on public.%I for each row execute function private.boutique_immuable()',
                   t || '_boutique_immuable', t);
  end loop;
end
$$;
comment on table public.search_console_jours is
  'Ce que Google Search Console a compté, jour par jour (tâche de fond « search_console », src/lib/search-console.ts) : rien d''autre que ses chiffres.';

-- Une propriété réglée ou retirée : la boutique est relevée au tour suivant, sans attendre le lendemain.
create function private.search_console_propriete_changee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ligne public.reglages := case when tg_op = 'DELETE' then old else new end;
begin
  if v_ligne.cle = 'seo.search_console_propriete' then
    update public.search_console_etats set essai_le = null where boutique_id = v_ligne.boutique_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.search_console_propriete_changee() from public, anon, authenticated;
create trigger reglages_search_console after insert or update or delete on public.reglages
  for each row execute function private.search_console_propriete_changee();

-- ---------------------------------------------------------------------
-- 3. La file de la tâche de fond
-- ---------------------------------------------------------------------
-- Les boutiques que Google peut référencer (src/lib/seo.ts, indexable) : ouvertes, pas de
-- démonstration, avec une adresse principale qui n'est pas celle de l'aperçu (workers.dev).
create function private.search_console_eligibles()
returns table (boutique_id uuid, hote text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, d.hote
    from plateforme.boutiques b
    join plateforme.domaines d on d.boutique_id = b.id and d.principal
   where b.statut = 'active' and not b.demonstration and d.hote !~ '\.workers\.dev$'
$$;

-- Le relevé dû : jamais essayé, pas encore aujourd'hui (à Tunis), ou en erreur depuis trois heures.
create function private.search_console_dues()
returns table (boutique_id uuid, pris boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select g.boutique_id, coalesce(e.pris_le >= now() - interval '15 minutes', false)
    from private.search_console_eligibles() g
    left join public.search_console_etats e on e.boutique_id = g.boutique_id
   where e.essai_le is null
      or e.essai_le < date_trunc('day', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis'
      or (e.etat = 'erreur' and e.essai_le < now() - interval '3 hours')
$$;

create or replace function private.search_console_restants() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from private.search_console_dues()
$$;
create or replace function private.search_console_dus() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from private.search_console_dues() d where not d.pris
$$;
revoke execute on function private.search_console_eligibles(), private.search_console_dues(),
  private.search_console_restants(), private.search_console_dus() from public, anon, authenticated;

-- Le tour prend des boutiques dues (marquées « prises » quinze minutes : deux tours ne relèvent
-- pas la même), avec ce qu'il lui faut : l'adresse, la propriété réglée ou déjà trouvée, le
-- dernier jour connu, et les fiches récentes dont il demande l'indexation.
create function public.search_console_prendre(p_limite integer default 2)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with choix as (
    select d.boutique_id
      from private.search_console_dues() d
      left join public.search_console_etats e on e.boutique_id = d.boutique_id
     where not d.pris
     order by e.essai_le nulls first, d.boutique_id
     limit least(greatest(coalesce(p_limite, 2), 1), 20)
  ), pris as (
    insert into public.search_console_etats as s (boutique_id, pris_le)
    select c.boutique_id, now() from choix c
    on conflict (boutique_id) do update set pris_le = now()
      where s.pris_le is null or s.pris_le < now() - interval '15 minutes'
    returning s.boutique_id
  )
  select array_agg(p.boutique_id) into v_ids from pris p;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'slug', b.slug, 'nom', b.nom, 'hote', g.hote,
             'propriete_forcee', nullif(btrim(coalesce(private.reglage(b.id, 'seo.search_console_propriete') #>> '{}', '')), ''),
             'propriete', e.propriete,
             'dernier_jour', (select max(j.jour) from public.search_console_jours j where j.boutique_id = b.id),
             'fiches', coalesce((select jsonb_agg(jsonb_build_object('slug', f.slug, 'nom', f.nom) order by f.created_at desc, f.slug)
                                   from (select p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, p.created_at
                                           from public.produits p
                                          where p.boutique_id = b.id and p.publie
                                          order by p.created_at desc, p.slug limit 3) f), '[]'::jsonb))
           order by b.nom)
      from plateforme.boutiques b
      join private.search_console_eligibles() g on g.boutique_id = b.id
      join public.search_console_etats e on e.boutique_id = b.id
     where b.id = any(v_ids)), '[]'::jsonb);
end;
$$;

-- Un nombre lu dans le relevé : entier positif ou zéro (un nombre illisible compte zéro).
create function private.sc_entier(p jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'number' then least(greatest(round((p #>> '{}')::numeric), 0), 2000000000)::int
              when jsonb_typeof(p) = 'string' and (p #>> '{}') ~ '^[0-9]{1,9}$' then (p #>> '{}')::int
              else null end
$$;
create function private.sc_nombre(p jsonb, p_max numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p) = 'number' and (p #>> '{}')::numeric between 0 and p_max then (p #>> '{}')::numeric end
$$;
revoke execute on function private.sc_entier(jsonb), private.sc_nombre(jsonb, numeric) from public, anon, authenticated;

-- Le relevé d'une boutique, tel que Google l'a rendu (src/lib/search-console.ts) :
--   { etat, propriete, permission, detail, du, au, historique_depuis,
--     jours: [{ jour, clics, apparitions, ctr, position, nom_clics, nom_apparitions, nom_position }],
--     recherches | pages: [{ cle, clics, apparitions, ctr, position }],
--     plans: [{ adresse, soumis_le, lu_le, en_attente, index_de_plans, erreurs, avertissements, soumises }],
--     inspections: [{ adresse, genre, nom, verdict, couverture, indexation, robots, exploration, explore_le, canonique_google }] }
-- Une liste absente laisse la précédente ; présente, elle la remplace (les jours : ajoutés ou mis à jour).
create function public.search_console_noter(p_boutique_id uuid, p_releve jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_etat    text := p_releve ->> 'etat';
  v_reliee  boolean := (p_releve ->> 'etat') = 'reliee';
  v_genre   text;
begin
  if v_etat is null or v_etat not in ('reliee', 'introuvable', 'erreur') then
    raise exception 'Relevé Search Console illisible : état « % » inconnu', coalesce(v_etat, '') using errcode = 'check_violation', hint = 'releve';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id) then
    raise exception 'Boutique inconnue' using errcode = 'no_data_found';
  end if;
  insert into public.search_console_etats as s
    (boutique_id, etat, propriete, permission, detail, pris_le, essai_le, releve_le, du, au, historique_depuis)
  values (p_boutique_id, v_etat, left(p_releve ->> 'propriete', 300), left(p_releve ->> 'permission', 40), left(p_releve ->> 'detail', 300),
          null, now(), case when v_reliee then now() end,
          case when v_reliee then (p_releve ->> 'du')::date end, case when v_reliee then (p_releve ->> 'au')::date end,
          case when v_reliee then (p_releve ->> 'historique_depuis')::date end)
  on conflict (boutique_id) do update set
    etat = excluded.etat,
    propriete = case when excluded.etat = 'erreur' then coalesce(excluded.propriete, s.propriete) else excluded.propriete end,
    permission = case when excluded.etat = 'erreur' then coalesce(excluded.permission, s.permission) else excluded.permission end,
    detail = excluded.detail,
    pris_le = null,
    essai_le = now(),
    releve_le = coalesce(excluded.releve_le, s.releve_le),
    du = coalesce(excluded.du, s.du),
    au = coalesce(excluded.au, s.au),
    historique_depuis = case when excluded.historique_depuis is null then s.historique_depuis
                             else least(excluded.historique_depuis, coalesce(s.historique_depuis, excluded.historique_depuis)) end;
  if not v_reliee then
    return;
  end if;

  insert into public.search_console_jours as j
    (boutique_id, jour, clics, apparitions, ctr, position, nom_clics, nom_apparitions, nom_position, releve_le)
  select p_boutique_id, (x ->> 'jour')::date, coalesce(private.sc_entier(x -> 'clics'), 0), coalesce(private.sc_entier(x -> 'apparitions'), 0),
         private.sc_nombre(x -> 'ctr', 1), private.sc_nombre(x -> 'position', 99999),
         private.sc_entier(x -> 'nom_clics'), private.sc_entier(x -> 'nom_apparitions'), private.sc_nombre(x -> 'nom_position', 99999), now()
    from jsonb_array_elements(coalesce(p_releve -> 'jours', '[]'::jsonb)) x
   where (x ->> 'jour') ~ '^\d{4}-\d{2}-\d{2}$'
  on conflict (boutique_id, jour) do update set
    clics = excluded.clics, apparitions = excluded.apparitions, ctr = excluded.ctr, position = excluded.position,
    nom_clics = excluded.nom_clics, nom_apparitions = excluded.nom_apparitions, nom_position = excluded.nom_position,
    releve_le = excluded.releve_le;

  foreach v_genre in array array['recherche', 'page'] loop
    if p_releve ? (v_genre || 's') then
      delete from public.search_console_requetes r where r.boutique_id = p_boutique_id and r.genre = v_genre;
      insert into public.search_console_requetes (boutique_id, genre, rang, cle, clics, apparitions, ctr, position)
      select p_boutique_id, v_genre, x.n, left(x.v ->> 'cle', 500), coalesce(private.sc_entier(x.v -> 'clics'), 0),
             coalesce(private.sc_entier(x.v -> 'apparitions'), 0), private.sc_nombre(x.v -> 'ctr', 1), private.sc_nombre(x.v -> 'position', 99999)
        from jsonb_array_elements(p_releve -> (v_genre || 's')) with ordinality as x(v, n)
       where x.n <= 50 and coalesce(x.v ->> 'cle', '') <> '';
    end if;
  end loop;

  if p_releve ? 'plans' then
    delete from public.search_console_plans p where p.boutique_id = p_boutique_id;
    insert into public.search_console_plans (boutique_id, adresse, soumis_le, lu_le, en_attente, index_de_plans, erreurs, avertissements, soumises)
    select distinct on (left(x ->> 'adresse', 500)) p_boutique_id, left(x ->> 'adresse', 500), (x ->> 'soumis_le')::timestamptz, (x ->> 'lu_le')::timestamptz,
           coalesce((x ->> 'en_attente')::boolean, false), coalesce((x ->> 'index_de_plans')::boolean, false),
           coalesce(private.sc_entier(x -> 'erreurs'), 0), coalesce(private.sc_entier(x -> 'avertissements'), 0), private.sc_entier(x -> 'soumises')
      from jsonb_array_elements(p_releve -> 'plans') x
     where coalesce(x ->> 'adresse', '') <> '';
  end if;

  if p_releve ? 'inspections' then
    delete from public.search_console_inspections i where i.boutique_id = p_boutique_id;
    insert into public.search_console_inspections
      (boutique_id, adresse, genre, nom, verdict, couverture, indexation, robots, exploration, explore_le, canonique_google, inspecte_le)
    select distinct on (left(x ->> 'adresse', 500)) p_boutique_id, left(x ->> 'adresse', 500),
           case when x ->> 'genre' = 'accueil' then 'accueil' else 'fiche' end, left(x ->> 'nom', 200),
           left(x ->> 'verdict', 40), left(x ->> 'couverture', 200), left(x ->> 'indexation', 60), left(x ->> 'robots', 60),
           left(x ->> 'exploration', 60), (x ->> 'explore_le')::timestamptz, left(x ->> 'canonique_google', 500), now()
      from jsonb_array_elements(p_releve -> 'inspections') x
     where coalesce(x ->> 'adresse', '') <> '';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Les chiffres d'une période (l'écran, la console, le rapport)
-- ---------------------------------------------------------------------
-- La position d'une période : la moyenne des positions de chaque jour, pondérée par ses
-- apparitions — la position que Google donne lui-même pour la période (rien d'estimé).
create function private.search_console_periode(p_boutique_id uuid, p_du date, p_au date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'du', p_du, 'au', p_au,
           'jours', count(*),
           'clics', coalesce(sum(j.clics), 0),
           'apparitions', coalesce(sum(j.apparitions), 0),
           'position', round(sum(j.position * j.apparitions) filter (where j.position is not null)
                             / nullif(sum(j.apparitions) filter (where j.position is not null), 0), 1),
           'nom_clics', sum(j.nom_clics),
           'nom_apparitions', sum(j.nom_apparitions),
           'nom_position', round(sum(j.nom_position * j.nom_apparitions) filter (where j.nom_position is not null)
                                 / nullif(sum(j.nom_apparitions) filter (where j.nom_position is not null), 0), 1))
    from public.search_console_jours j
   where j.boutique_id = p_boutique_id and j.jour between p_du and p_au
$$;
revoke execute on function private.search_console_periode(uuid, date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Le rapport mensuel (réglage seo.rapport_mensuel, éteint par défaut)
-- ---------------------------------------------------------------------
-- Dû pour le mois écoulé quand Google l'a relevé jusqu'à son dernier jour, qu'un relevé existe
-- dans ce mois (sans relevé, pas d'e-mail), qu'un propriétaire a une adresse, et qu'il n'est
-- pas encore parti (trois essais au plus). La comparaison : le mois d'avant, s'il est relevé.
create function public.search_console_rapports_dus(p_limite integer default 3)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ce_mois date := date_trunc('month', (now() at time zone 'Africa/Tunis')::date)::date;
  v_mois    date := (v_ce_mois - interval '1 month')::date;
  v_fin     date := v_ce_mois - 1;
  v_avant   date := (v_mois - interval '1 month')::date;
begin
  return coalesce((
    select jsonb_agg(x.r order by x.nom)
      from (
        select b.nom, jsonb_build_object(
                 'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'hote', g.hote),
                 'mois', v_mois,
                 'suivi_depuis', e.historique_depuis,
                 'propriete', e.propriete,
                 'a', (select jsonb_agg(u.email order by u.email)
                         from plateforme.membres m join auth.users u on u.id = m.user_id
                        where m.boutique_id = b.id and m.role = 'proprietaire' and m.actif and coalesce(u.email, '') <> ''),
                 'chiffres', private.search_console_periode(b.id, v_mois, v_fin),
                 'precedent', case when e.historique_depuis <= v_avant then private.search_console_periode(b.id, v_avant, v_mois - 1) end) as r
          from plateforme.boutiques b
          join private.search_console_eligibles() g on g.boutique_id = b.id
          join public.search_console_etats e on e.boutique_id = b.id
         where coalesce((private.reglage(b.id, 'seo.rapport_mensuel'))::text::boolean, false)
           and e.au >= v_fin
           and exists (select 1 from public.search_console_jours j where j.boutique_id = b.id and j.jour between v_mois and v_fin)
           and exists (select 1 from plateforme.membres m join auth.users u on u.id = m.user_id
                        where m.boutique_id = b.id and m.role = 'proprietaire' and m.actif and coalesce(u.email, '') <> '')
           and not exists (select 1 from public.search_console_rapports r
                            where r.boutique_id = b.id and r.mois = v_mois and (r.envoye_le is not null or r.essais >= 3))
         order by b.nom
         limit least(greatest(coalesce(p_limite, 3), 1), 20)) x), '[]'::jsonb);
end;
$$;

create function public.search_console_rapport_noter(p_boutique_id uuid, p_mois date, p_envoyes integer, p_erreur text default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.search_console_rapports as r (boutique_id, mois, essais, envoye_le, destinataires, erreur)
  values (p_boutique_id, date_trunc('month', p_mois)::date, 1, case when coalesce(p_envoyes, 0) > 0 then now() end,
          greatest(coalesce(p_envoyes, 0), 0), left(p_erreur, 300))
  on conflict (boutique_id, mois) do update set
    essais = r.essais + 1,
    envoye_le = coalesce(r.envoye_le, excluded.envoye_le),
    destinataires = greatest(r.destinataires, excluded.destinataires),
    erreur = excluded.erreur;
$$;

revoke execute on function public.search_console_prendre(integer), public.search_console_noter(uuid, jsonb),
  public.search_console_rapports_dus(integer), public.search_console_rapport_noter(uuid, date, integer, text) from public, anon, authenticated;
grant  execute on function public.search_console_prendre(integer), public.search_console_noter(uuid, jsonb),
  public.search_console_rapports_dus(integer), public.search_console_rapport_noter(uuid, date, integer, text) to service_role;

-- ---------------------------------------------------------------------
-- 6. « Vos fiches, vues par Google » : la logique partagée avec la console
-- ---------------------------------------------------------------------
-- Ce qui manque à chaque fiche publiée (reprise de …_listes_paginees, à l'identique).
create function private.referencement_juges(p_boutique_id uuid)
returns table (id uuid, slug text, nom text, problemes text[])
language sql
stable
security definer
set search_path = ''
as $$
  with fiches as (
    select p.id, p.slug, coalesce(p.nom_fr, p.nom_ar) as nom,
           -- La marque de la boutique, pour ses produits sans marque (réglage seo.marque_boutique).
           coalesce(nullif(btrim(p.marque), ''), nullif(btrim(coalesce(private.reglage(p_boutique_id, 'seo.marque_boutique') #>> '{}', '')), '')) as marque,
           p.meta_titre_fr,
           char_length(btrim(coalesce(p.description_fr, ''))) as longueur,
           (select count(*) from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id) as photos,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0) as vendables,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                                                      and v.code_barres ~ '^[0-9]{8}([0-9]{4,6})?$') as codes,
           count(*) over (partition by lower(btrim(coalesce(p.nom_fr, p.nom_ar)))) as homonymes
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie
  )
  select f.id, f.slug, f.nom, array_remove(array[
           case when f.photos = 0 then 'photo' end,
           case when f.vendables = 0 then 'prix' end,
           case when f.longueur < 80 then 'description' end,
           case when f.marque is null or btrim(f.marque) = '' then 'marque' end,
           case when f.homonymes > 1 then 'doublon' end,
           case when f.meta_titre_fr is null and char_length(f.nom) > 65 then 'titre' end,
           case when f.photos = 1 then 'photo_unique' end,
           case when f.codes = 0 then 'code_barres' end
         ], null)
    from fiches f
$$;

-- Une fiche complète : ni bloquant ni important (photo, prix, description, marque, nom à elle).
create function private.referencement_complete(p_problemes text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not (p_problemes && array['photo', 'prix', 'description', 'marque', 'doublon'])
$$;

-- Combien de fiches publiées, combien de complètes (la console).
create function private.referencement_bilan(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('total', count(*), 'pretes', count(*) filter (where private.referencement_complete(j.problemes)))
    from private.referencement_juges(p_boutique_id) j
$$;
revoke execute on function private.referencement_juges(uuid), private.referencement_complete(text[]), private.referencement_bilan(uuid)
  from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.gestion_referencement(
  p_boutique_id uuid, p_manque text default null, p_limite integer default 50, p_decalage integer default 0
) RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sortie jsonb;
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
  -- Ce que la liste retient : le manque demandé, sinon tout ce qui compte vraiment (ni « une seule photo » ni « sans code-barres »).
  v_retenus text[] := case when p_manque is null then array['photo', 'prix', 'description', 'marque', 'doublon', 'titre'] else array[p_manque] end;
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_manque is not null and p_manque not in ('photo', 'prix', 'description', 'marque', 'doublon', 'titre', 'photo_unique', 'code_barres') then
    raise exception 'Manque inconnu : %', p_manque using errcode = 'check_violation', hint = 'manque';
  end if;
  -- (calculé une fois : une fiche se juge sur ses photos, ses déclinaisons, ses homonymes)
  with juges as materialized (select * from private.referencement_juges(p_boutique_id))
  select jsonb_build_object(
           'total', count(*),
           'pretes', count(*) filter (where private.referencement_complete(j.problemes)),
           'manques', jsonb_build_object(
             'photo', count(*) filter (where 'photo' = any(j.problemes)),
             'prix', count(*) filter (where 'prix' = any(j.problemes)),
             'description', count(*) filter (where 'description' = any(j.problemes)),
             'marque', count(*) filter (where 'marque' = any(j.problemes)),
             'doublon', count(*) filter (where 'doublon' = any(j.problemes)),
             'titre', count(*) filter (where 'titre' = any(j.problemes)),
             'photo_unique', count(*) filter (where 'photo_unique' = any(j.problemes)),
             'code_barres', count(*) filter (where 'code_barres' = any(j.problemes))),
           -- Combien de fiches la liste compte en tout (elle se parcourt par pages).
           'a_corriger', count(*) filter (where j.problemes && v_retenus),
           'fiches', coalesce((select jsonb_agg(x.f order by x.n) from (
                       select jsonb_build_object('id', k.id, 'slug', k.slug, 'nom', k.nom, 'problemes', to_jsonb(k.problemes)) as f,
                              row_number() over (order by (k.problemes && array['photo', 'prix']) desc,
                                                          cardinality(k.problemes) desc, k.nom, k.id) as n
                         from juges k
                        where k.problemes && v_retenus
                        order by n limit v_limite offset v_decalage) x), '[]'::jsonb))
    into v_sortie
    from juges j;
  return v_sortie;
end;
$function$;

-- ---------------------------------------------------------------------
-- 7. Le backoffice : « Votre boutique dans Google »
-- ---------------------------------------------------------------------
-- Toute l'équipe lit. Les jours : les 56 derniers jusqu'au dernier jour complet (deux périodes
-- de 28 jours, pour l'évolution) ; avant historique_depuis, rien n'est connu.
create function public.gestion_search_console(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.search_console_etats;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into e from public.search_console_etats s where s.boutique_id = p_boutique_id;
  return (
    select jsonb_build_object(
             'nom', b.nom,
             'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal),
             'demonstration', b.demonstration,
             'statut', b.statut,
             'eligible', exists (select 1 from private.search_console_eligibles() g where g.boutique_id = b.id),
             'propriete_forcee', nullif(btrim(coalesce(private.reglage(b.id, 'seo.search_console_propriete') #>> '{}', '')), ''),
             'rapport_mensuel', coalesce((private.reglage(b.id, 'seo.rapport_mensuel'))::text::boolean, false),
             'etat', case when e.boutique_id is null or e.etat is null then null else jsonb_build_object(
                       'etat', e.etat, 'propriete', e.propriete, 'permission', e.permission, 'detail', e.detail,
                       'essai_le', e.essai_le, 'releve_le', e.releve_le, 'du', e.du, 'au', e.au, 'historique_depuis', e.historique_depuis) end,
             'jours', coalesce((select jsonb_agg(jsonb_build_object(
                                  'jour', j.jour, 'clics', j.clics, 'apparitions', j.apparitions, 'ctr', j.ctr, 'position', j.position,
                                  'nom_clics', j.nom_clics, 'nom_apparitions', j.nom_apparitions, 'nom_position', j.nom_position) order by j.jour)
                                  from public.search_console_jours j
                                 where j.boutique_id = b.id and e.au is not null and j.jour between e.au - 55 and e.au), '[]'::jsonb),
             'recherches', coalesce((select jsonb_agg(jsonb_build_object('cle', r.cle, 'clics', r.clics, 'apparitions', r.apparitions,
                                                                          'ctr', r.ctr, 'position', r.position) order by r.rang)
                                       from public.search_console_requetes r where r.boutique_id = b.id and r.genre = 'recherche'), '[]'::jsonb),
             'pages', coalesce((select jsonb_agg(jsonb_build_object('cle', r.cle, 'clics', r.clics, 'apparitions', r.apparitions,
                                                                     'ctr', r.ctr, 'position', r.position) order by r.rang)
                                  from public.search_console_requetes r where r.boutique_id = b.id and r.genre = 'page'), '[]'::jsonb),
             'plans', coalesce((select jsonb_agg(jsonb_build_object('adresse', p.adresse, 'soumis_le', p.soumis_le, 'lu_le', p.lu_le,
                                                                     'en_attente', p.en_attente, 'index_de_plans', p.index_de_plans, 'erreurs', p.erreurs,
                                                                     'avertissements', p.avertissements, 'soumises', p.soumises) order by p.adresse)
                                  from public.search_console_plans p where p.boutique_id = b.id), '[]'::jsonb),
             'inspections', coalesce((select jsonb_agg(jsonb_build_object('adresse', i.adresse, 'genre', i.genre, 'nom', i.nom, 'verdict', i.verdict,
                                                                           'couverture', i.couverture, 'indexation', i.indexation, 'robots', i.robots,
                                                                           'exploration', i.exploration, 'explore_le', i.explore_le,
                                                                           'canonique_google', i.canonique_google, 'inspecte_le', i.inspecte_le)
                                                         order by i.genre, i.nom nulls last, i.adresse)
                                        from public.search_console_inspections i where i.boutique_id = b.id), '[]'::jsonb),
             'dernier_rapport', (select jsonb_build_object('mois', r.mois, 'envoye_le', r.envoye_le, 'destinataires', r.destinataires)
                                   from public.search_console_rapports r where r.boutique_id = b.id and r.envoye_le is not null
                                  order by r.mois desc limit 1))
      from plateforme.boutiques b where b.id = p_boutique_id);
end;
$$;
revoke execute on function public.gestion_search_console(uuid) from public, anon;
grant  execute on function public.gestion_search_console(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 8. La console : toutes les boutiques d'un coup d'œil
-- ---------------------------------------------------------------------
-- Le domaine, la validation Google et Bing, le flux, Search Console (et les 28 jours de son dernier
-- relevé), les fiches complètes, la vitesse sur téléphone (28 jours). Réservée au serveur de la
-- console ; l'administrateur est revérifié.
create function public.console_referencement(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_depuis date := (now() at time zone 'Africa/Tunis')::date - 28;
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object('boutiques', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'demonstration', b.demonstration,
             'hote', d.hote, 'type_domaine', d.type,
             'eligible', exists (select 1 from private.search_console_eligibles() g where g.boutique_id = b.id),
             'google', coalesce(btrim(private.reglage(b.id, 'seo.google_verification') #>> '{}'), '') <> '',
             'bing', coalesce(btrim(private.reglage(b.id, 'seo.bing_verification') #>> '{}'), '') <> '',
             'flux', coalesce((private.reglage(b.id, 'seo.flux_google'))::text::boolean, false),
             'propriete_forcee', nullif(btrim(coalesce(private.reglage(b.id, 'seo.search_console_propriete') #>> '{}', '')), ''),
             'rapport_mensuel', coalesce((private.reglage(b.id, 'seo.rapport_mensuel'))::text::boolean, false),
             'search_console', (select jsonb_build_object('etat', e.etat, 'propriete', e.propriete, 'detail', e.detail,
                                                          'essai_le', e.essai_le, 'releve_le', e.releve_le, 'au', e.au,
                                                          'periode', case when e.au is not null then private.search_console_periode(b.id, e.au - 27, e.au) end)
                                  from public.search_console_etats e where e.boutique_id = b.id and e.etat is not null),
             'fiches', private.referencement_bilan(b.id),
             'vitesse', jsonb_build_object(
                          'lcp', private.vitesse_p75(b.id, v_depuis, 'lcp', 'telephone'),
                          'inp', private.vitesse_p75(b.id, v_depuis, 'inp', 'telephone'),
                          'cls', private.vitesse_p75(b.id, v_depuis, 'cls', 'telephone')))
           order by b.demonstration, b.nom, b.id)
      from plateforme.boutiques b
      left join plateforme.domaines d on d.boutique_id = b.id and d.principal), '[]'::jsonb));
end;
$$;
revoke execute on function public.console_referencement(uuid) from public, anon, authenticated;
grant  execute on function public.console_referencement(uuid) to service_role;

notify pgrst, 'reload schema';
