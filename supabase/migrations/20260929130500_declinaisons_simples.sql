-- =====================================================================
-- SkanEcom · les déclinaisons, le parcours le plus simple (Skander, 04/12)
-- =====================================================================
-- « Refais le parcours, le plus simple, et pré-proposé selon le cas. »
-- Les trous trouvés dans la foulée : une fois créée, une déclinaison ne se
-- corrigeait plus (une faute dans une taille, une référence fausse), ne
-- changeait pas de place, et un produit ne recevait ni un axe de plus
-- (des couleurs, puis des tailles) ni un nouveau nom d'axe.
--   · gestion_ajouter_declinaisons : une ou plusieurs déclinaisons d'un
--     geste ; avec, si besoin, un axe de plus (sa valeur pour celles qui
--     existent). Remplace gestion_ajouter_premiere_declinaison (le premier
--     axe est le même geste). Tout ou rien.
--   · gestion_corriger_declinaison : ses valeurs et sa référence.
--   · gestion_renommer_axe : le nom d'un axe et de ses valeurs, sur toutes
--     les déclinaisons du produit (« Noir » → « Noir mat » partout).
--   · gestion_deplacer_declinaison : monter ou descendre (l'ordre de la
--     vitrine).
-- =====================================================================

drop function public.gestion_ajouter_premiere_declinaison(uuid, uuid, text, text, text, text, bigint);

-- La clé d'un axe : son nom en minuscules, sans accents ni espaces (« Longueur de câble » → longueur_de_cable).
create function private.cle_axe(p_label text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(btrim(coalesce(p_label, ''))), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa'),
                              '[^a-z0-9]+', '_', 'g'), '_')
$$;

