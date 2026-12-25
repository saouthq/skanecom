-- =====================================================================
-- Le commerçant qui n'appelle pas ses clients (alpha, console N121).
-- Douze clients de Rim attendaient depuis trois semaines, onze de Faouzi
-- depuis l'ouverture. Chaque commande avait envoyé son e-mail, puis plus
-- rien : jamais « onze clients attendent votre appel ». Seule la console
-- avait été prévenue. Au téléphone, Faouzi a tout traité en deux minutes :
-- il ne manquait que la sonnerie.
--
-- · commande.rappel_equipe_jours : jamais, 1, 2 ou 3 jours ouvrés. Un
--   rappel par jour au plus, par e-mail au propriétaire et aux
--   administrateurs, et sur le téléphone de qui a allumé les
--   notifications : combien, pour combien, depuis quand, et le lien. Il
--   s'arrête dès que les commandes sont traitées. Rien le week-end ni un
--   jour fermé de la boutique ; jamais pour une démonstration, une
--   boutique suspendue ou fermée.
-- · ÉTEINT pour les boutiques qui existent (« Aujourd'hui » le propose
--   quand des commandes attendent), allumé à deux jours pour une boutique
--   créée après cette migration.
-- · La console voit une boutique muette dès le deuxième jour ouvré, au
--   lieu de trois jours.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Les jours ouvrés d'une boutique, comptés à l'envers
-- ---------------------------------------------------------------------
-- Un jour férié ou une fermeture annoncée (livraison.jours_fermes, une ligne « du/au nom »).
create function private.jour_ferme(p_jour date, p_feries boolean, p_lignes text[])
returns boolean language sql immutable set search_path = '' as $$
  select (p_feries and to_char(p_jour, 'MM-DD') in ('01-01', '03-20', '04-09', '05-01', '07-25', '08-13', '10-15', '12-17'))
      or exists (select 1 from unnest(p_lignes) l cross join lateral regexp_match(btrim(l, E' \t\r'), '^(\d{4}-\d{2}-\d{2})/(\d{4}-\d{2}-\d{2})( .{1,40})?$') m
                  where m[1] <= to_char(p_jour, 'YYYY-MM-DD') and to_char(p_jour, 'YYYY-MM-DD') <= m[2])
$$;
revoke execute on function private.jour_ferme(date, boolean, text[]) from public, anon, authenticated, service_role;

-- La date d'arrivée annoncée compte ces mêmes jours : une seule écriture.
select pg_temp.retouche('private.arrivee_prevue(public.commandes)',
$a$  v_iso    text;
$a$, '',
$a$    v_iso := to_char(v_jour, 'YYYY-MM-DD');
    continue when extract(isodow from v_jour) > 5
      or ((v ->> 'feries')::boolean and substr(v_iso, 6) in ('01-01', '03-20', '04-09', '05-01', '07-25', '08-13', '10-15', '12-17'))
      or exists (select 1 from unnest(v_lignes) l cross join lateral regexp_match(btrim(l, E' \t\r'), '^(\d{4}-\d{2}-\d{2})/(\d{4}-\d{2}-\d{2})( .{1,40})?$') m
                  where m[1] <= v_iso and v_iso <= m[2]);
$a$,
$b$    continue when extract(isodow from v_jour) > 5 or private.jour_ferme(v_jour, (v ->> 'feries')::boolean, v_lignes);
$b$);

