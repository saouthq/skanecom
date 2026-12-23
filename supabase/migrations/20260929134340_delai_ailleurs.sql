-- =====================================================================
-- SkanEcom · le délai de livraison de « partout ailleurs »
-- (testeurs du 23/12 : N034, N039, N049)
-- =====================================================================
-- Nadia livre le Sahel en 1 à 2 jours et n'a rien dit des vingt et un autres
-- gouvernorats. Sa vitrine, la page de questions composée pour elle et les
-- données lues par Google annonçaient « Livré en 1 à 2 jours ouvrés, partout
-- en Tunisie ». Pour corriger, elle devait créer une zone « Reste de la
-- Tunisie » et y ranger vingt et un gouvernorats un par un.
--
--   · « livraison.delai_ailleurs » (« 2-4 », vide au départ) : le délai des
--     gouvernorats sans zone, ou dont la zone n'a pas de délai. Il se règle à
--     côté du tarif ; la commande l'annonce comme celui d'une zone ;
--   · le cadre de la vitrine donne les gouvernorats de chaque zone : elle
--     n'annonce un délai pour toute la Tunisie que si chacun en a un, et
--     sinon dit pour qui il vaut ;
--   · le cadre dit de quand datent les textes légaux : « Version du 29
--     septembre 2026 » se lisait sur une boutique née le 23 décembre.
--
-- Une boutique dont tous les gouvernorats ont un délai ne voit rien changer.
-- =====================================================================

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('livraison.delai_ailleurs', 'texte', null, '""', 'livraison', null, true, 'Délai partout ailleurs (jours ouvrés)',
   'Pour un gouvernorat sans zone, ou dont la zone n''a pas de délai. « 2-4 » = de 2 à 4 jours ouvrés. Vide = la vitrine n''annonce que les délais des zones, chacun pour ses gouvernorats.', 11);

create function private.valide_reglages_delai()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v text := new.valeur #>> '{}';
begin
  if v <> '' and (v !~ '^[0-9]{1,2}-[0-9]{1,2}$' or split_part(v, '-', 2)::integer > 60
                  or split_part(v, '-', 1)::integer > split_part(v, '-', 2)::integer) then
    raise exception 'Délai invalide : de 0 à 60 jours, le plus long après le plus court' using errcode = 'check_violation', hint = 'delai';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_delai() from public, anon, authenticated;
create trigger reglages_valide_delai before insert or update on public.reglages
  for each row when (new.cle = 'livraison.delai_ailleurs') execute function private.valide_reglages_delai();