-- ---------------------------------------------------------------------
-- Ajouter : une ou plusieurs déclinaisons, et peut-être un axe de plus
-- ---------------------------------------------------------------------
create function public.gestion_ajouter_declinaisons(
  p_boutique_id     uuid,
  p_produit_id      uuid,
  p_nouvel_axe      text,     -- vide : les axes du produit suffisent
  p_valeur_actuelle text,     -- avec un nouvel axe : la valeur de celles qui existent déjà
  p_lignes          jsonb,    -- [{ "options": {cle: valeur}, "sku": "…" }] ; la valeur du nouvel axe sous « __nouvel »
  p_prix            bigint
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label  text := btrim(coalesce(p_nouvel_axe, ''));
  v_cle    text;
  v_valeur text := btrim(coalesce(p_valeur_actuelle, ''));
  v_n      integer := 0;
  l        jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  perform 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id for update;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Choisissez au moins une nouvelle valeur' using errcode = 'check_violation', hint = 'lignes';
  end if;
  if jsonb_array_length(p_lignes) > 60 then
    raise exception 'Soixante déclinaisons au plus d''un coup' using errcode = 'check_violation', hint = 'lignes';
  end if;

  if v_label <> '' then
    v_cle := private.cle_axe(v_label);
    if length(v_label) > 40 or v_cle = '' then
      raise exception 'Le nom « % » n''est pas lisible', v_label using errcode = 'check_violation', hint = 'axe';
    end if;
    if exists (select 1 from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id
                 and (o.cle = v_cle or lower(o.label_fr) = lower(v_label))) then
      raise exception 'Ce produit a déjà « % »', v_label using errcode = 'unique_violation', hint = 'axe';
    end if;
    if (select count(*) from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id) >= 3 then
      raise exception 'Trois choses qui changent au plus (taille, couleur…)' using errcode = 'check_violation', hint = 'axe';
    end if;
    if v_valeur = '' or length(v_valeur) > 60 then
      raise exception 'Dites ce qu''est « % » pour les déclinaisons qui existent', v_label using errcode = 'check_violation', hint = 'valeur_actuelle';
    end if;
    insert into public.produit_options (boutique_id, produit_id, cle, label_fr, position)
    values (p_boutique_id, p_produit_id, v_cle, v_label,
            coalesce((select max(o.position) + 1 from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id), 0));
    -- Celles qui existent (et une ancienne retirée de la vente) reçoivent leur valeur.
    update public.variantes v set options = v.options || jsonb_build_object(v_cle, v_valeur)
     where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id;
  end if;

  for l in select x from jsonb_array_elements(p_lignes) x loop
    -- L'écran ne connaît pas la clé du nouvel axe : sa valeur arrive sous « __nouvel ».
    perform public.gestion_ajouter_variante(p_boutique_id, p_produit_id,
      case when v_cle is not null and (l -> 'options') ? '__nouvel'
           then ((l -> 'options') - '__nouvel') || jsonb_build_object(v_cle, l #> '{options,__nouvel}')
           else l -> 'options' end,
      l ->> 'sku', p_prix);
    v_n := v_n + 1;
  end loop;

  perform private.console_trace(auth.uid(), p_boutique_id, 'produit.declinaisons_ajoutees', p_produit_id::text, null,
    jsonb_build_object('nombre', v_n, 'nouvel_axe', nullif(v_label, ''), 'valeur_actuelle', nullif(v_valeur, '')));
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Corriger une déclinaison : ses valeurs, sa référence
-- ---------------------------------------------------------------------
create function public.gestion_corriger_declinaison(p_boutique_id uuid, p_variante_id uuid, p_options jsonb, p_sku text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_v       public.variantes;
  v_sku     text := upper(btrim(coalesce(p_sku, '')));
  v_cles    text[];
  v_axes    text[];
  v_options jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_v from public.variantes where boutique_id = p_boutique_id and id = p_variante_id for update;
  if not found then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  select coalesce(array_agg(o.cle order by o.cle), '{}') into v_axes
    from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = v_v.produit_id;
  if jsonb_typeof(coalesce(p_options, '{}'::jsonb)) <> 'object' then
    raise exception 'Valeurs invalides' using errcode = 'check_violation', hint = 'options';
  end if;
  select coalesce(array_agg(k order by k), '{}') into v_cles from jsonb_object_keys(coalesce(p_options, '{}'::jsonb)) k;
  if v_cles <> v_axes then
    raise exception 'Chaque axe du produit doit recevoir une valeur' using errcode = 'check_violation', hint = 'options';
  end if;
  if exists (select 1 from jsonb_each(coalesce(p_options, '{}'::jsonb)) e
             where jsonb_typeof(e.value) <> 'string' or btrim(e.value #>> '{}') = '' or length(e.value #>> '{}') > 60) then
    raise exception 'Une valeur est vide ou trop longue' using errcode = 'check_violation', hint = 'options';
  end if;
  v_options := coalesce((select jsonb_object_agg(e.key, btrim(e.value #>> '{}')) from jsonb_each(p_options) e), '{}'::jsonb);
  if v_sku !~ '^[A-Z0-9][A-Z0-9._/-]{0,59}$' then
    raise exception 'Référence invalide : lettres, chiffres, tirets (60 au plus)' using errcode = 'check_violation', hint = 'sku';
  end if;
  if exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.sku = v_sku and v.id <> v_v.id) then
    raise exception 'La référence % existe déjà dans la boutique', v_sku using errcode = 'unique_violation', hint = 'sku';
  end if;
  if exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = v_v.produit_id
               and v.id <> v_v.id and v.options = v_options) then
    raise exception 'Une autre déclinaison porte déjà ces valeurs' using errcode = 'unique_violation', hint = 'combinaison';
  end if;
  update public.variantes set options = v_options, sku = v_sku where boutique_id = p_boutique_id and id = v_v.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'variante.corrigee', v_v.id::text,
    jsonb_build_object('sku', v_v.sku, 'options', v_v.options), jsonb_build_object('sku', v_sku, 'options', v_options));
end;
$$;

-- ---------------------------------------------------------------------
-- Renommer un axe et ses valeurs, partout sur le produit
-- ---------------------------------------------------------------------
create function public.gestion_renommer_axe(p_boutique_id uuid, p_produit_id uuid, p_cle text, p_label text, p_valeurs jsonb default '{}')
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  e       record;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  perform 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id for update;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  if not exists (select 1 from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id and o.cle = p_cle) then
    raise exception 'Cet axe n''existe pas sur ce produit' using errcode = 'no_data_found', hint = 'axe';
  end if;
  if v_label = '' or length(v_label) > 40 then
    raise exception 'Donnez-lui un nom (40 caractères au plus)' using errcode = 'check_violation', hint = 'axe';
  end if;
  if exists (select 1 from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id
               and o.cle <> p_cle and lower(o.label_fr) = lower(v_label)) then
    raise exception 'Ce produit a déjà « % »', v_label using errcode = 'unique_violation', hint = 'axe';
  end if;
  update public.produit_options set label_fr = v_label
   where boutique_id = p_boutique_id and produit_id = p_produit_id and cle = p_cle;

  -- Les valeurs : { "Noir": "Noir mat" } — toutes les déclinaisons qui la portent.
  for e in select key as avant, btrim(value #>> '{}') as apres from jsonb_each(coalesce(p_valeurs, '{}'::jsonb)) loop
    if e.apres is null or e.apres = '' or length(e.apres) > 60 then
      raise exception 'Une valeur est vide ou trop longue' using errcode = 'check_violation', hint = 'options';
    end if;
    continue when e.apres = e.avant;
    begin
      update public.variantes v set options = jsonb_set(v.options, array[p_cle], to_jsonb(e.apres))
       where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id and v.options ->> p_cle = e.avant;
    exception when unique_violation then
      raise exception 'Deux déclinaisons auraient les mêmes valeurs : choisissez un autre nom que « % »', e.apres
        using errcode = 'unique_violation', hint = 'combinaison';
    end;
  end loop;
  -- Deux déclinaisons ne finissent pas avec les mêmes valeurs (« M » renommée en « L », qui existait).
  if exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id
              group by v.options having count(*) > 1) then
    raise exception 'Deux déclinaisons auraient les mêmes valeurs : choisissez un autre nom' using errcode = 'unique_violation', hint = 'combinaison';
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'produit.axe_renomme', p_produit_id::text, null,
    jsonb_build_object('axe', p_cle, 'nom', v_label, 'valeurs', coalesce(p_valeurs, '{}'::jsonb)));
end;
$$;

-- ---------------------------------------------------------------------
-- L'ordre : monter ou descendre d'une place
-- ---------------------------------------------------------------------
create function public.gestion_deplacer_declinaison(p_boutique_id uuid, p_variante_id uuid, p_sens text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_produit uuid;
  v_ids     uuid[];
  v_i       integer;
  v_j       integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_sens not in ('haut', 'bas') then
    raise exception 'Sens inconnu' using errcode = 'check_violation', hint = 'sens';
  end if;
  select v.produit_id into v_produit from public.variantes v where v.boutique_id = p_boutique_id and v.id = p_variante_id;
  if v_produit is null then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  perform 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = v_produit for update;
  select array_agg(v.id order by v.position, v.sku) into v_ids
    from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = v_produit;
  v_i := array_position(v_ids, p_variante_id);
  v_j := case p_sens when 'haut' then v_i - 1 else v_i + 1 end;
  if v_j < 1 or v_j > array_length(v_ids, 1) then return; end if;
  v_ids[v_i] := v_ids[v_j];
  v_ids[v_j] := p_variante_id;
  update public.variantes v set position = x.n
    from unnest(v_ids) with ordinality as x(id, n)
   where v.boutique_id = p_boutique_id and v.id = x.id and v.position is distinct from x.n;
end;
$$;

revoke execute on function private.cle_axe(text) from public, anon, authenticated;
revoke execute on function public.gestion_ajouter_declinaisons(uuid, uuid, text, text, jsonb, bigint) from public, anon;
revoke execute on function public.gestion_corriger_declinaison(uuid, uuid, jsonb, text) from public, anon;
revoke execute on function public.gestion_renommer_axe(uuid, uuid, text, text, jsonb) from public, anon;
revoke execute on function public.gestion_deplacer_declinaison(uuid, uuid, text) from public, anon;
grant  execute on function public.gestion_ajouter_declinaisons(uuid, uuid, text, text, jsonb, bigint) to authenticated;
grant  execute on function public.gestion_corriger_declinaison(uuid, uuid, jsonb, text) to authenticated;
grant  execute on function public.gestion_renommer_axe(uuid, uuid, text, text, jsonb) to authenticated;
grant  execute on function public.gestion_deplacer_declinaison(uuid, uuid, text) to authenticated;
