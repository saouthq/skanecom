-- =====================================================================
-- SkanEcom · ce que la boutique promet, elle seule l'écrit
-- (testeurs du 23/12 : N044, N046, N049 ; clients N008)
-- =====================================================================
-- « Échange possible sous 14 jours », disaient le pied de page et la page de
-- questions de Nadia : une phrase posée par le préréglage « Mode », que rien
-- dans son backoffice ne montrait ni n'enlevait. Elle échange sous 3 jours.
-- Et son adresse, donnée pour les mentions légales, était devenue sur la page
-- Contact un magasin avec son itinéraire : elle vend de chez elle.
--
--   · « legal.echanges » : les échanges et retours acceptés, écrits par la
--     boutique (Informations légales, à côté de la rétractation). Pas encore
--     écrit (null) : le texte de l'apparence sert toujours, rien ne change
--     pour une boutique existante. Écrit vide : rien n'est promis ;
--   · les métiers ne posent plus ce texte : il devient l'exemple montré dans
--     l'aide du champ. Une boutique clonée ne le reprend pas non plus ;
--   · « contact.adresse_visite » : « On peut venir me voir à cette adresse ».
--     Allumé au départ (une boutique existante garde sa page Contact) ; une
--     boutique créée par la console part éteinte. Les mentions légales, elles,
--     gardent l'adresse : la loi la demande ;
--   · les pages composées au backoffice (questions, livraison et retours)
--     lisaient les réglages par la vitrine, qui ne rend rien avant
--     l'ouverture : écrites en préparation, le moment où on les écrit, elles
--     ignoraient tout ce que la boutique venait de régler.
-- =====================================================================

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('legal.echanges', 'texte', null, 'null', 'legal', null, true, 'Échanges et retours',
   'Ce que la boutique accepte après la livraison, en plus de la rétractation. Au pied de page, sur les fiches, dans les conditions de vente et les pages composées. Pas encore écrit = le texte de l''apparence, s''il y en a un. Vide = rien n''est promis.', 57),
  ('contact.adresse_visite', 'booleen', null, 'true', 'vitrine', null, true, 'On peut venir me voir à cette adresse',
   'Oui = l''adresse du siège paraît sur la page Contact, avec « Voir l''itinéraire ». Non = elle reste dans les mentions légales et les conditions, que la loi demande.', 44);