create function private.delai_ailleurs(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('delai_jours_min', split_part(x.v, '-', 1)::integer, 'delai_jours_max', split_part(x.v, '-', 2)::integer)
    from (select private.reglage(p_boutique_id, 'livraison.delai_ailleurs') #>> '{}' as v) x
   where x.v ~ '^[0-9]{1,2}-[0-9]{1,2}$';
$$;
comment on function private.delai_ailleurs(uuid) is
  'Le délai des gouvernorats sans zone, ou dont la zone n''a pas de délai (réglage livraison.delai_ailleurs), dans la forme d''une zone ; rien s''il n''est pas réglé.';
revoke execute on function private.delai_ailleurs(uuid) from public, anon, authenticated;

-- Le chiffrage d'un panier : la zone du gouvernorat, et son délai ou celui de « partout ailleurs ».
CREATE OR REPLACE FUNCTION private.chiffre_sans_lots(p_boutique_id uuid, p_lignes jsonb, p_gouvernorat text, p_retrait boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lignes      jsonb;
  v_sous_total  bigint;
  v_complet     boolean;
  v_gouv        public.gouvernorats;
  v_frais       bigint;
  v_seuil       bigint := (private.reglage(p_boutique_id, 'livraison.seuil_gratuite_millimes') #>> '{}')::bigint;
  v_zone        jsonb;
  v_retrait     jsonb;
  v_poids       integer;
  v_supplement  bigint := 0;
  v_pro         boolean := private.est_pro(p_boutique_id);
  v_economie    bigint;
  v_designe     text := nullif(current_setting('skanecom.devis_id', true), '');
  v_devis_id    uuid;
  v_devis_frais bigint;
  v_precommandes boolean := private.precommandes_actif(p_boutique_id);
begin
  -- Un devis ne vaut que s'il est envoyé, à son client connecté.
  if v_designe ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select d.id, d.frais_livraison_millimes into v_devis_id, v_devis_frais
      from public.devis d
      join public.clients cl on cl.boutique_id = d.boutique_id and cl.id = d.client_id
     where d.boutique_id = p_boutique_id and d.id = v_designe::uuid and d.statut = 'envoye'
       and cl.user_id = auth.uid() and auth.uid() is not null;
  end if;

  with demandees as (
    select d.variante_id, d.quantite from private.lignes_panier(p_lignes) d
  ), lues as (
    select d.variante_id, d.quantite,
           coalesce(v.actif and p.publie, false) as vendable,
           v.stock, v.sku, p.slug, v.poids_grammes,
           v.prix_millimes as prix_public,
           -- Le prix du devis ; sinon le prix pro, pour un pro (jamais plus
           -- cher que le prix public) ; sinon le prix public.
           case when dl.id is not null then dl.prix_devis_millimes
                when v_pro then least(coalesce(pp.prix_millimes, v.prix_millimes), v.prix_millimes)
                else v.prix_millimes end as prix_millimes,
           coalesce(v.quantite_min, 1) as quantite_min,
           pre.arrivage_id, pre.date_prevue, pre.capacite,
           dl.id is not null as au_devis,
           -- Le palier le plus haut qui ne dépasse pas la quantité (hors devis).
           case when dl.id is null then pal.quantite end as palier,
           case when dl.id is null then pal.prix_millimes end as palier_prix,
           coalesce(p.nom_fr, p.nom_ar) as produit_nom,
           (select string_agg(v.options ->> o.cle, ' · ' order by o.position, o.cle)
              from public.produit_options o
             where o.boutique_id = v.boutique_id and o.produit_id = v.produit_id
               and v.options ? o.cle) as libelle,
           coalesce(v.image_chemin,
             (select i.chemin from public.produit_images i
               where i.boutique_id = v.boutique_id and i.produit_id = v.produit_id
               order by (i.variante_id is not distinct from v.id) desc, i.position, i.created_at
               limit 1)) as image
    from demandees d
    left join public.variantes v on v.boutique_id = p_boutique_id and v.id = d.variante_id
    left join public.produits  p on p.boutique_id = v.boutique_id and p.id = v.produit_id
    left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
    left join public.devis_lignes dl on v_devis_id is not null and dl.boutique_id = v.boutique_id
                                     and dl.devis_id = v_devis_id and dl.variante_id = v.id
                                     and dl.quantite = d.quantite and dl.prix_devis_millimes is not null
    left join lateral (
      select q.quantite, q.prix_millimes from public.prix_quantite q
       where q.boutique_id = v.boutique_id and q.produit_id = v.produit_id and q.quantite <= d.quantite
       order by q.quantite desc limit 1
    ) pal on true
    -- Épuisée, la déclinaison se précommande sur le premier arrivage attendu
    -- qui l'apporte (réglage catalogue.precommandes), dans la limite de ce qui reste.
    left join lateral (
      select a.id as arrivage_id, a.date_prevue, private.capacite_precommande(v.boutique_id, v.id) as capacite
        from public.arrivage_lignes al
        join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id and a.statut = 'attendu'
       where v_precommandes and v.stock < coalesce(v.quantite_min, 1)
         and al.boutique_id = v.boutique_id and al.variante_id = v.id
       order by a.date_prevue, a.created_at, a.id
       limit 1
    ) pre on true
  ), chiffrees as (
    -- Le total de la ligne : au palier, au prorata, s'il est moins cher.
    select l.*,
           (l.vendable and l.arrivage_id is not null and coalesce(l.capacite, 0) >= l.quantite_min) as precommande,
           l.prix_millimes * l.quantite as total_sans_palier,
           least(l.prix_millimes * l.quantite,
                 coalesce(round(l.palier_prix::numeric * l.quantite / l.palier)::bigint, l.prix_millimes * l.quantite)) as total
      from lues l
  )
  select
    jsonb_agg(jsonb_build_object(
      'variante_id',            l.variante_id,
      'disponible',             (l.vendable and l.stock > 0 and l.stock >= l.quantite_min) or l.precommande,
      'quantite',               l.quantite,
      'quantite_disponible',    case when l.precommande then least(l.quantite, l.capacite)
                                     when l.vendable and l.stock >= l.quantite_min then least(l.quantite, l.stock) else 0 end,
      'quantite_min',           case when l.vendable then l.quantite_min end,
      'precommande',            case when l.precommande then jsonb_build_object('arrivage_id', l.arrivage_id, 'date_prevue', l.date_prevue) end,
      'produit_nom',            case when l.vendable then l.produit_nom end,
      'produit_slug',           case when l.vendable then l.slug end,
      'variante_libelle',       case when l.vendable then l.libelle end,
      'sku',                    case when l.vendable then l.sku end,
      'image',                  case when l.vendable then l.image end,
      'prix_unitaire_millimes', case when l.vendable then
                                  case when l.total < l.total_sans_palier then round(l.total::numeric / l.quantite)::bigint
                                       else l.prix_millimes end end,
      'prix_public_millimes',   case when l.vendable and l.prix_millimes < l.prix_public then l.prix_public end,
      'palier',                 case when l.vendable and l.total < l.total_sans_palier then l.palier end,
      'total_sans_palier_millimes', case when l.vendable and l.total < l.total_sans_palier then l.total_sans_palier end,
      'total_ligne_millimes',   case when l.vendable then l.total end
    ) order by l.produit_nom nulls last, l.sku, l.variante_id),
    coalesce(sum(case when l.vendable then l.total end), 0),
    -- Au devis : chaque ligne doit en être (mêmes articles, mêmes quantités).
    bool_and(l.vendable and (l.stock >= l.quantite or (l.precommande and l.capacite >= l.quantite))
             and l.quantite >= l.quantite_min and (v_devis_id is null or l.au_devis)),
    coalesce(sum(case when l.vendable then coalesce(l.poids_grammes, 0) * l.quantite end), 0)::integer,
    coalesce(sum(case when l.vendable then (l.prix_public - l.prix_millimes) * l.quantite end), 0)
  into v_lignes, v_sous_total, v_complet, v_poids, v_economie
  from chiffrees l;

  if p_retrait then
    -- Retrait en magasin : gratuit, au magasin de la boutique.
    v_retrait := private.retrait_propose(p_boutique_id);
    if v_retrait is null then
      raise exception 'Le retrait en magasin n''est pas proposé par cette boutique'
        using errcode = 'check_violation', hint = 'retrait';
    end if;
    v_frais := 0;
  elsif p_gouvernorat is not null then
    select * into v_gouv from public.gouvernorats g where g.code = p_gouvernorat and g.actif;
    if not found then
      raise exception 'Gouvernorat inconnu' using errcode = 'check_violation', hint = 'adresse';
    end if;
    v_frais := public.frais_livraison_millimes(p_boutique_id, v_gouv.code, v_sous_total, v_poids);
    v_supplement := case when v_frais > 0 then private.supplement_poids(p_boutique_id, v_poids) else 0 end;
    select jsonb_build_object('nom_fr', z.nom_fr, 'nom_ar', z.nom_ar,
                              'delai_jours_min', z.delai_jours_min, 'delai_jours_max', z.delai_jours_max)
      into v_zone
      from public.zones_gouvernorats zg
      join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
     where zg.boutique_id = p_boutique_id and zg.gouvernorat_code = v_gouv.code;
    -- Hors de toute zone, ou dans une zone sans délai : le délai de « partout ailleurs ».
    if v_zone ->> 'delai_jours_min' is null or v_zone ->> 'delai_jours_max' is null then
      v_zone := coalesce(v_zone, '{}'::jsonb) || coalesce(private.delai_ailleurs(p_boutique_id), '{}'::jsonb);
      if v_zone = '{}'::jsonb then
        v_zone := null;
      elsif not v_zone ? 'nom_fr' then
        v_zone := v_zone || '{"nom_fr": null, "nom_ar": null}'::jsonb;
      end if;
    end if;
  end if;
  -- Les frais fixés par le devis remplacent ceux de la boutique (à domicile).
  if v_devis_id is not null and v_devis_frais is not null and not p_retrait then
    v_frais := v_devis_frais;
    v_supplement := 0;
  end if;

  return jsonb_build_object(
    'lignes',                   v_lignes,
    'complet',                  v_complet,
    'sous_total_millimes',      v_sous_total,
    'seuil_gratuite_millimes',  case when v_seuil > 0 and v_devis_id is null then v_seuil end,
    'gouvernorat',              case when v_gouv.code is not null then
                                  jsonb_build_object('code', v_gouv.code, 'nom_fr', v_gouv.nom_fr, 'nom_ar', v_gouv.nom_ar) end,
    'zone',                     v_zone,
    'mode',                     case when p_retrait then 'retrait' else 'domicile' end,
    'retrait',                  v_retrait,
    'frais_livraison_millimes', v_frais,
    'poids_grammes',            v_poids,
    'supplement_poids_millimes', v_supplement,
    'tarif',                    case when v_devis_id is not null then 'devis' when v_pro then 'pro' else 'public' end,
    'economie_pro_millimes',    case when v_pro and v_devis_id is null and v_economie > 0 then v_economie end,
    'total_millimes',           v_sous_total + v_frais,
    -- Une ligne en précommande : la commande part à l'arrivage le plus tardif.
    'precommande',              (select jsonb_build_object('date_prevue', max((x #>> '{precommande,date_prevue}')::date))
                                   from jsonb_array_elements(coalesce(v_lignes, '[]'::jsonb)) x
                                  where jsonb_typeof(x -> 'precommande') = 'object'
                                 having count(*) > 0)
  );
end;
$function$;

-- Le cadre de la vitrine : les gouvernorats de chaque zone, et le jour des textes légaux.
CREATE OR REPLACE FUNCTION private.cadre_boutique(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'boutique', jsonb_build_object(
      'id', b.id, 'slug', b.slug, 'nom', b.nom,
      'langue_defaut', b.langue_defaut, 'langues_actives', b.langues_actives, 'devise', b.devise,
      'hote_principal', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal),
      'nb_produits', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie)),
    'configuration', public.configuration_publique(b.id),
    'theme', (select to_jsonb(t) - 'boutique_id' - 'updated_by' from public.themes t where t.boutique_id = b.id),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'parent_id', c.parent_id, 'slug', c.slug,
               'nom_fr', c.nom_fr, 'nom_ar', c.nom_ar,
               'description_fr', c.description_fr, 'description_ar', c.description_ar,
               'meta_titre_fr', c.meta_titre_fr, 'meta_description_fr', c.meta_description_fr,
               'image_chemin', c.image_chemin, 'position', c.position,
               'nb_produits', (select count(*) from public.produits p
                                where p.boutique_id = b.id and p.categorie_id = c.id and p.publie))
             order by c.position, c.slug)
      from public.categories c where c.boutique_id = b.id and c.actif), '[]'::jsonb),
    'zones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom_fr', z.nom_fr, 'nom_ar', z.nom_ar, 'frais_millimes', z.frais_millimes,
               'delai_jours_min', z.delai_jours_min, 'delai_jours_max', z.delai_jours_max,
               -- Ses gouvernorats : la vitrine dit pour qui vaut un délai, et une zone vide ne compte pour personne.
               'gouvernorats', coalesce((select jsonb_agg(g.nom_fr order by g.position)
                                           from public.zones_gouvernorats zg
                                           join public.gouvernorats g on g.code = zg.gouvernorat_code
                                          where zg.boutique_id = z.boutique_id and zg.zone_id = z.id), '[]'::jsonb))
             order by z.position)
      from public.zones_livraison z where z.boutique_id = b.id and z.actif), '[]'::jsonb),
    -- Un gouvernorat hors de toute zone active paie le tarif fixe : la fiche
    -- produit compte ce tarif dans la fourchette qu'elle annonce.
    'hors_zone', exists (
      select 1 from public.gouvernorats g
       where not exists (select 1 from public.zones_gouvernorats zg
                           join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
                          where zg.boutique_id = b.id and zg.gouvernorat_code = g.code)),
    -- Le supplément au poids, s'il est en vigueur (conditions de vente, tunnel).
    'tranches_poids', case when coalesce((private.reglage(b.id, 'livraison.supplement_poids') #>> '{}')::boolean, false) then
      coalesce((select jsonb_agg(jsonb_build_object('jusqu_a_grammes', t.jusqu_a_grammes, 'supplement_millimes', t.supplement_millimes)
                                 order by t.jusqu_a_grammes nulls last)
                  from public.tranches_poids t where t.boutique_id = b.id), '[]'::jsonb) end,
    -- Les pages publiées, dans l'ordre de la boutique.
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('slug', p.slug, 'titre_fr', p.titre_fr, 'titre_ar', p.titre_ar,
                                          'genre', p.genre, 'dans_pied', p.dans_pied)
             order by p.position, p.titre_fr)
      from public.pages_boutique p where p.boutique_id = b.id and p.publie), '[]'::jsonb),
    -- Les conseils publiés : combien (le pied de page, le menu y mènent dès le premier).
    'conseils', (select count(*) from public.conseils c where c.boutique_id = b.id and c.publie),
    -- Le jour des textes légaux : celui du modèle, ou d'un réglage qui les compose s'il est venu après.
    'textes_legaux_le', greatest(
      private.modele_legal()::date,
      (b.created_at at time zone 'Africa/Tunis')::date,
      (select max((r.updated_at at time zone 'Africa/Tunis')::date) from public.reglages r
        where r.boutique_id = b.id
          and (r.cle ~ '^(legal|livraison|retrait|paiement)\.'
               or r.cle in ('compte.obligatoire', 'compte.verification', 'commande.mode_confirmation',
                            'sav.garantie_mois', 'contact.telephone', 'contact.whatsapp'))),
      (select max((z.updated_at at time zone 'Africa/Tunis')::date) from public.zones_livraison z where z.boutique_id = b.id))
  )
  from plateforme.boutiques b
  where b.id = p_boutique_id;
$function$;
