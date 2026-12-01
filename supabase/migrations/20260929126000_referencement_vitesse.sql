-- ============================================================================
-- LE RÉFÉRENCEMENT, SUITE — la marque de la boutique, la vitesse réelle des pages
--
-- 1. seo.marque_boutique : une boutique qui vend SA marque (mode, beauté,
--    artisanat) ne l'écrit pas sur chaque fiche. Google Shopping la demande
--    pourtant. Le réglage la donne aux produits sans marque — dans le flux,
--    dans les données structurées, et l'écran « Vos fiches, vues par Google »
--    ne les compte plus « sans marque ». Vide par défaut : rien ne change.
--
-- 2. La vitesse réelle : ce que mesurent les navigateurs des visiteurs (les
--    trois mesures que Google regarde : l'affichage du plus grand élément,
--    la stabilité de la page, la réaction au toucher), comptées par tranches —
--    aucune visite gardée, aucune adresse. Avec le réglage des statistiques
--    de la vitrine (vitrine.statistiques), que le visiteur peut refuser.
-- ============================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('seo.marque_boutique', 'texte', null, '""', 'vitrine', null, true,
     'Marque de la boutique',
     'La marque de vos produits quand ils n''en portent pas (votre propre marque). Elle part dans le flux Google et dans les données des fiches. Vide : un produit sans marque reste sans marque.', 67);