update plateforme.metiers m
   set definition = jsonb_set(m.definition #- '{textes,politique_retour_fr}', '{exemple_echanges}', m.definition #> '{textes,politique_retour_fr}')
 where m.definition #> '{textes,politique_retour_fr}' is not null;

CREATE OR REPLACE FUNCTION private.valide_reglages_legaux()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.cle = 'legal.retractation_jours'
     and ((new.valeur #>> '{}')::numeric < 10 or (new.valeur #>> '{}')::numeric > 60) then
    raise exception 'Le délai de rétractation compte de 10 à 60 jours ouvrables (loi n° 2000-83 : 10 au moins)'
      using errcode = 'check_violation', hint = 'limite';
  end if;
  if new.cle = 'legal.email' and new.valeur #>> '{}' <> ''
     and (new.valeur #>> '{}') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse électronique illisible' using errcode = 'check_violation', hint = 'email';
  end if;
  if new.cle like 'legal.%' and jsonb_typeof(new.valeur) = 'string' and char_length(new.valeur #>> '{}') > (case when new.cle = 'legal.echanges' then 400 else 300 end) then
    raise exception 'Texte trop long (% caractères au plus)', case when new.cle = 'legal.echanges' then 400 else 300 end using errcode = 'check_violation', hint = 'limite';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.console_cloner_configuration(p_acteur uuid, p_source uuid, p_cible uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t        public.themes;
  v_map    jsonb := '{}'::jsonb;
  v_zones  jsonb := '{}'::jsonb;
  v_attrs  jsonb := '{}'::jsonb;
  r        record;
  v_id     uuid;
  n_reg    integer := 0;
  n_cat    integer := 0;
  n_zon    integer := 0;
  n_att    integer := 0;
begin
  perform private.console_exige_admin(p_acteur);
  if p_source = p_cible then
    raise exception 'Une boutique ne se clone pas dans elle-même' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_source)
     or not exists (select 1 from plateforme.boutiques b where b.id = p_cible) then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.produits p where p.boutique_id = p_cible)
     or exists (select 1 from public.categories c where c.boutique_id = p_cible) then
    raise exception 'La boutique d''arrivée n''est pas vide : la configuration ne se clone que dans une boutique neuve'
      using errcode = 'check_violation', hint = 'non_vide';
  end if;

  -- L'apparence, sans images : celles de la source restent les siennes.
  select * into t from public.themes x where x.boutique_id = p_source;
  if found then
    update public.themes set code = t.code, couleurs = t.couleurs, polices = t.polices, style = t.style,
           -- Ce que la source accepte de reprendre l'engage, elle : la copie écrit le sien.
           textes = t.textes - 'politique_retour_fr' - 'politique_retour_ar'
     where boutique_id = p_cible;
  end if;

  -- Les réglages, sans l'identité de la source.
  insert into public.reglages (boutique_id, cle, valeur)
  select p_cible, r2.cle, r2.valeur from public.reglages r2
   where r2.boutique_id = p_source
     and r2.cle !~ '^(legal|contact|pub|retrait|paiement)\.'
     and r2.cle not in ('catalogue.revendeur_officiel', 'commande.prefixe_numero', 'vitrine.annonce')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
  get diagnostics n_reg = row_count;

  -- La livraison.
  for r in select * from public.zones_livraison z where z.boutique_id = p_source order by z.position, z.created_at loop
    insert into public.zones_livraison (boutique_id, nom_fr, nom_ar, frais_millimes, delai_jours_min, delai_jours_max, actif, position)
    values (p_cible, r.nom_fr, r.nom_ar, r.frais_millimes, r.delai_jours_min, r.delai_jours_max, r.actif, r.position)
    returning id into v_id;
    v_zones := v_zones || jsonb_build_object(r.id::text, v_id);
    n_zon := n_zon + 1;
  end loop;
  insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
  select p_cible, zg.gouvernorat_code, (v_zones ->> zg.zone_id::text)::uuid
    from public.zones_gouvernorats zg where zg.boutique_id = p_source and v_zones ? zg.zone_id::text;
  insert into public.tranches_poids (boutique_id, jusqu_a_grammes, supplement_millimes)
  select p_cible, tp.jusqu_a_grammes, tp.supplement_millimes from public.tranches_poids tp where tp.boutique_id = p_source;

  -- Les rayons, les parents d'abord (sans leurs images).
  for r in
    with recursive arbre as (
      select c.*, 0 as profondeur from public.categories c where c.boutique_id = p_source and c.parent_id is null
      union all
      select c.*, a.profondeur + 1 from public.categories c join arbre a on c.parent_id = a.id where c.boutique_id = p_source
    )
    select * from arbre order by profondeur, position
  loop
    insert into public.categories (boutique_id, parent_id, slug, nom_fr, nom_ar, description_fr, description_ar, position, actif)
    values (p_cible, case when r.parent_id is null then null else (v_map ->> r.parent_id::text)::uuid end,
            r.slug, r.nom_fr, r.nom_ar, r.description_fr, r.description_ar, r.position, r.actif)
    returning id into v_id;
    v_map := v_map || jsonb_build_object(r.id::text, v_id);
    n_cat := n_cat + 1;
  end loop;

  -- Les caractéristiques, et leurs rayons.
  for r in select * from public.attributs a where a.boutique_id = p_source order by a.position, a.created_at loop
    insert into public.attributs (boutique_id, cle, label_fr, label_ar, unite, type, filtrable, en_carte, position)
    values (p_cible, r.cle, r.label_fr, r.label_ar, r.unite, r.type, r.filtrable, r.en_carte, r.position)
    returning id into v_id;
    v_attrs := v_attrs || jsonb_build_object(r.id::text, v_id);
    n_att := n_att + 1;
  end loop;
  insert into public.rayon_attributs (boutique_id, categorie_id, attribut_id)
  select p_cible, (v_map ->> ra.categorie_id::text)::uuid, (v_attrs ->> ra.attribut_id::text)::uuid
    from public.rayon_attributs ra
   where ra.boutique_id = p_source and v_map ? ra.categorie_id::text and v_attrs ? ra.attribut_id::text;

  perform private.console_trace(p_acteur, p_cible, 'boutique.cloner', p_source::text, null,
    jsonb_build_object('source', (select b.slug from plateforme.boutiques b where b.id = p_source),
                       'reglages', n_reg, 'rayons', n_cat, 'zones', n_zon, 'caracteristiques', n_att));
  return jsonb_build_object('reglages', n_reg, 'rayons', n_cat, 'zones', n_zon, 'caracteristiques', n_att);
end;
$function$;

CREATE OR REPLACE FUNCTION public.console_creer_boutique(p_acteur uuid, p_slug text, p_nom text, p_hote text, p_theme text DEFAULT 'editorial'::text, p_langue text DEFAULT 'fr'::text, p_type text DEFAULT 'personnalise'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id   uuid;
  v_hote text := lower(btrim(p_hote));
begin
  perform private.console_exige_admin(p_acteur);
  if btrim(coalesce(p_nom, '')) = '' then
    raise exception 'Le nom de la boutique est obligatoire' using errcode = 'check_violation';
  end if;
  if p_type not in ('personnalise', 'sous_domaine') then
    raise exception 'Genre de domaine inconnu' using errcode = '22023';
  end if;
  if exists (select 1 from plateforme.domaines d where d.hote = v_hote) then
    raise exception 'Le domaine % mène déjà à une autre boutique', v_hote using errcode = 'unique_violation', hint = 'hote';
  end if;

  insert into plateforme.boutiques (slug, nom, langue_defaut, langues_actives)
  values (lower(btrim(p_slug)), btrim(p_nom), p_langue, array[p_langue])
  returning id into v_id;

  insert into plateforme.domaines (hote, boutique_id, type, principal)
  values (v_hote, v_id, p_type::plateforme.type_domaine, true);

  insert into public.themes (boutique_id, code, updated_by)
  values (v_id, p_theme, p_acteur);

  -- Une commande ne passe pas en silence : l'équipe et la cliente reçoivent un e-mail, et la cliente
  -- peut annuler tant que la boutique n'a pas confirmé.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  select v_id, k.cle, 'true'::jsonb, p_acteur
    from unnest(array['commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client']) k(cle);

  -- Beaucoup vendent de chez eux : l'adresse du siège ne devient un lieu où venir que si la boutique le dit.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  values (v_id, 'contact.adresse_visite', 'false'::jsonb, p_acteur);

  perform private.console_trace(p_acteur, v_id, 'boutique.creer', lower(btrim(p_slug)), null,
    jsonb_build_object('nom', btrim(p_nom), 'hote', v_hote, 'type', p_type, 'theme', p_theme, 'langue', p_langue));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_reglages(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    -- L'exemple du métier de la boutique (le préréglage de sa création), montré dans l'aide, jamais publié.
    'exemple_echanges', (select m.definition ->> 'exemple_echanges'
                           from plateforme.journal_audit ja
                           join plateforme.metiers m on m.code = ja.cible
                          where ja.boutique_id = p_boutique_id and ja.action = 'boutique.metier'
                          order by ja.at desc limit 1),
    'reglages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'cle', c.cle, 'valeur', coalesce(r.valeur, c.defaut), 'defaut', c.defaut, 'personnalise', r.cle is not null,
               'type', c.type_valeur, 'choix', c.choix_possibles, 'groupe', c.groupe, 'module', c.module,
               'module_actif', c.module is null or exists (select 1 from plateforme.modules_actifs ma
                                                           where ma.boutique_id = p_boutique_id and ma.module = c.module and ma.actif),
               'modifiable', c.modifiable_boutique,
               'libelle', c.libelle_fr, 'description', c.description_fr,
               'modifie_le', r.updated_at, 'modifie_par', (select u.email from auth.users u where u.id = r.updated_by))
             order by c.groupe, c.position, c.cle)
        from plateforme.reglages_catalogue c
        left join public.reglages r on r.boutique_id = p_boutique_id and r.cle = c.cle), '[]'::jsonb),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', z.id, 'nom', coalesce(z.nom_fr, z.nom_ar), 'frais', z.frais_millimes,
               'delai_min', z.delai_jours_min, 'delai_max', z.delai_jours_max, 'actif', z.actif,
               'gouvernorats', (select count(*) from public.zones_gouvernorats zg
                                 where zg.boutique_id = p_boutique_id and zg.zone_id = z.id))
             order by z.position, z.created_at)
        from public.zones_livraison z where z.boutique_id = p_boutique_id), '[]'::jsonb),
    'tranches', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'jusqu_a_grammes', t.jusqu_a_grammes, 'supplement', t.supplement_millimes)
                       order by t.jusqu_a_grammes nulls last)
        from public.tranches_poids t where t.boutique_id = p_boutique_id), '[]'::jsonb),
    'gouvernorats', coalesce((
      select jsonb_agg(jsonb_build_object('code', g.code, 'nom', g.nom_fr, 'zone_id', zg.zone_id) order by g.position)
        from public.gouvernorats g
        left join public.zones_gouvernorats zg on zg.boutique_id = p_boutique_id and zg.gouvernorat_code = g.code
       where g.actif), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(x order by x ->> 'le' desc) from (
        select jsonb_build_object('le', ja.at, 'action', ja.action, 'cible', ja.cible, 'avant', ja.avant, 'apres', ja.apres,
                                  'auteur', (select u.email from auth.users u where u.id = ja.acteur)) as x
          from plateforme.journal_audit ja
         where ja.boutique_id = p_boutique_id and ja.action like 'reglages.%'
         order by ja.at desc limit 15) j), '[]'::jsonb)
  );
