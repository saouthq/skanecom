-- =====================================================================
-- LA SECTION « PARTENAIRES » DE L'ACCUEIL (30/11)
-- =====================================================================
-- Une rangée de logos — les marques que la boutique distribue, ses
-- partenaires — chacun son nom (lu par les lecteurs d'écran) et, s'il le
-- faut, un lien DANS la boutique (le rayon de la marque). Un à douze logos.
-- Ils prennent la forme des bannières (clé « diapos » : image, textes,
-- lien) : private.photos_sections les compte déjà, un logo encore employé
-- ne quitte pas le dépôt. Seule la validation change : le type
-- « partenaires », et douze diapos au plus pour lui (cinq pour les
-- bannières). Définition reprise de la migration …_structure_studio.
-- =====================================================================

create or replace function private.valide_sections(p_boutique_id uuid, p_sections jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb;
  d jsonb;
begin
  if p_sections is null then
    return;
  end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) > 12 then
    raise exception 'themes.sections : une liste de 12 sections au plus est attendue' using errcode = 'check_violation';
  end if;
  for s in select * from jsonb_array_elements(p_sections) loop
    if jsonb_typeof(s) <> 'object'
       or coalesce(s ->> 'type', '') not in ('hero', 'rayons', 'selection', 'editorial', 'engagements', 'texte',
                                             'avis', 'questions', 'marques', 'lookbook', 'piece', 'bannieres',
                                             'services', 'etapes', 'contact', 'partenaires')
       or exists (select 1 from jsonb_object_keys(s) k
                   where k not in ('type', 'textes', 'image', 'nombre', 'lien', 'rayon', 'alignement', 'tri', 'page',
                                   'points', 'produit', 'diapos')) then
      raise exception 'themes.sections : section invalide %', s using errcode = 'check_violation';
    end if;
    if s ? 'textes' then
      perform private.valide_textes(s -> 'textes', 'themes.sections.' || (s ->> 'type'));
    end if;
    if s ? 'image' then
      if jsonb_typeof(s -> 'image') <> 'object'
         or exists (select 1 from jsonb_object_keys(s -> 'image') k where k not in ('chemin', 'chemin_portrait', 'detouree'))
         or (s -> 'image' ? 'detouree' and jsonb_typeof(s -> 'image' -> 'detouree') <> 'boolean') then
        raise exception 'themes.sections : image invalide %', s -> 'image' using errcode = 'check_violation';
      end if;
      perform private.valide_chemin(p_boutique_id, s -> 'image' ->> 'chemin');
      -- Le cadrage portrait, pour les téléphones (facultatif).
      perform private.valide_chemin(p_boutique_id, s -> 'image' ->> 'chemin_portrait');
    end if;
    if s ? 'nombre' and (jsonb_typeof(s -> 'nombre') <> 'number' or (s ->> 'nombre')::numeric not between 1 and 24) then
      raise exception 'themes.sections : nombre entre 1 et 24' using errcode = 'check_violation';
    end if;
    -- Un lien reste DANS la boutique : un chemin, jamais une autre origine.
    if s ? 'lien' and (jsonb_typeof(s -> 'lien') <> 'string' or (s ->> 'lien') !~ '^/[A-Za-z0-9/_=~%.-]*$'
                       or (s ->> 'lien') like '//%' or (s ->> 'lien') like '%..%') then
      raise exception 'themes.sections : lien interne attendu (« /categorie/… »), pas %', s -> 'lien' using errcode = 'check_violation';
    end if;
    if s ? 'rayon' and (jsonb_typeof(s -> 'rayon') <> 'string' or (s ->> 'rayon') !~ '^[a-z0-9]+(-[a-z0-9]+)*$') then
      raise exception 'themes.sections : identifiant de rayon invalide %', s -> 'rayon' using errcode = 'check_violation';
    end if;
    -- Où poser le texte sur la photo d'ouverture : au début de la ligne
    -- (à gauche en français) ou à la fin, pour ne pas couvrir le sujet.
    if s ? 'alignement' and (s ->> 'type') <> 'hero' then
      raise exception 'themes.sections : l''alignement ne se règle que sur la section d''ouverture (hero)' using errcode = 'check_violation';
    end if;
    if s ? 'alignement' and (jsonb_typeof(s -> 'alignement') <> 'string' or (s ->> 'alignement') not in ('debut', 'fin')) then
      raise exception 'themes.sections : alignement « debut » ou « fin » attendu, pas %', s -> 'alignement' using errcode = 'check_violation';
    end if;
    -- L'ordre d'une sélection : celle de la boutique, ou les nouveautés.
    if s ? 'tri' and ((s ->> 'type') <> 'selection' or jsonb_typeof(s -> 'tri') <> 'string'
                      or (s ->> 'tri') not in ('selection', 'nouveautes')) then
      raise exception 'themes.sections : tri « selection » ou « nouveautes », sur une sélection seulement, pas %', s -> 'tri'
        using errcode = 'check_violation';
    end if;
    -- La page de questions d'où la section tire ses questions.
    if s ? 'page' and ((s ->> 'type') <> 'questions' or jsonb_typeof(s -> 'page') <> 'string'
                       or (s ->> 'page') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(s ->> 'page') > 60) then
      raise exception 'themes.sections : page de questions invalide %', s -> 'page' using errcode = 'check_violation';
    end if;
    -- Le lookbook : sur sa photo, six points au plus, chacun posé en pour cent
    -- de la largeur et de la hauteur, et menant à un produit (par son slug).
    if s ? 'points' then
      if (s ->> 'type') <> 'lookbook' or jsonb_typeof(s -> 'points') <> 'array' or jsonb_array_length(s -> 'points') > 6 then
        raise exception 'themes.sections : six points au plus, sur un lookbook seulement' using errcode = 'check_violation';
      end if;
      if exists (
        select 1 from jsonb_array_elements(s -> 'points') p
         where jsonb_typeof(p) <> 'object'
            or exists (select 1 from jsonb_object_keys(p) k where k not in ('x', 'y', 'produit'))
            or jsonb_typeof(p -> 'x') is distinct from 'number' or jsonb_typeof(p -> 'y') is distinct from 'number'
            or (p ->> 'x')::numeric not between 0 and 100 or (p ->> 'y')::numeric not between 0 and 100
            or jsonb_typeof(p -> 'produit') is distinct from 'string'
            or (p ->> 'produit') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p ->> 'produit') > 120
      ) then
        raise exception 'themes.sections : point de lookbook invalide (x, y entre 0 et 100, un produit)' using errcode = 'check_violation';
      end if;
    end if;
    -- Les bannières : une à cinq diapos, chacune sa photo (et son cadrage
    -- pour téléphone), ses textes, son lien — qui reste DANS la boutique.
    if s ? 'diapos' then
      -- Les partenaires : un à douze logos, sous la même forme (image, textes, lien).
      if (s ->> 'type') not in ('bannieres', 'partenaires') or jsonb_typeof(s -> 'diapos') <> 'array'
         or jsonb_array_length(s -> 'diapos') < 1
         or jsonb_array_length(s -> 'diapos') > (case when s ->> 'type' = 'partenaires' then 12 else 5 end) then
        raise exception 'themes.sections : une à cinq bannières, ou un à douze partenaires' using errcode = 'check_violation';
      end if;
      for d in select * from jsonb_array_elements(s -> 'diapos') loop
        if jsonb_typeof(d) <> 'object'
           or exists (select 1 from jsonb_object_keys(d) k where k not in ('image', 'textes', 'lien')) then
          raise exception 'themes.sections : diapo invalide %', d using errcode = 'check_violation';
        end if;
        if d ? 'textes' then
          perform private.valide_textes(d -> 'textes', 'themes.sections.' || (s ->> 'type'));
        end if;
        if d ? 'image' then
          if jsonb_typeof(d -> 'image') <> 'object'
             or exists (select 1 from jsonb_object_keys(d -> 'image') k where k not in ('chemin', 'chemin_portrait'))
             or jsonb_typeof(d -> 'image' -> 'chemin') is distinct from 'string' then
            raise exception 'themes.sections : image de diapo invalide %', d -> 'image' using errcode = 'check_violation';
          end if;
          perform private.valide_chemin(p_boutique_id, d -> 'image' ->> 'chemin');
          perform private.valide_chemin(p_boutique_id, d -> 'image' ->> 'chemin_portrait');
        end if;
        if d ? 'lien' and (jsonb_typeof(d -> 'lien') <> 'string' or (d ->> 'lien') !~ '^/[A-Za-z0-9/_=~%.-]*$'
                           or (d ->> 'lien') like '//%' or (d ->> 'lien') like '%..%') then
          raise exception 'themes.sections : lien interne attendu (« /categorie/… »), pas %', d -> 'lien' using errcode = 'check_violation';
        end if;
      end loop;
    end if;
    -- La pièce de la saison : un produit, par son slug.
    if s ? 'produit' and ((s ->> 'type') <> 'piece' or jsonb_typeof(s -> 'produit') <> 'string'
                          or (s ->> 'produit') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(s ->> 'produit') > 120) then
      raise exception 'themes.sections : produit invalide %, sur une pièce de la saison seulement', s -> 'produit'
        using errcode = 'check_violation';
    end if;
  end loop;
  -- Un seul appel à prendre contact : son formulaire est celui de la page (#contact).
  if (select count(*) from jsonb_array_elements(p_sections) x where x ->> 'type' = 'contact') > 1 then
    raise exception 'themes.sections : une seule section de contact par accueil' using errcode = 'check_violation';
  end if;
  -- Une seule pièce de la saison : sa barre d'achat est celle de la page.
  if (select count(*) from jsonb_array_elements(p_sections) x where x ->> 'type' = 'piece') > 1 then
    raise exception 'themes.sections : une seule pièce de la saison par accueil' using errcode = 'check_violation';
  end if;
end;
$$;