create or replace function public.gestion_referencement(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sortie jsonb;
  -- La marque de la boutique, pour ses produits sans marque (réglage seo.marque_boutique).
  v_marque text := nullif(btrim(coalesce(private.reglage(p_boutique_id, 'seo.marque_boutique') #>> '{}', '')), '');
begin
  perform private.catalogue_exige(p_boutique_id);
  with fiches as (
    select p.id, p.slug, coalesce(p.nom_fr, p.nom_ar) as nom, coalesce(nullif(btrim(p.marque), ''), v_marque) as marque, p.meta_titre_fr, p.meta_description_fr,
           char_length(btrim(coalesce(p.description_fr, ''))) as longueur,
           (select count(*) from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id) as photos,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif) as declinaisons,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.prix_millimes > 0) as vendables,
           (select count(*) from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif
                                                      and v.code_barres ~ '^[0-9]{8}([0-9]{4,6})?$') as codes,
           count(*) over (partition by lower(btrim(coalesce(p.nom_fr, p.nom_ar)))) as homonymes
      from public.produits p
     where p.boutique_id = p_boutique_id and p.publie
  ), juges as (
    select f.*, array_remove(array[
             case when f.photos = 0 then 'photo' end,
             case when f.vendables = 0 then 'prix' end,
             case when f.longueur < 80 then 'description' end,
             case when f.marque is null or btrim(f.marque) = '' then 'marque' end,
             case when f.homonymes > 1 then 'doublon' end,
             case when f.meta_titre_fr is null and char_length(f.nom) > 65 then 'titre' end,
             case when f.photos = 1 then 'photo_unique' end,
             case when f.codes = 0 then 'code_barres' end
           ], null) as problemes
      from fiches f
  )
  select jsonb_build_object(
           'total', count(*),
           'pretes', count(*) filter (where not (j.problemes && array['photo', 'prix', 'description', 'marque', 'doublon'])),
           'manques', jsonb_build_object(
             'photo', count(*) filter (where 'photo' = any(j.problemes)),
             'prix', count(*) filter (where 'prix' = any(j.problemes)),
             'description', count(*) filter (where 'description' = any(j.problemes)),
             'marque', count(*) filter (where 'marque' = any(j.problemes)),
             'doublon', count(*) filter (where 'doublon' = any(j.problemes)),
             'titre', count(*) filter (where 'titre' = any(j.problemes)),
             'photo_unique', count(*) filter (where 'photo_unique' = any(j.problemes)),
             'code_barres', count(*) filter (where 'code_barres' = any(j.problemes))),
           'fiches', coalesce((select jsonb_agg(x.f) from (
                       select jsonb_build_object('id', k.id, 'slug', k.slug, 'nom', k.nom, 'problemes', to_jsonb(k.problemes)) as f
                         from juges k
                        where k.problemes && array['photo', 'prix', 'description', 'marque', 'doublon', 'titre']
                        order by (k.problemes && array['photo', 'prix']) desc,
                                 cardinality(k.problemes) desc, k.nom
                        limit 200) x), '[]'::jsonb))
    into v_sortie
    from juges j;
  return v_sortie;
end;
$function$;

-- ---------------------------------------------------------------------------
-- LA VITESSE RÉELLE DES PAGES
-- ---------------------------------------------------------------------------
-- Une ligne par jour, genre de page, appareil, mesure et tranche : combien de
-- pages vues sont tombées dans cette tranche. Les tranches :
--   lcp (affichage)  : 250 ms chacune, la 40e = 10 s et plus ;
--   inp (réaction)   : 50 ms chacune,  la 40e = 2 s et plus ;
--   cls (stabilité)  : 0,025 chacune,  la 40e = 1 et plus.
-- De quoi lire la valeur que 75 % des visites ne dépassent pas — celle que
-- Google retient — sans garder une seule visite.
create table public.vitesse_pages (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  jour        date not null,
  genre       text not null check (genre in ('accueil', 'rayon', 'fiche', 'autre')),
  appareil    text not null check (appareil in ('telephone', 'tablette', 'ordinateur')),
  mesure      text not null check (mesure in ('lcp', 'inp', 'cls')),
  tranche     smallint not null check (tranche between 0 and 40),
  n           integer not null default 0 check (n >= 0),
  primary key (boutique_id, jour, genre, appareil, mesure, tranche)
);
alter table public.vitesse_pages enable row level security;
create policy "vitesse : l'équipe lit la sienne" on public.vitesse_pages for select
  using (boutique_id in (select private.mes_boutiques()));
-- (La lecture reste accordée : c'est la règle ci-dessus qui masque les lignes — un visiteur n'en voit aucune.)
revoke insert, update, delete, truncate on public.vitesse_pages from anon, authenticated;
create trigger vitesse_pages_boutique_immuable before update of boutique_id on public.vitesse_pages
  for each row execute function private.boutique_immuable();
comment on table public.vitesse_pages is
  'La vitesse des pages mesurée par les navigateurs des visiteurs (réglage vitrine.statistiques), par tranches : aucune visite n''est gardée.';

-- Une page vue rend ses mesures (la vitrine, quand le visiteur la quitte).
-- Une mesure absente (un navigateur qui ne la connaît pas) est simplement omise.
create function public.compter_vitesse(p_boutique_id uuid, p_genre text, p_appareil text, p_lcp integer, p_inp integer, p_cls numeric)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_jour     date := (now() at time zone 'Africa/Tunis')::date;
  v_genre    text := case when p_genre in ('accueil', 'rayon', 'fiche') then p_genre else 'autre' end;
  v_appareil text := case when p_appareil in ('telephone', 'tablette', 'ordinateur') then p_appareil else 'ordinateur' end;
begin
  if not coalesce((private.reglage(p_boutique_id, 'vitrine.statistiques'))::boolean, false)
     or not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then
    return;
  end if;
  insert into public.vitesse_pages (boutique_id, jour, genre, appareil, mesure, tranche, n)
  select p_boutique_id, v_jour, v_genre, v_appareil, m.mesure, m.tranche, 1
    from (values
      ('lcp', case when p_lcp between 1 and 600000 then least(p_lcp / 250, 40) end),
      ('inp', case when p_inp between 1 and 600000 then least(p_inp / 50, 40) end),
      ('cls', case when p_cls >= 0 and p_cls < 100 then least(floor(p_cls / 0.025)::integer, 40) end)
    ) as m(mesure, tranche)
   where m.tranche is not null
  on conflict (boutique_id, jour, genre, appareil, mesure, tranche) do update set n = public.vitesse_pages.n + 1;
  -- De temps en temps, ce qui a plus de six mois s'en va.
  if random() < 0.002 then
    delete from public.vitesse_pages v where v.boutique_id = p_boutique_id and v.jour < v_jour - 180;
  end if;
end;
$$;
revoke execute on function public.compter_vitesse(uuid, text, text, integer, integer, numeric) from public;
grant  execute on function public.compter_vitesse(uuid, text, text, integer, integer, numeric) to anon, authenticated;

-- La valeur que 75 % des pages vues ne dépassent pas : le haut de la tranche où
-- le cumul atteint les trois quarts (dans l'unité de la mesure).
create function private.vitesse_p75(p_boutique_id uuid, p_depuis date, p_mesure text, p_appareil text, p_genre text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select v.tranche, sum(v.n)::bigint as n
      from public.vitesse_pages v
     where v.boutique_id = p_boutique_id and v.jour >= p_depuis and v.mesure = p_mesure
       and v.appareil = p_appareil and (p_genre is null or v.genre = p_genre)
     group by v.tranche
  ), c as (
    select t.tranche, sum(t.n) over (order by t.tranche) as cumul, sum(t.n) over () as total from t
  )
  select jsonb_build_object(
           'n', coalesce(max(c.total), 0),
           'p75', (select (min(c2.tranche) + 1) * case p_mesure when 'lcp' then 250 when 'inp' then 50 else 0.025 end
                     from c c2 where c2.cumul >= c2.total * 0.75))
    from c;
$$;
revoke execute on function private.vitesse_p75(uuid, date, text, text, text) from public, anon, authenticated;

-- Pour l'équipe (Visites) : la vitesse sur téléphone et sur ordinateur, et sur
-- téléphone par genre de page.
create function public.gestion_vitesse(p_boutique_id uuid, p_jours integer default 28)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_depuis date := (now() at time zone 'Africa/Tunis')::date - least(greatest(coalesce(p_jours, 28), 1), 180);
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'jours', least(greatest(coalesce(p_jours, 28), 1), 180),
    'appareils', (select jsonb_object_agg(a, jsonb_build_object(
                    'lcp', private.vitesse_p75(p_boutique_id, v_depuis, 'lcp', a),
                    'inp', private.vitesse_p75(p_boutique_id, v_depuis, 'inp', a),
                    'cls', private.vitesse_p75(p_boutique_id, v_depuis, 'cls', a)))
                    from unnest(array['telephone', 'ordinateur']) a),
    'genres', (select jsonb_object_agg(g, private.vitesse_p75(p_boutique_id, v_depuis, 'lcp', 'telephone', g))
                 from unnest(array['accueil', 'rayon', 'fiche']) g));
end;
$$;
revoke execute on function public.gestion_vitesse(uuid, integer) from public, anon;
grant  execute on function public.gestion_vitesse(uuid, integer) to authenticated;
