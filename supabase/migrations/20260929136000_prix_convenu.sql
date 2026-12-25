-- =====================================================================
-- Ce qui est commandé garde le prix convenu (alpha, Nadia N103, grave).
--
-- Une robe commandée 68,000 pendant la promotion ; huit jours après, la
-- cliente demande un foulard en plus. « Modifier les articles » refaisait
-- toute la commande aux prix du jour : la robe repassait à 85, sans un mot
-- (et dans l'autre sens, deux pulls tombaient à 52 au lieu de 69,500).
--
-- La règle :
--   * une ligne déjà commandée garde le prix convenu, avec sa remise (prix par
--     quantité, pack) ; changer de version garde ce prix, plus la différence
--     entre les deux versions aujourd'hui (la règle de l'échange) ;
--   * une quantité augmentée par la boutique : au prix convenu, avec le choix
--     du prix du jour ; ce qui est déjà commandé ne monte jamais pour autant ;
--   * un article ajouté : au prix du jour ;
--   * un prix du jour plus bas ne se donne pas tout seul : l'écran le propose.
-- Les frais de livraison convenus restent tant que le panier est dans la même
-- tranche de tarif, et un code promo se recompte sur les nouveaux articles : la
-- commande n'a plus à être annulée et ressaisie (N099, la suite).
--
-- Au passage, une « livraison offerte » par un code : sa remise vaut les frais.
-- Changer de gouvernorat gardait l'ancienne remise avec les nouveaux frais, et
-- le total devenait faux (moins cher que les articles, ou une livraison à payer).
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
-- 1. Les packs, à part : le même calcul sert au panier et à la commande
--    qu'on modifie. `hors_lot` : les pièces d'une ligne qui n'y entrent pas.
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.chiffre_commande(uuid, jsonb, text, boolean)',
  $a$FUNCTION private.chiffre_commande(p_boutique_id uuid, p_lignes jsonb, p_gouvernorat text, p_retrait boolean)$a$,
  $b$FUNCTION private.applique_lots(p_boutique_id uuid, p_devis jsonb, p_retrait boolean)$b$,
  $a$v          jsonb := private.chiffre_sans_lots(p_boutique_id, p_lignes, p_gouvernorat, p_retrait);
  v_lignes   jsonb := coalesce(v -> 'lignes', '[]'::jsonb);
  n          integer := jsonb_array_length(coalesce(v -> 'lignes', '[]'::jsonb));$a$,
  $b$v          jsonb := p_devis;
  v_lignes   jsonb := coalesce(nullif(p_devis -> 'lignes', 'null'), '[]'::jsonb);
  n          integer := jsonb_array_length(coalesce(nullif(p_devis -> 'lignes', 'null'), '[]'::jsonb));$b$,
  $a$then (v_l ->> 'quantite')::integer else 0 end;$a$,
  $b$then (v_l ->> 'quantite')::integer - coalesce((v_l ->> 'hors_lot')::integer, 0) else 0 end;$b$);

create or replace function private.chiffre_commande(p_boutique_id uuid, p_lignes jsonb, p_gouvernorat text, p_retrait boolean)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  return private.applique_lots(p_boutique_id, private.chiffre_sans_lots(p_boutique_id, p_lignes, p_gouvernorat, p_retrait), p_retrait);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Ce que valent les frais et la remise d'une commande qui change
-- ---------------------------------------------------------------------

