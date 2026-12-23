-- ============================================================================
-- LE JOURNAL DE LA BOUTIQUE : tous les changements, et ce que SkanEcom y a touché
--
-- Vécu le 28/12 (alpha, nadia N055, mourad N042 et N012) : les réglages promettent
-- « chaque changement est gardé au journal, avec son auteur ». Tout était bien
-- gardé, mais l'écran ne lisait que les quinze derniers changements de réglages :
-- « Informations légales : rien n'a changé ici » alors que tout avait été rempli
-- cinq jours plus tôt, une liste sans suite, et rien de ce que SkanEcom fait
-- depuis sa console (la formule, un module, le nom, le domaine, un import,
-- l'accès de l'assistance), que la boutique ne pouvait donc pas savoir.
--
--   · une page de réglages lit les siens : filtrés par leurs clés, sans limite de
--     date ;
--   · « Journal » lit tout, page après page ; un filtre ne garde que les réglages,
--     un autre ce que SkanEcom a fait ;
--   · un geste de SkanEcom se signe « SkanEcom », jamais de l'adresse de son
--     employé. Ce qui reste interne à SkanEcom (ses notes, ses rappels, ses
--     prospects, le suivi de la mise en place) n'y paraît pas ;
--   · « tout » et « SkanEcom » : le propriétaire et l'administrateur. Les autres
--     rôles lisent les réglages, comme avant.
-- ============================================================================

-- Qui a fait ce geste : un membre de l'équipe, SkanEcom, ou personne (une tâche de fond, un compte effacé).
create function private.auteur_de(p_boutique_id uuid, p_acteur uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_acteur is null then 'systeme'
    when exists (select 1 from plateforme.administrateurs a where a.user_id = p_acteur)
         and not exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = p_acteur) then 'skanecom'
    else 'membre' end;
$$;
revoke execute on function private.auteur_de(uuid, uuid) from public, anon, authenticated;

-- p_vue : « reglages » (les seuls réglages ; avec p_cles, ceux d'une page, et p_genres, les gestes qui vont avec),
-- « skanecom » (ce que SkanEcom a fait), « tout ». p_avant : la suite, à partir de cette ligne.
create function public.gestion_journal(p_boutique_id uuid, p_vue text default 'reglages', p_cles text[] default null, p_genres text[] default null,
                                       p_avant bigint default null, p_limite integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limite integer := greatest(1, least(coalesce(p_limite, 30), 100));
  -- Ce qui ne regarde que SkanEcom : ses notes, ses rappels, sa facturation à préparer, les tickets (ils ont leur écran).
  v_interne constant text := '^(note|vigilance|prospect|plateforme|administrateur|ticket|mise_en_place|demonstration|facturation|compte|formule|annonce)\.|^boutique\.(contact|activite_simulee|file_relancee|cache_vide)$';
begin
  if coalesce(p_vue, 'reglages') = 'reglages' then
    perform private.catalogue_exige(p_boutique_id);
  else
    perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  end if;
  return (
    with lues as (
      select ja.id, ja.at, ja.action, ja.cible, ja.avant, ja.apres, ja.acteur, private.auteur_de(p_boutique_id, ja.acteur) as qui
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id
         and (p_avant is null or ja.id < p_avant)
         and case coalesce(p_vue, 'reglages')
               when 'tout' then ja.action !~ v_interne
               when 'skanecom' then ja.action !~ v_interne and private.auteur_de(p_boutique_id, ja.acteur) = 'skanecom'
               else case when p_cles is null and p_genres is null then ja.action ~ '^(reglages|konnect|transporteur|lieu)\.'
                         else (ja.action = 'reglages.modifier' and ja.apres ?| coalesce(p_cles, '{}'))
                              or (p_genres is not null and exists (select 1 from unnest(p_genres) g where starts_with(ja.action, g))) end
             end
       order by ja.id desc
       limit v_limite + 1),
    page as (select * from lues order by id desc limit v_limite)
    select jsonb_build_object(
      'lignes', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', p.id, 'le', p.at, 'action', p.action, 'cible', p.cible, 'avant', p.avant, 'apres', p.apres, 'qui', p.qui,
                  'auteur', case when p.qui = 'membre' then (select u.email from auth.users u where u.id = p.acteur) end) order by p.id desc) from page p), '[]'::jsonb),
      'suite', case when (select count(*) from lues) > v_limite then (select min(p.id) from page p) end));
end;
$$;
revoke execute on function public.gestion_journal(uuid, text, text[], text[], bigint, integer) from public, anon;
grant execute on function public.gestion_journal(uuid, text, text[], text[], bigint, integer) to authenticated;
comment on function public.gestion_journal(uuid, text, text[], text[], bigint, integer) is
  'Le journal de la boutique, page après page : les réglages (d''une page, ou tous), ce que SkanEcom a fait, ou tout.';

-- Partout où un historique signe (imports, stock, encaissements…), l'employé de SkanEcom qui a agi ici se lit « SkanEcom ».
-- (Seulement ceux qui ont agi dans cette boutique : leurs adresses paraissaient déjà dans ces historiques.)
do $do$
declare
  v_def text := pg_catalog.pg_get_functiondef('public.gestion_noms_equipe(uuid)'::regprocedure);
  v_rep constant text := E'  ), ''{}''::jsonb);';