end;
$function$;

-- Les réglages publics et les modules, boutique ouverte ou non : la vitrine garde sa condition, le backoffice non.
create function private.configuration_boutique(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reglages', coalesce((
      select jsonb_object_agg(c.cle, case when private.droit(b.id, c.cle) then coalesce(r.valeur, c.defaut) else c.defaut end)
      from plateforme.reglages_catalogue c
      left join public.reglages r on r.boutique_id = b.id and r.cle = c.cle
      where c.public
        and (c.module is null or exists (
          select 1 from plateforme.modules_actifs ma
          where ma.boutique_id = b.id and ma.module = c.module and ma.actif))
    ), '{}'::jsonb),
    'modules', coalesce((
      select jsonb_agg(ma.module order by ma.module)
      from plateforme.modules_actifs ma
      where ma.boutique_id = b.id and ma.actif
    ), '[]'::jsonb)
  )
  from plateforme.boutiques b
  where b.id = p_boutique_id;
$$;
comment on function private.configuration_boutique(uuid) is
  'Les réglages publics et les modules actifs d''une boutique, ouverte ou en préparation. La vitrine passe par public.configuration_publique, qui ne rend rien d''une boutique fermée.';
revoke execute on function private.configuration_boutique(uuid) from public, anon, authenticated;

create or replace function public.configuration_publique(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.configuration_boutique(b.id) from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active';
$$;

create or replace function public.gestion_cadre(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return private.cadre_boutique(p_boutique_id) || jsonb_build_object('configuration', private.configuration_boutique(p_boutique_id));
end;
$$;