-- Le tarif de la boutique pour cette commande. Un code « livraison offerte » n'y change rien : c'est
-- sa remise qui vaut ces frais (private.remise_apres).
create or replace function private.frais_a_domicile(p_c public.commandes, p_gouvernorat text)
returns bigint
language sql
stable security definer
set search_path = ''
as $$
  select public.frais_livraison_millimes(p_c.boutique_id, p_gouvernorat,
      p_c.sous_total_millimes - case when coalesce((private.reglage(p_c.boutique_id, 'livraison.seuil_apres_remise') #>> '{}')::boolean, false)
                                      and not exists (select 1 from public.codes_promo cp where cp.boutique_id = p_c.boutique_id and cp.id = p_c.code_promo_id and cp.type = 'livraison')
                                     then p_c.remise_millimes else 0 end,
      (select coalesce(sum(coalesce(v.poids_grammes, 0) * l.quantite), 0)::integer
         from public.commande_lignes l
         join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
        where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id));
$$;

-- La remise de cette commande si ses articles valaient p_sous et sa livraison p_frais. Celle d'un code se
-- recompte ; celle qu'on a accordée à la main reste, au plus le prix des articles. null : son code demande
-- un minimum d'achat qu'elle n'atteint plus.
create function private.remise_apres(p_c public.commandes, p_sous bigint, p_frais bigint)
returns bigint
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_p public.codes_promo;
begin
  select * into v_p from public.codes_promo p where p.boutique_id = p_c.boutique_id and p.id = p_c.code_promo_id;
  if not found then return least(p_c.remise_millimes, p_sous); end if;
  if v_p.avoir then return least(p_c.remise_millimes + greatest(0, private.avoir_solde(p_c.boutique_id, v_p.id)), p_sous); end if;
  if p_sous < v_p.minimum_millimes and p_sous < p_c.sous_total_millimes then return null; end if;
  return case
    when v_p.type = 'livraison' then p_frais
    -- Le code tel qu'il est, s'il donne bien la remise convenue ; changé depuis, la remise convenue, en proportion.
    when v_p.type = 'pourcentage' then
      case when p_c.remise_millimes = p_c.sous_total_millimes * v_p.valeur / 100 then p_sous * v_p.valeur / 100
           else floor(p_c.remise_millimes::numeric * p_sous / nullif(p_c.sous_total_millimes, 0))::bigint end
    when p_c.remise_millimes = least(v_p.valeur, p_c.sous_total_millimes) then least(v_p.valeur, p_sous)
    else least(p_c.remise_millimes, p_sous) end;
end;
$$;
revoke execute on function private.remise_apres(public.commandes, bigint, bigint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Ce qui a été convenu, ligne par ligne
-- ---------------------------------------------------------------------

-- Le total de n pièces au prix par quantité de l'article ; null : aucun palier atteint.
create function private.total_au_palier(p_boutique_id uuid, p_produit_id uuid, p_quantite integer)
returns bigint
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_total bigint;
begin
  select round(q.prix_millimes::numeric * p_quantite / q.quantite)::bigint into v_total from public.prix_quantite q
   where q.boutique_id = p_boutique_id and q.produit_id = p_produit_id and q.quantite <= p_quantite
   order by q.quantite desc limit 1;
  return v_total;
end;
$$;
revoke execute on function private.total_au_palier(uuid, uuid, integer) from public, anon, authenticated, service_role;

-- Une entrée par ligne : `total` avant la remise du pack, `base` le prix d'une pièce sans palier, `le` le jour du
-- prix. (Au prix du client : skanecom.saisie_client est posé par l'appelant.)
create function private.lignes_convenues(p_c public.commandes)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_sortie jsonb := '[]'::jsonb;
  l        record;
  v_total  bigint;
  v_alors  bigint;
  v_palier boolean;
  v_pro    boolean := private.est_pro(p_c.boutique_id);
begin
  for l in
    select cl.id, cl.variante_id, cl.quantite, cl.total_ligne_millimes, cl.remise_lot_millimes, cl.lot_id, cl.lot_nom, cl.created_at,
           cl.produit_nom, cl.sku, v.produit_id, v.prix_millimes, p.slug,
           case when v_pro then (select pp.prix_millimes from public.prix_pro pp where pp.boutique_id = v.boutique_id and pp.variante_id = v.id) end as pro
      from public.commande_lignes cl
      left join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
      left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     where cl.boutique_id = p_c.boutique_id and cl.commande_id = p_c.id
     order by cl.produit_nom nulls last, cl.sku, cl.variante_id, cl.created_at, cl.id
  loop
    v_total := l.total_ligne_millimes + l.remise_lot_millimes;
    -- Son prix public ce jour-là : celui d'avant le premier changement qui a suivi.
    v_alors := least(coalesce((select h.prix_avant from public.prix_historique h
                                where h.boutique_id = p_c.boutique_id and h.variante_id = l.variante_id and h.created_at > l.created_at
                                order by h.created_at limit 1), l.prix_millimes), l.pro);
    -- Un prix par quantité : le palier d'aujourd'hui donne ce total, ou il ne se partage pas entre les pièces.
    v_palier := v_total < v_alors * l.quantite
      and (v_total = private.total_au_palier(p_c.boutique_id, l.produit_id, l.quantite) or v_total % l.quantite <> 0);
    v_sortie := v_sortie || jsonb_build_object('ligne_id', l.id, 'variante_id', l.variante_id, 'produit_id', l.produit_id, 'slug', l.slug,
      'quantite', l.quantite, 'total', v_total, 'palier', v_palier,
      'base', case when v_palier then v_alors else round(v_total::numeric / l.quantite)::bigint end,
      'remise_lot', l.remise_lot_millimes, 'lot_id', l.lot_id, 'lot', l.lot_nom, 'le', l.created_at,
      'jour', private.prix_du_jour(p_c.boutique_id, l.variante_id));
  end loop;
  return v_sortie;
end;
$$;
revoke execute on function private.lignes_convenues(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Le chiffrage d'une commande qu'on modifie
--    p_convenues : private.lignes_convenues, avant d'y toucher.
--    p_lignes    : [{ligne_id?, variante_id, quantite, prix?: "jour"}] ; sans
--                  ligne_id, la même version, puis le même article, se retrouvent.
--    Rend : complet, lignes (à écrire, avec `prix` et `convenu_le`), choix (une
--    entrée par ligne demandée, avec les deux totaux), sous_total_millimes.
-- ---------------------------------------------------------------------
create function private.chiffre_modification(p_c public.commandes, p_convenues jsonb, p_lignes jsonb)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_b         uuid := p_c.boutique_id;
  v_jour      jsonb := private.chiffre_sans_lots(v_b, p_lignes, null, false);
  v_infos     jsonb;
  v_prises    integer[] := '{}';   -- les lignes convenues déjà reprises
  v_demandes  jsonb := '[]'::jsonb;
  v_rangs     jsonb := '[]'::jsonb;
  v_suite     jsonb;
  v_choix     jsonb := '[]'::jsonb;
  v_avec_lots jsonb;
  v_meme_lots boolean;
  r           record;
  o           jsonb;
  k           integer;
  v_reste     integer;
  v_n         integer;
  q           integer;
  c           integer;
  v_total_c   bigint;   -- toute la ligne au prix convenu
  v_deja      bigint;   -- les pièces déjà commandées, au prix convenu
  v_d         bigint;   -- le prix du jour d'une pièce
  v_ecart     bigint;
  v_palier    bigint;
  v_au_jour   bigint;
  v_garde     bigint;
  v_lignes    jsonb;
  v_sous      bigint;
begin
  if not coalesce((v_jour ->> 'complet')::boolean, false) then
    return jsonb_build_object('complet', false, 'lignes', v_jour -> 'lignes');
  end if;
  select jsonb_object_agg(l ->> 'variante_id', l || jsonb_build_object('produit_id', v.produit_id,
           'jour', coalesce((l ->> 'total_sans_palier_millimes')::bigint, (l ->> 'total_ligne_millimes')::bigint) / (l ->> 'quantite')::integer))
    into v_infos from jsonb_array_elements(v_jour -> 'lignes') l
    join public.variantes v on v.boutique_id = v_b and v.id = (l ->> 'variante_id')::uuid;

  -- Quelle ligne demandée continue quelle ligne convenue ? D'abord celles qui le disent, puis la même version, puis le même article.
  for r in select x.l, x.n from jsonb_array_elements(p_lignes) with ordinality as x(l, n) where nullif(x.l ->> 'ligne_id', '') is not null loop
    select i.n::integer into k from jsonb_array_elements(p_convenues) with ordinality as i(l, n) where i.l ->> 'ligne_id' = r.l ->> 'ligne_id';
    if k is null or k = any (v_prises) then return jsonb_build_object('change', true); end if;
    v_prises := v_prises || k;
    v_demandes := v_demandes || jsonb_build_object('n', r.n, 'k', k, 'q', (r.l ->> 'quantite')::integer, 'variante_id', r.l ->> 'variante_id', 'jour', coalesce(r.l ->> 'prix', '') = 'jour');
  end loop;
  for r in select x.l, x.n from jsonb_array_elements(p_lignes) with ordinality as x(l, n) where nullif(x.l ->> 'ligne_id', '') is null order by x.n loop
    v_reste := (r.l ->> 'quantite')::integer;
    v_n := 0;
    for k in select i.n from jsonb_array_elements(p_convenues) with ordinality as i(l, n)
              where i.l ->> 'variante_id' = (r.l ->> 'variante_id') and i.n <> all (v_prises) order by i.n loop
      exit when v_reste = 0;
      q := least(v_reste, (p_convenues -> (k - 1) ->> 'quantite')::integer);
      v_prises := v_prises || k;
      v_demandes := v_demandes || jsonb_build_object('n', r.n, 'k', k, 'q', q, 'variante_id', r.l ->> 'variante_id', 'jour', coalesce(r.l ->> 'prix', '') = 'jour');
      v_reste := v_reste - q;
      v_n := v_n + 1;
    end loop;
    -- Plus de pièces que la commande n'en avait : la dernière ligne reprise grandit.
    if v_reste > 0 and v_n > 0 then
      v_demandes := jsonb_set(v_demandes, array[(jsonb_array_length(v_demandes) - 1)::text, 'q'], to_jsonb((v_demandes -> -1 ->> 'q')::integer + v_reste));
    elsif v_reste > 0 then
      v_demandes := v_demandes || jsonb_build_object('n', r.n, 'k', null, 'q', v_reste, 'variante_id', r.l ->> 'variante_id', 'jour', false, 'a_placer', true);
    end if;
  end loop;
  for r in select x.d, x.n from jsonb_array_elements(v_demandes) with ordinality as x(d, n) where (x.d ->> 'a_placer')::boolean order by x.n loop
    select i.n::integer into k from jsonb_array_elements(p_convenues) with ordinality as i(l, n)
     where i.l ->> 'produit_id' = v_infos #>> array[r.d ->> 'variante_id', 'produit_id'] and i.n <> all (v_prises) order by i.n limit 1;
    if k is not null then
      v_prises := v_prises || k;
      v_demandes := jsonb_set(v_demandes, array[(r.n - 1)::text, 'k'], to_jsonb(k));
    end if;
  end loop;

  -- Les packs d'aujourd'hui redonnent-ils ce qui a été convenu ? Alors ils se recomptent d'un trait, comme au panier.
  select coalesce(bool_and((l.x ->> 'remise_lot')::bigint = coalesce((n.x ->> 'remise_lot_millimes')::bigint, 0)), true) into v_meme_lots
    from jsonb_array_elements(p_convenues) with ordinality as l(x, i)
    join jsonb_array_elements(private.applique_lots(v_b, jsonb_build_object('sous_total_millimes', 0, 'frais_livraison_millimes', 0, 'supplement_poids_millimes', 0, 'lignes',
           (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('produit_slug', a.x -> 'slug', 'quantite', a.x -> 'quantite', 'prix_unitaire_millimes', a.x -> 'base',
                     'total_ligne_millimes', a.x -> 'total', 'palier', case when (a.x ->> 'palier')::boolean then 1 end)) order by a.i)
              from jsonb_array_elements(p_convenues) with ordinality as a(x, i))), true) -> 'lignes') with ordinality as n(x, i) using (i);

  for r in select x.d from jsonb_array_elements(v_demandes) x(d) loop
    q := (r.d ->> 'q')::integer;
    v_d := (v_infos #>> array[r.d ->> 'variante_id', 'jour'])::bigint;
    v_palier := private.total_au_palier(v_b, (v_infos #>> array[r.d ->> 'variante_id', 'produit_id'])::uuid, q);
    o := case when r.d ->> 'k' is not null then p_convenues -> ((r.d ->> 'k')::integer - 1) end;
    if o is null then
      v_rangs := v_rangs || jsonb_build_object('variante_id', r.d -> 'variante_id', 'q', q, 'total', q * v_d, 'prix', 'jour', 'touche', true, 'garde', 0, 'hors_lot', 0);
      v_choix := v_choix || jsonb_build_object('n', r.d -> 'n', 'genre', 'ajout', 'quantite', q, 'jour_millimes', least(q * v_d, v_palier));
      continue;
    end if;

    -- Une autre version du même article : la différence entre les deux aujourd'hui, et rien d'autre.
    v_ecart := case when o ->> 'variante_id' = r.d ->> 'variante_id' then 0 else v_d - (o ->> 'jour')::bigint end;
    c := least(q, (o ->> 'quantite')::integer);
    v_deja := greatest(0, c * v_ecart + case when c = (o ->> 'quantite')::integer then (o ->> 'total')::bigint else c * (o ->> 'base')::bigint end);
    v_total_c := case
      when q = c then v_deja
      -- Un prix par quantité convenu, et qui n'existe plus : il vaut aussi pour la pièce de plus.
      when (o ->> 'palier')::boolean and (o ->> 'total')::bigint is distinct from private.total_au_palier(v_b, (o ->> 'produit_id')::uuid, (o ->> 'quantite')::integer)
        then greatest(0, round((o ->> 'total')::numeric * q / (o ->> 'quantite')::integer)::bigint + q * v_ecart)
      else greatest(0, q * ((o ->> 'base')::bigint + v_ecart)) end;
    v_au_jour := least(q * v_d, v_deja + (q - c) * v_d, v_palier);

    -- Son pack tient tant que toutes ses lignes gardent leurs pièces.
    v_garde := 0;
    if not v_meme_lots and (o ->> 'remise_lot')::bigint > 0 and not exists (
      select 1 from jsonb_array_elements(p_convenues) with ordinality as p(x, i)
       where p.x ->> 'lot_id' is not distinct from o ->> 'lot_id' and (p.x ->> 'remise_lot')::bigint > 0
         and not exists (select 1 from jsonb_array_elements(v_demandes) d where (d ->> 'k')::integer = p.i and not (d ->> 'jour')::boolean and (d ->> 'q')::integer >= (p.x ->> 'quantite')::integer))
    then v_garde := (o ->> 'remise_lot')::bigint; end if;

    v_choix := v_choix || jsonb_build_object('n', r.d -> 'n', 'genre', case when o ->> 'variante_id' = r.d ->> 'variante_id' then 'convenu' else 'version' end,
      'quantite', q, 'en_plus', q - c, 'prix', case when (r.d ->> 'jour')::boolean then 'jour' else 'convenu' end, 'convenu_le', o -> 'le',
      'convenu_millimes', case when q = (o ->> 'quantite')::integer and v_ecart = 0 then v_total_c else least(v_total_c, v_palier) end,
      'jour_millimes', v_au_jour, 'ecart_millimes', v_ecart);

    if not (r.d ->> 'jour')::boolean then
      v_rangs := v_rangs || jsonb_build_object('variante_id', r.d -> 'variante_id', 'q', q, 'total', v_total_c, 'prix', 'convenu', 'le', o -> 'le', 'palier', o -> 'palier',
        'touche', q <> (o ->> 'quantite')::integer or o ->> 'variante_id' <> r.d ->> 'variante_id', 'garde', v_garde, 'lot_id', o -> 'lot_id', 'lot', o -> 'lot',
        'hors_lot', case when v_meme_lots then 0 else c end);
    elsif q * v_d <= v_deja + (q - c) * v_d then
      v_rangs := v_rangs || jsonb_build_object('variante_id', r.d -> 'variante_id', 'q', q, 'total', q * v_d, 'prix', 'jour', 'touche', true, 'garde', 0, 'hors_lot', 0);
    else
      v_rangs := v_rangs || jsonb_build_object('variante_id', r.d -> 'variante_id', 'q', c, 'total', v_deja, 'prix', 'convenu', 'le', o -> 'le', 'palier', o -> 'palier', 'touche', true,
        'garde', 0, 'hors_lot', case when v_meme_lots then 0 else c end);
      if q > c then
        v_rangs := v_rangs || jsonb_build_object('variante_id', r.d -> 'variante_id', 'q', q - c, 'total', (q - c) * v_d, 'prix', 'jour', 'touche', true, 'garde', 0, 'hors_lot', 0);
      end if;
    end if;
  end loop;

  -- La même version au même prix : une seule ligne. Puis le prix par quantité, sur toutes les pièces d'une version qui a changé.
  select jsonb_agg(x.l) into v_suite from (
    select jsonb_build_object('variante_id', g.v, 'q', sum(g.q), 'total', sum(g.total), 'prix', case when bool_or(g.prix = 'convenu') then 'convenu' else 'jour' end,
             'le', min(g.le), 'palier', bool_or(g.palier), 'touche', bool_or(g.touche), 'garde', sum(g.garde), 'lot_id', min(g.lot_id), 'lot', min(g.lot), 'hors_lot', sum(g.hors)) as l
      from (select e ->> 'variante_id' as v, (e ->> 'q')::integer as q, (e ->> 'total')::bigint as total, e ->> 'prix' as prix, (e ->> 'le')::timestamptz as le,
                   coalesce((e ->> 'palier')::boolean, false) as palier, (e ->> 'touche')::boolean as touche, (e ->> 'garde')::bigint as garde,
                   case when (e ->> 'garde')::bigint > 0 then e ->> 'lot_id' end as lot_id, case when (e ->> 'garde')::bigint > 0 then e ->> 'lot' end as lot,
                   (e ->> 'hors_lot')::integer as hors
              from jsonb_array_elements(v_rangs) e) g
     group by g.v, g.palier, case when g.total % g.q = 0 then g.total / g.q else -g.total end) x;
  v_rangs := '[]'::jsonb;
  for r in
    select e ->> 'variante_id' as v, sum((e ->> 'q')::integer)::integer as q, sum((e ->> 'total')::bigint - (e ->> 'garde')::bigint)::bigint as net, bool_or((e ->> 'touche')::boolean) as touche,
           bool_or(e ->> 'prix' = 'convenu') as convenu, min((e ->> 'le')::timestamptz) as le, jsonb_agg(e order by e ->> 'prix', (e ->> 'total')::bigint) as rangs
      from jsonb_array_elements(v_suite) e group by 1
  loop
    v_palier := private.total_au_palier(v_b, (v_infos #>> array[r.v, 'produit_id'])::uuid, r.q);
    v_rangs := v_rangs || case when r.touche and v_palier < r.net
      then jsonb_build_array(jsonb_build_object('variante_id', r.v, 'q', r.q, 'total', v_palier, 'prix', case when r.convenu then 'convenu' else 'jour' end, 'le', r.le, 'palier', true, 'garde', 0, 'hors_lot', 0))
      else r.rangs end;
  end loop;

  select jsonb_agg(jsonb_strip_nulls(((v_infos -> (e ->> 'variante_id')) - '{palier,total_sans_palier_millimes,prix_public_millimes}'::text[]) || jsonb_build_object(
           'quantite', e -> 'q', 'total_ligne_millimes', e -> 'total', 'prix_unitaire_millimes', round((e ->> 'total')::numeric / (e ->> 'q')::integer)::bigint,
           'palier', case when (e ->> 'palier')::boolean then 1 end, 'prix', e -> 'prix', 'convenu_le', e -> 'le', 'garde', e -> 'garde', 'garde_lot_id', e -> 'lot_id', 'garde_lot', e -> 'lot',
           'hors_lot', e -> 'hors_lot')) order by v_infos #>> array[e ->> 'variante_id', 'produit_nom'], v_infos #>> array[e ->> 'variante_id', 'sku'], e ->> 'variante_id', e ->> 'prix', e ->> 'total'),
         sum((e ->> 'total')::bigint)
    into v_lignes, v_sous from jsonb_array_elements(v_rangs) e;
  v_avec_lots := private.applique_lots(v_b, jsonb_build_object('lignes', v_lignes, 'sous_total_millimes', v_sous, 'frais_livraison_millimes', 0, 'supplement_poids_millimes', 0), true);

  -- Un pack convenu qui n'existe plus tel quel : sa remise reste sur ses lignes.
  select jsonb_agg(case when (l ->> 'garde')::bigint > 0 then l || jsonb_build_object(
             'lot_id', coalesce(l -> 'lot_id', l -> 'garde_lot_id'), 'lot', coalesce(l -> 'lot', l -> 'garde_lot'),
             'remise_lot_millimes', coalesce((l ->> 'remise_lot_millimes')::bigint, 0) + (l ->> 'garde')::bigint,
             'total_ligne_millimes', (l ->> 'total_ligne_millimes')::bigint - (l ->> 'garde')::bigint,
             'prix_unitaire_millimes', round(((l ->> 'total_ligne_millimes')::bigint - (l ->> 'garde')::bigint)::numeric / (l ->> 'quantite')::integer)::bigint)
           else l end order by n), sum((l ->> 'total_ligne_millimes')::bigint - (l ->> 'garde')::bigint)
    into v_lignes, v_sous from jsonb_array_elements(v_avec_lots -> 'lignes') with ordinality as e(l, n);
  return jsonb_build_object('complet', true, 'lignes', v_lignes, 'choix', (select jsonb_agg(x order by (x ->> 'n')::integer) from jsonb_array_elements(v_choix) x), 'sous_total_millimes', v_sous);
end;
$$;
revoke execute on function private.chiffre_modification(public.commandes, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function private.applique_lots(uuid, jsonb, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Modifier la commande : au prix convenu, le code recompté
-- ---------------------------------------------------------------------

-- « 1 × Robe (M), 1 × Foulard » ; avec les prix quand eux seuls ont changé.
create function private.articles_en_clair(p_boutique_id uuid, p_commande_id uuid, p_prix boolean)
returns text
language sql
stable security definer
set search_path = ''
as $$
  select string_agg(x.dit, ', ' order by x.le, x.nom, x.dit) from (
    select sum(l.quantite) || ' × ' || l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', '')
             || case when p_prix then ' à ' || string_agg(distinct private.montant_lisible(l.prix_unitaire_millimes), ' et ') else '' end as dit,
           min(l.created_at) as le, l.produit_nom as nom
      from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id
     group by l.variante_id, l.produit_nom, l.variante_libelle) x;
$$;
revoke execute on function private.articles_en_clair(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- Les lignes d'une commande, telles que l'écran les relit : le prix, et le jour où il a été convenu.
create function private.lignes_relues(p_boutique_id uuid, p_commande_id uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'produit', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', l.quantite,
           'prix_unitaire_millimes', l.prix_unitaire_millimes, 'total_ligne_millimes', l.total_ligne_millimes, 'lot', l.lot_nom, 'remise_lot_millimes', l.remise_lot_millimes,
           'prix', case when l.created_at < now() then 'convenu' else 'jour' end, 'convenu_le', case when l.created_at < now() then l.created_at end) order by l.created_at, l.produit_nom, l.id)
    from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id;
$$;
revoke execute on function private.lignes_relues(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.gestion_modifier_commande(p_boutique_id uuid, p_numero text, p_lignes jsonb, p_simuler boolean default true, p_total_attendu bigint default null, p_ajustements jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  v_l        record;
  v_stock    integer;
  v_devis    jsonb;
  v_convenues jsonb;
  v_sous     bigint;
  v_frais    bigint;
  v_tarif    bigint;
  v_tarif_avant bigint;
  v_remise   bigint;
  v_code_perdu jsonb;
  v_total    bigint;
  v_avant    text;
  v_apres    text;
  v_avant_prix text;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_res      jsonb;
  v_msg      text;
  v_detail   text;
  -- Ce que la direction change au prix ; null : ne pas y toucher.
  v_ajuste   boolean := coalesce(jsonb_typeof(p_ajustements) = 'object' and p_ajustements ?| array['remise_millimes', 'livraison_offerte'], false);
  v_offerte  boolean;
  v_remise_dite bigint;
  v_neuve    public.commandes;
  v_prix_avant text;
  v_prix_apres text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Modifier une commande revient à qui la confirme' using errcode = 'insufficient_privilege';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) for update;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found';
  end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
    return jsonb_build_object('ok', false, 'raison', 'partie');
  end if;
  -- Un échange : ses prix tiennent à la pièce rendue. Il s'annule et se refait (…_echange_contre).
  if v_c.echange_de is not null then
    return jsonb_build_object('ok', false, 'raison', 'echange');
  end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then
    return jsonb_build_object('ok', false, 'raison', 'payee');
  end if;
  if private.deja_facturee(p_boutique_id, v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  if exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'devis');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is null) then
    return jsonb_build_object('ok', false, 'raison', 'ligne_retiree');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.precommande) then
    return jsonb_build_object('ok', false, 'raison', 'precommande');
  end if;
  if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    return jsonb_build_object('ok', false, 'raison', 'vide');
  end if;

  if v_ajuste then
    if not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
      raise exception 'Seule la direction accorde une remise ou offre la livraison' using errcode = 'insufficient_privilege', hint = 'ajustement';
    end if;
    if coalesce(btrim(p_ajustements ->> 'remise_millimes'), '') !~ '^[0-9]{0,12}$' then
      return jsonb_build_object('ok', false, 'raison', 'remise');
    end if;
    if p_ajustements ? 'remise_millimes' then
      v_remise_dite := coalesce(nullif(btrim(p_ajustements ->> 'remise_millimes'), ''), '0')::bigint;
      -- Une commande porte une seule remise : celle de son code ne se change pas à la main.
      if v_c.code_promo_id is not null then
        if v_remise_dite <> v_c.remise_millimes then return jsonb_build_object('ok', false, 'raison', 'code_remise'); end if;
        v_remise_dite := null;
      end if;
    end if;
    if p_ajustements ? 'livraison_offerte' and v_c.mode_livraison = 'domicile' and not v_c.sur_place then
      v_offerte := p_ajustements -> 'livraison_offerte' = 'true'::jsonb;
    end if;

    -- Les mêmes articles, dans les mêmes quantités, à leur prix convenu : seul le reste change, et aucun stock ne bouge.
    if (select jsonb_object_agg(x.variante_id, x.q) from (select l.variante_id, sum(l.quantite) as q from public.commande_lignes l
          where l.boutique_id = p_boutique_id and l.commande_id = v_c.id group by 1) x)
       = (select jsonb_object_agg(d.variante_id, d.quantite) from private.lignes_panier(p_lignes) d)
       and not exists (select 1 from jsonb_array_elements(p_lignes) l where l ->> 'prix' = 'jour') then
      v_neuve := v_c;
      v_neuve.remise_millimes := coalesce(v_remise_dite, v_c.remise_millimes);
      if v_neuve.remise_millimes > v_c.sous_total_millimes then
        return jsonb_build_object('ok', false, 'raison', 'remise');
      end if;
      v_neuve.frais_livraison_millimes := case
        when v_offerte is null or v_offerte = (v_c.frais_livraison_millimes = 0) then v_c.frais_livraison_millimes
        when v_offerte then 0
        else private.frais_a_domicile(v_neuve, v_c.livraison_gouvernorat) end;
      if v_neuve.frais_livraison_millimes is null then
        return jsonb_build_object('ok', false, 'raison', 'hors_zone');
      end if;
      -- Un code « livraison offerte » suit les frais qu'il couvre.
      if v_c.code_promo_id is not null and v_neuve.frais_livraison_millimes <> v_c.frais_livraison_millimes then
        v_neuve.remise_millimes := private.remise_apres(v_c, v_c.sous_total_millimes, v_neuve.frais_livraison_millimes);
      end if;
      v_total := v_c.sous_total_millimes + v_neuve.frais_livraison_millimes - v_neuve.remise_millimes;
      v_res := jsonb_build_object('ok', true, 'lignes', private.lignes_relues(p_boutique_id, v_c.id),
        'sous_total_millimes', v_c.sous_total_millimes, 'frais_livraison_millimes', v_neuve.frais_livraison_millimes,
        'remise_millimes', v_neuve.remise_millimes, 'code', v_c.code_promo, 'total_millimes', v_total, 'total_avant_millimes', v_c.total_millimes);
      if p_simuler or p_total_attendu is distinct from v_total then
        return v_res || jsonb_build_object('enregistree', false, 'total_change', not p_simuler);
      end if;
      v_prix_avant := private.prix_ajuste_en_clair(v_c, v_neuve);
      v_prix_apres := private.prix_ajuste_en_clair(v_neuve, v_c);
      if v_prix_apres is not null then
        update public.commandes set frais_livraison_millimes = v_neuve.frais_livraison_millimes, remise_millimes = v_neuve.remise_millimes, total_millimes = v_total
         where boutique_id = p_boutique_id and id = v_c.id;
        insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
        values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Prix changé : ' || v_prix_avant || ' → ' || v_prix_apres, private.auteur(),
                jsonb_build_object('quoi', 'prix', 'avant', v_prix_avant, 'apres', v_prix_apres, 'total_avant', v_c.total_millimes, 'total_apres', v_total));
      end if;
      return v_res || jsonb_build_object('enregistree', true);
    end if;
  end if;

  v_avant := private.articles_en_clair(p_boutique_id, v_c.id, false);
  v_avant_prix := private.articles_en_clair(p_boutique_id, v_c.id, true);
  if v_c.mode_livraison = 'domicile' and not v_c.sur_place then
    v_tarif_avant := private.frais_a_domicile(v_c, v_c.livraison_gouvernorat);
  end if;

  begin
    -- Aux prix du client, s'il en a, et ce qui est hors vitrine aussi.
    perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
    perform set_config('skanecom.vente_equipe', 'tout', true);
    v_convenues := private.lignes_convenues(v_c);

    -- Le stock des lignes d'avant revient, puis elles s'effacent.
    for v_l in
      select l.variante_id, l.quantite from public.commande_lignes l
       where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null
       order by l.variante_id
    loop
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_l.quantite
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_l.quantite, v_stock, 'annulation', v_c.id, 'Commande ' || v_c.numero || ' — modifiée', private.auteur());
    end loop;
    delete from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

    -- Le nouveau chiffrage : ce qui était commandé au prix convenu, ce qui s'ajoute au prix du jour (private.chiffre_modification).
    perform 1 from public.variantes v
     where v.boutique_id = p_boutique_id and v.id in (select d.variante_id from private.lignes_panier(p_lignes) d)
     order by v.id for update;
    if v_c.code_promo_id is not null then
      perform pg_advisory_xact_lock(hashtextextended('code_promo:' || v_c.code_promo_id::text, 0));
    end if;
    v_devis := private.chiffre_modification(v_c, v_convenues, p_lignes);
    perform set_config('skanecom.saisie_client', '', true);
    perform set_config('skanecom.vente_equipe', '', true);
    if v_devis ? 'change' then
      raise exception 'change' using errcode = 'P0001';
    end if;
    if not coalesce((v_devis ->> 'complet')::boolean, false) then
      raise exception 'stock' using errcode = 'P0001', detail = (v_devis -> 'lignes')::text;
    end if;
    v_sous := (v_devis ->> 'sous_total_millimes')::bigint;

    -- Une ligne au prix convenu garde sa date : c'est elle que l'écran redit.
    insert into public.commande_lignes
      (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku,
       prix_unitaire_millimes, quantite, total_ligne_millimes, lot_id, lot_nom, remise_lot_millimes, created_at)
    select p_boutique_id, v_c.id, (l ->> 'variante_id')::uuid, l ->> 'produit_nom', l ->> 'variante_libelle',
           l ->> 'sku', (l ->> 'prix_unitaire_millimes')::bigint, (l ->> 'quantite')::integer,
           (l ->> 'total_ligne_millimes')::bigint, (l ->> 'lot_id')::uuid, l ->> 'lot',
           coalesce((l ->> 'remise_lot_millimes')::bigint, 0), coalesce((l ->> 'convenu_le')::timestamptz, now())
      from jsonb_array_elements(v_devis -> 'lignes') l;

    -- Une livraison offerte le reste ; au comptoir, aucuns frais ; les frais convenus restent tant que le tarif de ce
    -- panier est celui du panier d'avant. La remise de la saisie, plafonnée ; celle d'un code, recomptée.
    if v_remise_dite > v_sous then
      raise exception 'remise' using errcode = 'P0001';
    end if;
    v_frais := 0;
    if v_c.mode_livraison = 'domicile' and not v_c.sur_place and not coalesce(v_offerte, v_c.frais_livraison_millimes = 0) then
      v_neuve := v_c;
      v_neuve.sous_total_millimes := v_sous;
      v_neuve.remise_millimes := coalesce(v_remise_dite, private.remise_apres(v_c, v_sous, v_c.frais_livraison_millimes), 0);
      v_tarif := private.frais_a_domicile(v_neuve, v_c.livraison_gouvernorat);
      v_frais := case when v_c.frais_livraison_millimes > 0 and v_tarif = v_tarif_avant then v_c.frais_livraison_millimes else v_tarif end;
      if v_frais is null then raise exception 'hors_zone' using errcode = 'P0001'; end if;
    end if;
    v_remise := coalesce(v_remise_dite, private.remise_apres(v_c, v_sous, v_frais));
    if v_remise is null then
      select jsonb_build_object('code', v_c.code_promo, 'minimum_millimes', p.minimum_millimes) into v_code_perdu
        from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = v_c.code_promo_id;
      v_remise := 0;
    end if;
    v_total := v_sous + v_frais - v_remise;

    v_apres := private.articles_en_clair(p_boutique_id, v_c.id, false);
    -- Les mêmes pièces à un autre prix : ce sont les prix qu'on relit.
    if v_apres is not distinct from v_avant and v_sous <> v_c.sous_total_millimes then
      v_avant := v_avant_prix;
      v_apres := private.articles_en_clair(p_boutique_id, v_c.id, true);
    end if;
    if v_ajuste then
      v_neuve := v_c;
      v_neuve.frais_livraison_millimes := v_frais;
      -- Un code se recompte tout seul : ce n'est pas une remise qu'on accorde.
      v_neuve.remise_millimes := case when v_c.code_promo_id is null then v_remise else v_c.remise_millimes end;
      v_avant := concat_ws(' ; ', v_avant, private.prix_ajuste_en_clair(v_c, v_neuve));
      v_apres := concat_ws(' ; ', v_apres, private.prix_ajuste_en_clair(v_neuve, v_c));
    end if;
    if v_code_perdu is not null then
      v_apres := concat_ws(' ; ', v_apres, 'sans le code ' || (v_code_perdu ->> 'code') || ', qui demande ' || private.montant_lisible((v_code_perdu ->> 'minimum_millimes')::bigint) || ' d''articles');
    end if;

    v_res := jsonb_build_object('ok', true, 'lignes', private.lignes_relues(p_boutique_id, v_c.id), 'choix', v_devis -> 'choix',
      'sous_total_millimes', v_sous,
      'frais_livraison_millimes', v_frais, 'remise_millimes', v_remise, 'total_millimes', v_total,
      'code', case when v_code_perdu is null then v_c.code_promo end, 'code_perdu', v_code_perdu,
      'total_avant_millimes', v_c.total_millimes, 'avant', v_avant, 'apres', v_apres);

    if p_simuler or p_total_attendu is distinct from v_total then
      -- Tout s'annule (le bloc retombe) : l'écran montre, rien n'est écrit.
      raise exception 'simulation' using errcode = 'P0001', detail = v_res::text;
    end if;

    update public.commandes
       set sous_total_millimes = v_sous, frais_livraison_millimes = v_frais,
           remise_millimes = v_remise, total_millimes = v_total,
           code_promo_id = case when v_code_perdu is null then code_promo_id end, code_promo = case when v_code_perdu is null then code_promo end
     where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Modifiée : ' || coalesce(v_avant, '—') || ' → ' || coalesce(v_apres, '—'), private.auteur(),
            case when v_apres is distinct from v_avant or v_total <> v_c.total_millimes then jsonb_build_object('quoi', 'articles', 'avant', v_avant, 'apres', v_apres,
              'total_avant', v_c.total_millimes, 'total_apres', v_total) end);
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    if v_msg = 'simulation' then
      -- Rien n'est écrit : le nouveau chiffrage, et si le total attendu avait changé.
      return v_detail::jsonb || jsonb_build_object('enregistree', false, 'total_change', not p_simuler);
    elsif v_msg in ('remise', 'hors_zone', 'change') then
      return jsonb_build_object('ok', false, 'raison', v_msg);
    elsif v_msg = 'stock' then
      return jsonb_build_object('ok', false, 'raison', 'stock', 'lignes', v_detail::jsonb);
    end if;
    raise;
  end;
  return v_res || jsonb_build_object('enregistree', true);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Ce que l'écran propose : par ligne, le prix convenu, son jour, et le prix d'aujourd'hui
-- ---------------------------------------------------------------------
create or replace function public.gestion_commande_modifiable(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_c      public.commandes;
  v_lignes jsonb;
  v_code   public.codes_promo;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    return jsonb_build_object('ok', false, 'raison', 'role');
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then return jsonb_build_object('ok', false, 'raison', 'partie'); end if;
  if v_c.echange_de is not null then return jsonb_build_object('ok', false, 'raison', 'echange'); end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.precommande) then
    return jsonb_build_object('ok', false, 'raison', 'precommande');
  end if;
  select * into v_code from public.codes_promo p where p.boutique_id = p_boutique_id and p.id = v_c.code_promo_id;

  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
  select coalesce(jsonb_agg(jsonb_build_object(
      'ligne_id', l.id, 'variante_id', l.variante_id, 'produit', l.produit_nom, 'quantite', l.quantite,
      'total_ligne_millimes', l.total_ligne_millimes, 'convenu_le', l.created_at, 'lot', l.lot_nom,
      -- Pour autant de pièces, aujourd'hui.
      'jour_millimes', least(l.quantite * private.prix_du_jour(p_boutique_id, l.variante_id),
                             private.total_au_palier(p_boutique_id, (select v.produit_id from public.variantes v where v.boutique_id = p_boutique_id and v.id = l.variante_id), l.quantite)),
      'choix', (select coalesce(jsonb_agg(jsonb_build_object(
                  'variante_id', v.id,
                  'libelle', coalesce(nullif(private.libelle_variante(p_boutique_id, v.produit_id, v.options), ''), 'Modèle unique'),
                  'disponible', v.stock + coalesce((select sum(l2.quantite) from public.commande_lignes l2
                                                     where l2.boutique_id = p_boutique_id and l2.commande_id = v_c.id and l2.variante_id = v.id), 0),
                  'prix_millimes', private.prix_du_jour(p_boutique_id, v.id)) order by v.position, v.created_at), '[]'::jsonb)
                  from public.variantes v
                  join public.variantes vl on vl.boutique_id = p_boutique_id and vl.id = l.variante_id
                 where v.boutique_id = p_boutique_id and v.produit_id = vl.produit_id and (v.actif or v.id = l.variante_id)))
      order by l.created_at, l.produit_nom, l.id), '[]'::jsonb) into v_lignes
      from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null;
  perform set_config('skanecom.saisie_client', '', true);

  return jsonb_build_object('ok', true,
    'code', case when v_code.id is not null then jsonb_build_object('code', v_c.code_promo, 'avoir', v_code.avoir, 'livraison', v_code.type = 'livraison') end,
    -- Une commande porte une seule remise ; et un code qui offre la livraison l'offre déjà.
    'ajustements', case when private.est_membre(p_boutique_id, '{proprietaire,admin}') then jsonb_build_object(
      'remise_millimes', case when v_code.id is null then v_c.remise_millimes end,
      'livraison_offerte', case when v_c.mode_livraison = 'domicile' and not v_c.sur_place and v_code.type is distinct from 'livraison' then v_c.frais_livraison_millimes = 0 end) end,
    'lignes', v_lignes);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. L'adresse : les frais convenus restent dans le même gouvernorat, et la
--    remise d'un code « livraison offerte » suit les frais
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_modifier_livraison(uuid, text, jsonb, boolean, bigint)',
  $a$  v_lignes  jsonb;
  v_devis   jsonb;
  v_frais   bigint;$a$,
  $b$  v_frais   bigint;
  v_remise  bigint;$b$,
  $a$  -- Les frais du nouveau gouvernorat, par le calcul de la vitrine, sur les articles de la commande.
  select coalesce(jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite)), '[]'::jsonb) into v_lignes
    from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null;
  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
  perform set_config('skanecom.vente_equipe', 'tout', true);
  v_devis := case when v_lignes = '[]'::jsonb then jsonb_build_object('frais_livraison_millimes', private.frais_a_domicile(v_c, v_gouv))
                  else private.chiffre_commande(p_boutique_id, v_lignes, v_gouv, false) end;
  perform set_config('skanecom.saisie_client', '', true);
  perform set_config('skanecom.vente_equipe', '', true);
  if v_devis ? 'frais_livraison_millimes' is false or (v_devis ->> 'frais_livraison_millimes') is null then
    return jsonb_build_object('ok', false, 'raison', 'hors_zone');
  end if;
  -- Un échange : les frais convenus avec le client restent (…_echange_contre).
  v_frais := case when v_retrait then private.frais_a_domicile(v_c, v_gouv) when v_c.frais_livraison_millimes = 0 or v_c.echange_de is not null then v_c.frais_livraison_millimes else (v_devis ->> 'frais_livraison_millimes')::bigint end;
  v_total := v_c.sous_total_millimes + v_frais - v_c.remise_millimes;
  v_zone := coalesce(v_devis -> 'zone' ->> 'nom_fr', v_devis -> 'zone' ->> 'nom_ar');
$a$,
  $b$  -- Les frais convenus restent pour un échange (…_echange_contre), une livraison offerte, ou dans le même gouvernorat ;
  -- sinon ceux du nouveau, sur le prix convenu des articles et non sur celui du jour.
  v_frais := case when not v_retrait and (v_c.frais_livraison_millimes = 0 or v_c.echange_de is not null or v_gouv = v_c.livraison_gouvernorat) then v_c.frais_livraison_millimes
                  else private.frais_a_domicile(v_c, v_gouv) end;
  if v_frais is null then return jsonb_build_object('ok', false, 'raison', 'hors_zone'); end if;
  -- Un code « livraison offerte » : sa remise vaut les frais, les nouveaux aussi.
  if v_frais <> v_c.frais_livraison_millimes and exists (select 1 from public.codes_promo cp where cp.boutique_id = p_boutique_id and cp.id = v_c.code_promo_id and cp.type = 'livraison') then
    v_remise := v_frais;
  else
    v_remise := v_c.remise_millimes;
  end if;
  v_total := v_c.sous_total_millimes + v_frais - v_remise;
  select coalesce(z.nom_fr, z.nom_ar) into v_zone
    from public.zones_gouvernorats zg
    join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
   where zg.boutique_id = p_boutique_id and zg.gouvernorat_code = v_gouv;
$b$,
  $a$         frais_livraison_millimes = v_frais, total_millimes = v_total$a$,
  $b$         frais_livraison_millimes = v_frais, remise_millimes = v_remise, total_millimes = v_total$b$);

select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
  $a$  v_total := p_c.sous_total_millimes + v_frais - p_c.remise_millimes;$a$,
  $b$  -- Un code « livraison offerte » : sa remise vaut les frais, les nouveaux aussi.
  if v_frais <> p_c.frais_livraison_millimes and exists (select 1 from public.codes_promo cp where cp.boutique_id = p_c.boutique_id and cp.id = p_c.code_promo_id and cp.type = 'livraison') then
    v_remise := v_frais;
  end if;
  v_total := p_c.sous_total_millimes + v_frais - v_remise;$b$,
  $a$  v_zone    text := p_c.livraison_zone_nom;$a$,
  $b$  v_remise  bigint := p_c.remise_millimes;
  v_zone    text := p_c.livraison_zone_nom;$b$,
  $a$         frais_livraison_millimes = v_frais, total_millimes = v_total$a$,
  $b$         frais_livraison_millimes = v_frais, remise_millimes = v_remise, total_millimes = v_total$b$);
