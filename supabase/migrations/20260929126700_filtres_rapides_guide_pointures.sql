-- =====================================================================
-- LES LISTES ET LES FICHES — le filtre rapide, le guide des pointures,
-- la galerie « une photo en grand »
--
-- Trois gestes de vente d'une boutique de souliers ou de valises, chacun
-- en réglage, éteint par défaut :
--   · `catalogue.filtres_rapides` : la pointure (la taille, le format) en
--     pastilles au-dessus de chaque rayon — un geste pour ne voir que la
--     sienne, sans ouvrir la feuille des filtres ;
--   · `catalogue.guide_pointures` : sous le choix de la pointure d'un
--     soulier, la longueur de pied de chaque pointure et comment se
--     mesurer ;
--   · le style gagne « galerie » (« mosaique », les photos de la fiche
--     deux par deux ; « vedette », la première en grand et les autres en
--     vignettes à côté) : avec des couleurs, on voit laquelle on a
--     choisie. Sans la clé, rien ne change.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('catalogue.filtres_rapides', 'booleen', null, 'false', 'catalogue', null, true,
     'Filtre rapide au-dessus des listes',
     'La pointure, la taille ou le format, en pastilles au-dessus de chaque rayon : un geste pour ne voir que sa pointure, sans ouvrir les filtres.', 69),
  ('catalogue.guide_pointures', 'booleen', null, 'false', 'catalogue', null, true,
     'Guide des pointures',
     'Sur la fiche d''un soulier, sous le choix de la pointure : la longueur de pied de chaque pointure, et comment se mesurer.', 70);

create or replace function private.valide_apparence(p_couleurs jsonb, p_polices jsonb, p_style jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  e record;
  v_permis jsonb := '{
    "coins": ["droits", "doux", "arrondis", "ronds"],
    "boutons": ["pleins", "contour", "pilule"],
    "teinte": ["encre", "accent"],
    "cartes": ["nues", "cadre", "ombre"],
    "photos": ["4-5", "1-1", "3-4"],
    "titres": ["sobre", "ample", "immense"],
    "casse": ["normale", "majuscules"],
    "densite": ["serree", "normale", "aeree"],
    "mode": ["clair", "sombre"],
    "animations": ["oui", "non", "expressives"],
    "allure": ["classique", "contemporaine"],
    "fonds": ["tels", "fondus"],
    "galerie": ["mosaique", "vedette"]
  }'::jsonb;
begin
  -- Couleurs : 13 jetons connus, #RRGGBB.
  if jsonb_typeof(p_couleurs) is distinct from 'object' then
    raise exception 'themes.couleurs : un objet est attendu' using errcode = 'check_violation';
  end if;
  for e in select * from jsonb_each(p_couleurs) loop
    if e.key not in ('fond', 'surface', 'surface_2', 'filet', 'filet_fort', 'contour_champ',
                     'encre', 'encre_doux', 'accent', 'accent_clair', 'succes', 'erreur', 'alerte') then
      raise exception 'themes.couleurs : jeton inconnu « % »', e.key using errcode = 'check_violation';
    end if;
    if jsonb_typeof(e.value) <> 'string' or (e.value #>> '{}') !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'themes.couleurs : « % » doit valoir #RRGGBB', e.key using errcode = 'check_violation';
    end if;
  end loop;

  -- Polices : les familles servies par l'application.
  if jsonb_typeof(p_polices) is distinct from 'object' then
    raise exception 'themes.polices : un objet est attendu' using errcode = 'check_violation';
  end if;
  for e in select * from jsonb_each(p_polices) loop
    if not ((e.key = 'titres' and e.value in ('"instrument-serif"', '"instrument-sans"', '"archivo"', '"young-serif"', '"plex-sans"',
                                              '"bodoni-moda"', '"fraunces"', '"syne"', '"space-grotesk"', '"manrope"', '"dm-sans"'))
            or (e.key = 'texte' and e.value in ('"instrument-sans"', '"archivo"', '"plex-sans"', '"manrope"', '"dm-sans"'))) then
      raise exception 'themes.polices : « % » = % n''est pas une police disponible', e.key, e.value
        using errcode = 'check_violation';
    end if;
  end loop;

  -- Style : des clés et des valeurs de la liste.
  if jsonb_typeof(p_style) is distinct from 'object' then
    raise exception 'themes.style : un objet est attendu' using errcode = 'check_violation';
  end if;
  for e in select * from jsonb_each(p_style) loop
    if not v_permis ? e.key then
      raise exception 'themes.style : réglage inconnu « % »', e.key using errcode = 'check_violation';
    end if;
    if jsonb_typeof(e.value) <> 'string' or not (v_permis -> e.key) ? (e.value #>> '{}') then
      raise exception 'themes.style : « % » ne peut valoir %', e.key, e.value using errcode = 'check_violation';
    end if;
  end loop;
end;
$$;
