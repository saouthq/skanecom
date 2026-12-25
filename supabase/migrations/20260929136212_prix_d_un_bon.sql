-- =====================================================================
-- LE PRIX D'UN BON DÉJÀ REÇU SE CORRIGE
--
-- Mourad N100 : à la réception, 175 tapé au lieu de 17,5. Le prix d'achat
-- moyen passe de 17,012 à 24,911, au-dessus du prix de vente, et le bon ne
-- se reprend plus : il a refait la moyenne à la main pour la taper sur la
-- fiche. L'écran pose désormais la question avant (gestion_prix_de_vente_ht
-- lui donne le prix de vente hors taxe à comparer), et le prix du bon se
-- corrige après (gestion_corriger_prix_arrivage).
--
-- Corriger, c'est retirer l'écart que le mauvais prix a mis dans la moyenne :
-- sa part à la réception (les pièces reçues sur celles en rayon), diluée par
-- les arrivages suivants, annulée si quelqu'un a réécrit le prix d'achat
-- depuis (alors c'est lui qui a raison). Les ventes faites entre-temps
-- portent le coût du jour de la vente : celles des commandes livrées un mois
-- passé ne bougent pas, ce mois est peut-être déjà chez le comptable ; les
-- autres suivent.
--
-- La trace : une ligne « correction » dans l'historique des prix d'achat,
-- avec l'ancien prix du bon et le nouveau, même quand la moyenne ne bouge pas.
-- =====================================================================

alter table public.couts_historique
  add column prix_bon_millimes bigint check (prix_bon_millimes >= 0),
  add column prix_bon_avant_millimes bigint check (prix_bon_avant_millimes >= 0);
comment on column public.couts_historique.prix_bon_millimes is
  'Le prix du bon au moment de cette ligne : figé quand le bon est corrigé (avant, c''est celui d''arrivage_prix).';
comment on column public.couts_historique.prix_bon_avant_millimes is
  'Une correction : ce que le bon disait avant elle.';
alter table public.couts_historique drop constraint couts_historique_provenance_check;
alter table public.couts_historique add constraint couts_historique_provenance_check
  check (provenance in ('depart', 'saisie', 'grille', 'fichier', 'defait', 'arrivage', 'correction'));

-- Les pièces d'un arrivage entrées en stock, retrouvées au journal du stock : la réception écrit
-- son mouvement dans la même transaction, avec le nom de l'arrivage.
create function private.entree_de_l_arrivage(p_boutique_id uuid, p_arrivage_id uuid, p_variante_id uuid)
returns table (quantite integer, stock_apres integer, le timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.delta, m.stock_apres, m.created_at
    from public.arrivages a
    join public.stock_mouvements m
      on m.boutique_id = a.boutique_id and m.variante_id = p_variante_id and m.motif = 'reception'
     and m.commentaire = 'Arrivage « ' || a.nom || ' »'
     and m.created_at >= a.recu_le and m.created_at < a.recu_le + interval '5 minutes'
   where a.boutique_id = p_boutique_id and a.id = p_arrivage_id and a.statut = 'recu'
   order by m.created_at
   limit 1;
$$;
revoke all on function private.entree_de_l_arrivage(uuid, uuid, uuid) from public, anon, authenticated;

-- Le stock tel que la moyenne l'a vu, à un moment : après la réception, et les précommandes servies.
create function private.stock_au_moment(p_boutique_id uuid, p_variante_id uuid, p_le timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select m.stock_apres from public.stock_mouvements m
   where m.boutique_id = p_boutique_id and m.variante_id = p_variante_id and m.created_at <= p_le
   order by m.created_at desc limit 1;
$$;
revoke all on function private.stock_au_moment(uuid, uuid, timestamptz) from public, anon, authenticated;

create function private.corrige_prix_recu(p_boutique_id uuid, p_arrivage_id uuid, p_variante_id uuid, p_ancien bigint, p_nouveau bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entree  record;
  v_ligne   public.couts_historique;
  v_avant   bigint;      -- la moyenne juste avant la réception
  v_rayon   integer;     -- les pièces qu'elle portait
  v_ecart   numeric;     -- ce qu'il faut ajouter à la moyenne, au moment où l'on en est
  v_depuis  timestamptz;
  v_mois    timestamptz := date_trunc('month', now() at time zone 'Africa/Tunis') at time zone 'Africa/Tunis';
  v_moyen   bigint;
  v_neuf    bigint;
  v_ventes  integer := 0;
  v_n       integer;
  v_repris  boolean := false;
  e         record;
begin
  select * into v_entree from private.entree_de_l_arrivage(p_boutique_id, p_arrivage_id, p_variante_id);
  if v_entree.le is null then
    raise exception 'Cette déclinaison n''a pas été reçue avec cet arrivage' using errcode = 'check_violation', hint = 'pas_recue';
  end if;
  select c.prix_achat_millimes into v_moyen from public.couts_variantes c
   where c.boutique_id = p_boutique_id and c.variante_id = p_variante_id for update;

  -- La moyenne d'avant et les pièces en rayon, comme private.recoit_au_prix les a lues.
  select h.* into v_ligne from public.couts_historique h
   where h.boutique_id = p_boutique_id and h.variante_id = p_variante_id and h.arrivage_id = p_arrivage_id and h.provenance = 'arrivage'
     and h.created_at >= v_entree.le
   order by h.created_at limit 1;
  if v_ligne.id is not null then
    v_avant := v_ligne.prix_avant;
    v_rayon := private.stock_au_moment(p_boutique_id, p_variante_id, v_ligne.created_at) - v_entree.quantite;
    v_depuis := v_ligne.created_at;
  else
    select h.prix_apres into v_avant from public.couts_historique h
     where h.boutique_id = p_boutique_id and h.variante_id = p_variante_id and h.created_at < v_entree.le
     order by h.created_at desc limit 1;
    v_rayon := v_entree.stock_apres - v_entree.quantite;
    v_depuis := v_entree.le;
  end if;

  if p_ancien is null and v_avant is null then
    -- Reçu sans prix, et on n'en connaissait aucun : le premier prix, si personne n'en a écrit depuis.
    v_neuf := coalesce(v_moyen, p_nouveau);
    v_repris := v_moyen is not null;
  else
    -- Reçu sans prix : ces pièces avaient pris la moyenne d'avant.
    v_ecart := (p_nouveau - coalesce(p_ancien, v_avant))::numeric
               * case when v_avant is null or v_rayon <= 0 then 1 else v_entree.quantite::numeric / (v_rayon + v_entree.quantite) end;
    for e in
      select h.created_at as le, h.provenance, h.prix_avant,
             private.stock_au_moment(p_boutique_id, p_variante_id, h.created_at) as stock,
             (select m.delta from public.stock_mouvements m
               where m.boutique_id = p_boutique_id and m.variante_id = p_variante_id and m.motif = 'reception' and m.created_at <= h.created_at
               order by m.created_at desc limit 1) as quantite
        from public.couts_historique h
       where h.boutique_id = p_boutique_id and h.variante_id = p_variante_id and h.created_at > v_depuis
      union all
      -- Un arrivage reçu au prix de la moyenne du moment : elle n'a pas bougé, il n'a pas de ligne, mais il pèse.
      select r.le, 'arrivage', ap.prix_achat_millimes, r.stock_apres, r.quantite
        from public.arrivage_prix ap
        cross join lateral private.entree_de_l_arrivage(p_boutique_id, ap.arrivage_id, p_variante_id) r
       where ap.boutique_id = p_boutique_id and ap.variante_id = p_variante_id and ap.arrivage_id <> p_arrivage_id and r.le > v_depuis
         and not exists (select 1 from public.couts_historique h
                          where h.boutique_id = p_boutique_id and h.variante_id = p_variante_id and h.arrivage_id = ap.arrivage_id and h.provenance = 'arrivage')
       order by 1
    loop
      v_ventes := v_ventes + private.corrige_couts_vendus(p_boutique_id, p_variante_id, v_depuis, e.le, v_mois, v_ecart);
      v_depuis := e.le;
      if e.provenance = 'arrivage' then
        v_ecart := case when e.prix_avant is null or e.stock - e.quantite <= 0 then 0
                        else v_ecart * (e.stock - e.quantite) / e.stock end;
      elsif e.provenance <> 'correction' then
        v_ecart := 0;
        v_repris := true;
      end if;
      exit when v_ecart = 0;
    end loop;
    if v_ecart <> 0 then
      v_n := private.corrige_couts_vendus(p_boutique_id, p_variante_id, v_depuis, 'infinity', v_mois, v_ecart);
      v_ventes := v_ventes + v_n;
    end if;
    -- Prix d'achat retiré depuis : il reste retiré.
    v_neuf := case when v_moyen is not null then greatest(0, v_moyen + round(v_ecart)::bigint) end;
  end if;

  if v_neuf is distinct from v_moyen then
    -- Le déclencheur (private.trace_cout) inscrit la ligne ; le prix du bon s'y ajoute juste après.
    perform set_config('skanecom.motif_cout', 'correction ' || p_arrivage_id, true);
    insert into public.couts_variantes (boutique_id, variante_id, prix_achat_millimes, updated_by)
    values (p_boutique_id, p_variante_id, v_neuf, auth.uid())
    on conflict (boutique_id, variante_id) do update
      set prix_achat_millimes = excluded.prix_achat_millimes, updated_at = now(), updated_by = excluded.updated_by;
    perform set_config('skanecom.motif_cout', '', true);
    update public.couts_historique h set prix_bon_millimes = p_nouveau, prix_bon_avant_millimes = p_ancien
     where h.id = (select x.id from public.couts_historique x
                    where x.boutique_id = p_boutique_id and x.variante_id = p_variante_id and x.arrivage_id = p_arrivage_id and x.provenance = 'correction'
                    order by x.created_at desc limit 1);
  else
    insert into public.couts_historique (boutique_id, variante_id, prix_avant, prix_apres, provenance, arrivage_id, auteur_id, prix_bon_millimes, prix_bon_avant_millimes)
    values (p_boutique_id, p_variante_id, v_moyen, v_moyen, 'correction', p_arrivage_id, auth.uid(), p_nouveau, p_ancien);
  end if;
  return jsonb_build_object('variante_id', p_variante_id, 'avant', p_ancien, 'apres', p_nouveau,
                            'moyen_avant', v_moyen, 'moyen_apres', v_neuf, 'repris', v_repris, 'ventes', v_ventes);
end;
$$;
revoke all on function private.corrige_prix_recu(uuid, uuid, uuid, bigint, bigint) from public, anon, authenticated;

-- Le coût des pièces vendues entre deux moments : seulement tant que la commande n'est pas livrée, ou livrée ce mois-ci.
create function private.corrige_couts_vendus(p_boutique_id uuid, p_variante_id uuid, p_de timestamptz, p_a timestamptz, p_mois timestamptz, p_ecart numeric)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if round(p_ecart) = 0 then return 0; end if;
  update public.couts_lignes k set cout_unitaire_millimes = greatest(0, k.cout_unitaire_millimes + round(p_ecart)::bigint)
    from public.commande_lignes l
    join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
   where k.boutique_id = p_boutique_id and l.boutique_id = k.boutique_id and l.id = k.ligne_id
     and l.variante_id = p_variante_id and l.created_at > p_de and l.created_at <= p_a
     and (c.livree_at is null or c.livree_at >= p_mois);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function private.corrige_couts_vendus(uuid, uuid, timestamptz, timestamptz, timestamptz, numeric) from public, anon, authenticated;

create function public.gestion_corriger_prix_arrivage(p_boutique_id uuid, p_arrivage_id uuid, p_prix jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a       public.arrivages;
  v_l       record;
  v_une     jsonb;
  v_faites  jsonb := '[]'::jsonb;
  v_n       integer;
  v_reliquat integer := 0;
begin
  perform private.achats_exige(p_boutique_id);
  if p_prix is null or jsonb_typeof(p_prix) <> 'array' or jsonb_array_length(p_prix) = 0 or jsonb_array_length(p_prix) > 500 then
    raise exception 'Indiquez au moins un prix' using errcode = 'check_violation', hint = 'prix_achat';
  end if;
  perform private.prix_lisibles(p_prix);
  select a.* into v_a from public.arrivages a where a.boutique_id = p_boutique_id and a.id = p_arrivage_id for update;
  if not found then
    raise exception 'Cet arrivage n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  if v_a.statut <> 'recu' then
    raise exception 'Seul un arrivage reçu se corrige ainsi' using errcode = 'check_violation', hint = 'pas_recu';
  end if;

  -- Un champ laissé vide ne change rien ; le même prix non plus : l'envoi répété ne corrige qu'une fois.
  for v_l in
    select distinct on (al.variante_id) al.variante_id, ap.prix_achat_millimes as ancien, (x ->> 'prix_achat')::bigint as nouveau
      from jsonb_array_elements(p_prix) x
      join public.arrivage_lignes al on al.boutique_id = p_boutique_id and al.arrivage_id = v_a.id and al.variante_id::text = x ->> 'variante_id'
      left join public.arrivage_prix ap on ap.boutique_id = al.boutique_id and ap.arrivage_id = al.arrivage_id and ap.variante_id = al.variante_id
     where x ->> 'prix_achat' is not null
     order by al.variante_id
  loop
    continue when v_l.nouveau is not distinct from v_l.ancien;
    -- L'historique garde le prix que ce bon disait alors.
    update public.couts_historique h set prix_bon_millimes = v_l.ancien
     where h.boutique_id = p_boutique_id and h.arrivage_id = v_a.id and h.variante_id = v_l.variante_id
       and h.provenance = 'arrivage' and h.prix_bon_millimes is null;
    v_une := private.corrige_prix_recu(p_boutique_id, v_a.id, v_l.variante_id, v_l.ancien, v_l.nouveau);
    insert into public.arrivage_prix (boutique_id, arrivage_id, variante_id, prix_achat_millimes)
    values (p_boutique_id, v_a.id, v_l.variante_id, v_l.nouveau)
    on conflict (boutique_id, arrivage_id, variante_id) do update set prix_achat_millimes = excluded.prix_achat_millimes;
    -- Le reliquat encore attendu a recopié le même prix : il se corrige avec lui.
    update public.arrivage_prix ap set prix_achat_millimes = v_l.nouveau
      from public.arrivages r
     where r.boutique_id = p_boutique_id and r.reliquat_de = v_a.id and r.statut = 'attendu'
       and ap.boutique_id = r.boutique_id and ap.arrivage_id = r.id and ap.variante_id = v_l.variante_id and ap.prix_achat_millimes = v_l.ancien;
    get diagnostics v_n = row_count;
    v_reliquat := v_reliquat + v_n;
    v_faites := v_faites || v_une;
  end loop;

  if jsonb_array_length(v_faites) > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'arrivage.prix', v_a.id::text, null,
      jsonb_build_object('nom', v_a.nom, 'prix', v_faites));
  end if;
  return jsonb_build_object('nom', v_a.nom, 'corriges', jsonb_array_length(v_faites),
    'moyens', (select count(*) from jsonb_array_elements(v_faites) f where f -> 'moyen_avant' is distinct from f -> 'moyen_apres'),
    'repris', (select count(*) from jsonb_array_elements(v_faites) f where (f ->> 'repris')::boolean),
    'ventes', (select coalesce(sum((f ->> 'ventes')::integer), 0) from jsonb_array_elements(v_faites) f),
    'reliquat', v_reliquat);
end;
$$;
revoke all on function public.gestion_corriger_prix_arrivage(uuid, uuid, jsonb) from public, anon;
grant execute on function public.gestion_corriger_prix_arrivage(uuid, uuid, jsonb) to authenticated;

-- Le prix de vente hors taxe de chaque déclinaison, à comparer au prix d'achat qu'on tape.
create function public.gestion_prix_de_vente_ht(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tva smallint;
begin
  perform private.achats_exige(p_boutique_id);
  v_tva := private.tva_defaut(p_boutique_id);
  return coalesce((select jsonb_object_agg(v.id, private.ht_de(v.prix_millimes, coalesce(p.tva, v_tva)))
                     from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
                    where v.boutique_id = p_boutique_id and v.actif and v.prix_millimes > 0), '{}'::jsonb);
end;
$$;
revoke all on function public.gestion_prix_de_vente_ht(uuid) from public, anon;
grant execute on function public.gestion_prix_de_vente_ht(uuid) to authenticated;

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


-- Les arrivages reçus : ce qui est vraiment entré (le bon annonce, la réception compte), et les prix corrigés depuis.
select pg_temp.retouche('public.gestion_arrivages_achats(uuid)',
  $a$'prix', coalesce((select jsonb_object_agg(ap.variante_id$a$,
  $b$'recues', case when a.statut = 'recu' then coalesce((
                 select jsonb_object_agg(al.variante_id, r.quantite)
                   from public.arrivage_lignes al
                   cross join lateral private.entree_de_l_arrivage(al.boutique_id, al.arrivage_id, al.variante_id) r
                  where al.boutique_id = a.boutique_id and al.arrivage_id = a.id), '{}'::jsonb) end,
               'corrections', case when a.statut = 'recu' then coalesce((
                 select jsonb_agg(jsonb_build_object('variante_id', h.variante_id, 'avant', h.prix_bon_avant_millimes, 'apres', h.prix_bon_millimes, 'le', h.created_at,
                                                     'par', (select u.email from auth.users u where u.id = h.auteur_id)) order by h.created_at desc)
                   from public.couts_historique h
                  where h.boutique_id = a.boutique_id and h.arrivage_id = a.id and h.provenance = 'correction'), '[]'::jsonb) end,
               'prix', coalesce((select jsonb_object_agg(ap.variante_id$b$);

-- L'historique d'un prix d'achat : le prix que le bon disait à ce moment-là, et ce qu'une correction a remplacé.
select pg_temp.retouche('public.gestion_couts_historique(uuid,uuid)',
  $a$'arrivage', a.nom, 'prix_arrivage', ap.prix_achat_millimes)$a$,
  $b$'arrivage', a.nom, 'prix_arrivage', coalesce(h.prix_bon_millimes, ap.prix_achat_millimes), 'prix_arrivage_avant', h.prix_bon_avant_millimes)$b$);