-- Cette boutique travaille-t-elle ce jour-là ? Du lundi au vendredi, sauf ses jours fermés.
create function private.jour_ouvre(p_boutique_id uuid, p_jour date)
returns boolean language sql stable security definer set search_path = '' as $$
  select extract(isodow from p_jour) <= 5
     and not private.jour_ferme(p_jour, private.reglage(p_boutique_id, 'livraison.jours_feries') is distinct from 'false'::jsonb,
                                regexp_split_to_array(coalesce(private.reglage(p_boutique_id, 'livraison.jours_fermes') #>> '{}', ''), E'\n'))
$$;
revoke execute on function private.jour_ouvre(uuid, date) from public, anon, authenticated, service_role;

-- L'instant d'il y a N jours ouvrés, à la même heure : ce qui date d'avant attend depuis plus longtemps. Le samedi, le
-- dimanche et les jours fermés ne comptent pas : une commande du samedi « attend » à partir du lundi.
create function private.jours_ouvres_avant(p_boutique_id uuid, p_instant timestamptz, p_jours integer)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  v_local timestamp := p_instant at time zone 'Africa/Tunis';
  v_jour  date := v_local::date;
  v_reste integer := p_jours;
  v_feries boolean := private.reglage(p_boutique_id, 'livraison.jours_feries') is distinct from 'false'::jsonb;
  v_lignes text[] := regexp_split_to_array(coalesce(private.reglage(p_boutique_id, 'livraison.jours_fermes') #>> '{}', ''), E'\n');
begin
  -- (une fermeture sans fin ne doit pas tourner sans fin)
  for i in 1 .. 400 loop
    v_jour := v_jour - 1;
    continue when extract(isodow from v_jour) > 5 or private.jour_ferme(v_jour, v_feries, v_lignes);
    v_reste := v_reste - 1;
    if v_reste <= 0 then return (v_jour + v_local::time) at time zone 'Africa/Tunis'; end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.jours_ouvres_avant(uuid, timestamptz, integer) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Ce qui attend, et le réglage
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, public, position, libelle_fr, description_fr) values
  ('commande.rappel_equipe_jours', 'choix', '["jamais", "1", "2", "3"]', '"jamais"', 'commande', false, 7, 'Rappel des commandes qui attendent',
   'Quand des commandes à confirmer attendent depuis plus de ce nombre de jours ouvrés, le propriétaire et les administrateurs reçoivent un rappel, une fois par jour au plus. Il s''arrête dès qu''elles sont traitées.')
on conflict (cle) do nothing;

-- Les commandes à confirmer que personne de l'équipe n'a touchées depuis cet instant : combien, pour combien, depuis
-- quand, et combien d'autres, plus récentes. Un appel noté, même sans réponse, c'est un geste. null : rien n'attend.
create function private.commandes_oubliees(p_boutique_id uuid, p_avant timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when count(*) filter (where x.oubliee) > 0 then jsonb_build_object(
           'nombre', count(*) filter (where x.oubliee),
           'montant_millimes', coalesce(sum(x.total_millimes) filter (where x.oubliee), 0),
           'depuis', min(x.created_at) filter (where x.oubliee),
           'autres', count(*) filter (where not x.oubliee)) end
    from (select c.total_millimes, c.created_at,
                 greatest(c.created_at,
                          (select max(k.created_at) from public.confirmations k where k.boutique_id = c.boutique_id and k.commande_id = c.id),
                          (select max(e.created_at) from public.commande_evenements e
                            where e.boutique_id = c.boutique_id and e.commande_id = c.id and e.auteur_id is not null
                              and not exists (select 1 from public.clients m where m.boutique_id = e.boutique_id and m.user_id = e.auteur_id))) < p_avant as oubliee
            from public.commandes c
           where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue')) x
$$;
revoke execute on function private.commandes_oubliees(uuid, timestamptz) from public, anon, authenticated, service_role;

-- Le rappel d'une boutique, tel qu'il partirait à cet instant ; null : éteint, rien n'attend, ou ce n'est pas une vraie
-- boutique ouverte.
create function private.rappel_commandes(p_boutique_id uuid, p_maintenant timestamptz default now())
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_jours text;
  v       jsonb;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active' and not b.demonstration) then return null; end if;
  v_jours := private.reglage(p_boutique_id, 'commande.rappel_equipe_jours') #>> '{}';
  if coalesce(v_jours, 'jamais') = 'jamais' then return null; end if;
  v := private.commandes_oubliees(p_boutique_id, private.jours_ouvres_avant(p_boutique_id, p_maintenant, v_jours::integer));
  return case when v is not null then v || jsonb_build_object('jours', v_jours::integer) end;
end;
$$;
revoke execute on function private.rappel_commandes(uuid, timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. La file, une fois par jour
-- ---------------------------------------------------------------------
alter table public.courriels_equipe drop constraint courriels_equipe_genre_check;
alter table public.courriels_equipe add constraint courriels_equipe_genre_check check (genre in ('compte_pro', 'devis', 'devis_reponse', 'sav', 'attente'));
alter table plateforme.notifications drop constraint notifications_genre_check;
alter table plateforme.notifications add constraint notifications_genre_check
  check (genre in ('commande', 'annulation', 'contact', 'sav', 'devis', 'compte_pro', 'demande', 'attente', 'essai'));
create index courriels_equipe_rappels on public.courriels_equipe (boutique_id, cree_le desc) where genre = 'attente';

-- La tâche de l'heure : entre 9 h et 18 h, un jour où la boutique travaille, un rappel par boutique et par jour. L'e-mail
-- et le téléphone relisent ce qui attend au moment de partir : tout est traité entre-temps, rien ne part.
create function public.commandes_attente_rappeler(p_maintenant timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_jour date := (p_maintenant at time zone 'Africa/Tunis')::date;
  v_b    uuid;
  v_n    integer := 0;
begin
  if extract(hour from p_maintenant at time zone 'Africa/Tunis') not between 9 and 17 then return 0; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('commandes_attente_rappeler', 0)) then return 0; end if;
  for v_b in select b.id from plateforme.boutiques b
              where b.statut = 'active' and not b.demonstration
                and exists (select 1 from public.reglages r where r.boutique_id = b.id and r.cle = 'commande.rappel_equipe_jours' and r.valeur <> '"jamais"'::jsonb)
                and not exists (select 1 from public.courriels_equipe e where e.boutique_id = b.id and e.genre = 'attente'
                                   and (e.cree_le at time zone 'Africa/Tunis')::date >= v_jour)
              order by b.id loop
    continue when not private.jour_ouvre(v_b, v_jour) or private.rappel_commandes(v_b, p_maintenant) is null;
    insert into public.courriels_equipe (boutique_id, genre, cible, cree_le) values (v_b, 'attente', v_b, p_maintenant) on conflict do nothing;
    if exists (select 1 from plateforme.appareils a where a.boutique_id = v_b) then
      insert into plateforme.notifications (boutique_id, genre, cible) values (v_b, 'attente', v_b);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.commandes_attente_rappeler(timestamptz) from public, anon, authenticated;
grant execute on function public.commandes_attente_rappeler(timestamptz) to service_role;

select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
$a$    if v_e.genre = 'devis' then
$a$,
$b$    if v_e.genre = 'attente' then
      -- Compté maintenant : ce que l'équipe a traité depuis n'y est plus ; tout traité, rien ne part.
      v_d := private.rappel_commandes(v_e.boutique_id);
    elsif v_e.genre = 'devis' then
$b$);

-- Sur le téléphone : ceux qui appellent les clients. Le compte est celui de toute la boutique : pas à qui ne voit que son
-- magasin.
select pg_temp.retouche('private.roles_prevenus(text)',
$a$    when 'devis'      then$a$,
$b$    when 'attente'    then '{proprietaire,admin,confirmateur}'::text[]
    when 'devis'      then$b$);
select pg_temp.retouche('public.push_file(uuid, integer)',
$a$    else
      v_faits := '{}'::jsonb;
$a$,
$b$    elsif v_n.genre = 'attente' then
      v_faits := private.rappel_commandes(v_n.boutique_id);
    else
      v_faits := '{}'::jsonb;
$b$,
$a$(m.lieu_id is null or v_lieu is null or m.lieu_id = v_lieu)$a$,
$b$(m.lieu_id is null or (v_lieu is null and v_n.genre <> 'attente') or m.lieu_id = v_lieu)$b$);

-- ---------------------------------------------------------------------
-- 4. Une boutique neuve l'a d'office, à deux jours ; une ancienne se le voit proposer
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.console_creer_boutique(uuid, text, text, text, text, text, text)',
$a$  values (v_id, 'contact.adresse_visite', 'false'::jsonb, p_acteur);
$a$,
$b$  values (v_id, 'contact.adresse_visite', 'false'::jsonb, p_acteur);

  -- Des commandes que personne n'appelle : la boutique se le rappelle à elle-même au bout de deux jours ouvrés.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  values (v_id, 'commande.rappel_equipe_jours', '"2"'::jsonb, p_acteur);
$b$);

-- « Aujourd'hui » le propose au propriétaire et à l'administrateur, tant que personne n'a choisi : « jamais » choisi, c'est
-- une réponse, elle reste écrite et on ne redemande pas. (Les autres réglages effacent la ligne qui vaut la valeur d'office.)
select pg_temp.retouche('public.gestion_enregistrer_reglages(uuid, jsonb)',
$a$if v_val = v_def.defaut and v_cle not in ('catalogue.tva_defaut', 'livraison.ouvrir_colis') then$a$,
$b$if v_val = v_def.defaut and v_cle not in ('catalogue.tva_defaut', 'livraison.ouvrir_colis', 'commande.rappel_equipe_jours') then$b$);
create function public.gestion_rappel_choisir(p_boutique_id uuid, p_jours text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_avant jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select r.valeur into v_avant from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'commande.rappel_equipe_jours' for update;
  insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, 'commande.rappel_equipe_jours', to_jsonb(p_jours))
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
  -- « Non merci » ne change rien : pas une ligne au journal.
  if coalesce(v_avant, '"jamais"'::jsonb) <> to_jsonb(p_jours) then
    perform private.console_trace(auth.uid(), p_boutique_id, 'reglages.modifier', null,
      jsonb_build_object('commande.rappel_equipe_jours', coalesce(v_avant, '"jamais"'::jsonb)), jsonb_build_object('commande.rappel_equipe_jours', p_jours));
  end if;
end;
$$;
revoke execute on function public.gestion_rappel_choisir(uuid, text) from public, anon;
grant execute on function public.gestion_rappel_choisir(uuid, text) to authenticated;

-- Une commande du jour même n'est pas en retard.
create function private.rappel_propose(p_boutique_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.commandes_oubliees(b.id, private.jours_ouvres_avant(b.id, now(), 1))
    from plateforme.boutiques b
   where b.id = p_boutique_id and b.statut = 'active' and not b.demonstration
     and private.est_membre(b.id, '{proprietaire,admin}')
     and not exists (select 1 from public.reglages r where r.boutique_id = b.id and r.cle = 'commande.rappel_equipe_jours')
$$;
revoke execute on function private.rappel_propose(uuid) from public, anon, authenticated, service_role;
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
$a$    -- La journée (depuis minuit, heure de Tunis).
$a$,
$b$    -- Le rappel des commandes qui attendent, à proposer (null : déjà choisi, ou rien n'attend depuis la veille).
    'rappel', private.rappel_propose(p_boutique_id),

    -- La journée (depuis minuit, heure de Tunis).
$b$);

-- ---------------------------------------------------------------------
-- 5. La console : une boutique muette, dès le deuxième jour ouvré
-- ---------------------------------------------------------------------
-- La limite vient de la base : l'accueil de la console et la surveillance de l'heure comptent pareil. Jamais plus tard
-- qu'avant (trois jours de calendrier), sauf si la boutique a annoncé une fermeture ces jours-là.
create function private.limite_muette(p_boutique_id uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(private.jours_ouvres_avant(p_boutique_id, now(), 2),
                  case when not exists (select 1 from generate_series(0, 3) i
                                         where private.jour_ferme(private.jour_tunis() - i::integer, private.reglage(p_boutique_id, 'livraison.jours_feries') is distinct from 'false'::jsonb,
                                                 regexp_split_to_array(coalesce(private.reglage(p_boutique_id, 'livraison.jours_fermes') #>> '{}', ''), E'\n')))
                       then now() - interval '3 days' end)
$$;
revoke execute on function private.limite_muette(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.commandes_en_attente(uuid)',
$a$    'equipe', private.equipe_joignable(p_boutique_id))$a$,
$b$    'equipe', private.equipe_joignable(p_boutique_id),
    -- Rien n'a bougé depuis cet instant : l'équipe est muette.
    'limite_muette', private.limite_muette(p_boutique_id),
    -- Ce que ses commandes à confirmer valent : le plus gros d'abord, à la console.
    'a_confirmer_millimes', (select coalesce(sum(c.total_millimes), 0) from public.commandes c where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue')))$b$);
select pg_temp.retouche('private.equipe_joignable(uuid)',
$a$    -- La console a de quoi appeler.
$a$,
$b$    -- Le rappel des commandes qui attendent : son réglage, et le dernier parti.
    'rappel', coalesce(private.reglage(p_boutique_id, 'commande.rappel_equipe_jours') #>> '{}', 'jamais'),
    'rappele_le', (select max(e.fait_le) from public.courriels_equipe e where e.boutique_id = p_boutique_id and e.genre = 'attente' and e.etat = 'fait'),
    -- La console a de quoi appeler.
$b$);
select pg_temp.retouche('private.surveillance_commandes(bigint)',
$a$where least(x.depuis, x.preparer_depuis) < now() - interval '3 days' and coalesce(x.geste, '-infinity') < now() - interval '3 days'$a$,
$b$where least(x.depuis, x.preparer_depuis) < x.limite and coalesce(x.geste, '-infinity') < x.limite$b$,
$a$w.j -> 'equipe' as equipe$a$,
$b$w.j -> 'equipe' as equipe, (w.j ->> 'limite_muette')::timestamptz as limite$b$,
$a$|| case when (x.equipe ->> 'numero')::boolean then '' else '. Aucun numéro sur sa fiche' end$a$,
$b$|| case when (x.equipe ->> 'numero')::boolean then '' else '. Aucun numéro sur sa fiche' end
              || coalesce('. Rappel envoyé à la boutique le ' || to_char((x.equipe ->> 'rappele_le')::timestamptz at time zone 'Africa/Tunis', 'DD/MM'), '')$b$);