begin
  if (length(v_def) - length(replace(v_def, v_rep, ''))) / length(v_rep) <> 1 then
    raise exception 'public.gestion_noms_equipe : repère introuvable';
  end if;
  execute replace(v_def, v_rep, E'  ), ''{}''::jsonb) || coalesce((
    select jsonb_object_agg(lower(u.email::text), ''SkanEcom'')
      from (select distinct ja.acteur from plateforme.journal_audit ja where ja.boutique_id = p_boutique_id and private.auteur_de(p_boutique_id, ja.acteur) = ''skanecom'') s
      join auth.users u on u.id = s.acteur
     where u.email is not null
  ), ''{}''::jsonb);');
end;
$do$;

-- ---------------------------------------------------------------------
-- Ce que l'assistance touche pendant son accès
-- ---------------------------------------------------------------------
-- Avec un accès ouvert (acces_support), l'employé de SkanEcom travaille dans le backoffice comme un
-- administrateur : ses réglages se tracent, mais une fiche d'article, un prix, une photo, une commande ou un
-- versement changés ainsi ne laissaient aucune trace. Un déclencheur les note, une ligne par geste et par genre
-- (« Article modifié : Robe Yasmine, prix 89,000 → 79,000 »). L'équipe de la boutique, elle, garde ses historiques
-- habituels : rien de plus n'est écrit pour elle.
create function private.support_trace()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_genre  text := tg_argv[0];
  v_vus    text := coalesce(current_setting('skanecom.support_vu', true), '');
  v_nombre integer;
  v_ligne  jsonb;
  v_avant  jsonb;
  v_apres  jsonb;
  v_b      uuid;
  v_cible  text;
  -- (ce que la base recalcule d'elle-même ne se dit pas)
  v_tus constant text[] := '{updated_at,created_at,prix_min_millimes,stock_public,stock_faible,jeton_suivi_hash,position}';
begin
  if v_uid is null or position(',' || v_genre || ',' in v_vus) > 0
     or not exists (select 1 from plateforme.administrateurs a where a.user_id = v_uid) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    select count(*), (jsonb_agg(to_jsonb(n)) -> 0) into v_nombre, v_ligne from neuves n;
    v_apres := '{"geste": "cree"}';
  elsif tg_op = 'DELETE' then
    select count(*), (jsonb_agg(to_jsonb(o)) -> 0) into v_nombre, v_ligne from anciennes o;
    v_apres := '{"geste": "retire"}';
  else
    select count(*), (jsonb_agg(d.n) -> 0), (jsonb_agg(d.o) -> 0) into v_nombre, v_ligne, v_avant
      from (select to_jsonb(n) as n, to_jsonb(o) as o from neuves n join anciennes o on o.id = n.id
             where to_jsonb(n) - v_tus is distinct from to_jsonb(o) - v_tus) d;
    v_apres := '{"geste": "modifie"}';
    if v_nombre = 1 then
      select v_apres || coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb),
             coalesce(jsonb_object_agg(e.key, v_avant -> e.key), '{}'::jsonb)
        into v_apres, v_avant
        from jsonb_each(v_ligne - v_tus) e where e.value is distinct from v_avant -> e.key and length(e.value::text) < 400;
    else
      v_avant := null;
    end if;
  end if;
  if coalesce(v_nombre, 0) = 0 then
    return null;
  end if;
  v_b := (v_ligne ->> 'boutique_id')::uuid;
  if private.auteur_de(v_b, v_uid) <> 'skanecom' then
    return null;
  end if;
  v_cible := case when v_nombre > 1 then null else coalesce(v_ligne ->> 'numero', v_ligne ->> 'nom_fr', v_ligne ->> 'nom', v_ligne ->> 'label_fr', v_ligne ->> 'reference',
    (select coalesce(p.nom_fr, p.nom_ar) from public.produits p where p.boutique_id = v_b and p.id = (v_ligne ->> 'produit_id')::uuid) || coalesce(' (' || (v_ligne ->> 'sku') || ')', '')) end;
  perform private.console_trace(v_uid, v_b, 'support.' || v_genre, left(v_cible, 200), v_avant, v_apres || case when v_nombre > 1 then jsonb_build_object('nombre', v_nombre) else '{}'::jsonb end);
  perform set_config('skanecom.support_vu', case when v_vus = '' then ',' else v_vus end || v_genre || ',', true);
  return null;
end;
$$;
revoke execute on function private.support_trace() from public, anon, authenticated;

do $do$
declare
  t record;
begin
  for t in select * from (values ('produits', 'article', 'IUD'), ('variantes', 'article', 'IUD'), ('produit_images', 'photo', 'IUD'), ('attributs', 'caracteristique', 'IUD'),
                                 ('commandes', 'commande', 'IU'), ('clients', 'client', 'U'), ('versements', 'versement', 'IU'), ('fournisseurs', 'fournisseur', 'IUD')) x(nom, genre, quand)
  loop
    if to_regclass('public.' || t.nom) is null then
      raise exception 'Table public.% introuvable', t.nom;
    end if;
    if t.quand like '%I%' then
      execute format('create trigger support_trace_i after insert on public.%I referencing new table as neuves for each statement execute function private.support_trace(%L)', t.nom, t.genre);
    end if;
    if t.quand like '%U%' then
      execute format('create trigger support_trace_u after update on public.%I referencing old table as anciennes new table as neuves for each statement execute function private.support_trace(%L)', t.nom, t.genre);
    end if;
    if t.quand like '%D%' then
      execute format('create trigger support_trace_d after delete on public.%I referencing old table as anciennes for each statement execute function private.support_trace(%L)', t.nom, t.genre);
    end if;
  end loop;
end;
$do$;
