-- =====================================================================
-- SkanEcom — CHAQUE COMMANDE SAIT D'OÙ ELLE PART (alpha, Mourad, N036)
-- =====================================================================
--
-- « J'ai 20 disjoncteurs 32A à Gabès ; une commande livrée à Gabès, le journal
-- retire les 5 du Magasin Sfax. L'écran de préparation ne dit pas dans quel lieu
-- prendre les pièces et ne permet pas d'en changer. »
--
-- LE LIEU D'UNE COMMANDE (commandes.lieu_id), dès que la boutique range son stock
-- en lieux :
--   · un retrait : le magasin choisi ;
--   · une livraison : le lieu qui dessert le gouvernorat (lieux_stock.dessert), à
--     défaut celui qui sert les commandes, comme avant ;
--   · une vente au comptoir : le lieu où l'on vend.
-- Une vente prend d'abord dans ce lieu, puis dans les autres, dans l'ordre d'avant.
-- Le stock à vendre en ligne (variantes.stock) ne change pas : seule sa répartition.
--
-- L'ÉQUIPE CHANGE LE LIEU tant que la commande n'est pas partie : les pièces
-- réservées suivent, autant que le nouveau lieu en a ; le journal du stock garde
-- deux lignes « transfert » par article, au numéro de la commande.
--
-- Une boutique à un seul stock : lieu_id reste vide, rien ne change.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Le lieu d'une commande
-- ---------------------------------------------------------------------
alter table public.lieux_stock add column dessert text[] not null default '{}';
comment on column public.lieux_stock.dessert is
  'Les gouvernorats que ce lieu sert d''abord (codes) : une livraison qui y va part d''ici. Un gouvernorat n''a qu''un lieu.';
comment on column public.commandes.lieu_id is
  'D''où part la commande : le magasin de retrait choisi, le lieu qui dessert le gouvernorat, ou celui qui sert les commandes. Vide sans lieux de stock.';

-- Les lieux entre lesquels on choisit : { id, nom }, dans l'ordre ; null s'il n'y en a pas deux.
create function private.choix_lieux(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.lieux_actifs(p_boutique_id) then (
    select case when count(*) > 1 then jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom) order by x.position, x.created_at) end
      from public.lieux_stock x where x.boutique_id = p_boutique_id) end;
$$;
revoke execute on function private.choix_lieux(uuid) from public, anon, authenticated;

create function private.lieu_habituel(p_boutique_id uuid, p_mode text, p_gouvernorat text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.lieux_actifs(p_boutique_id) then (
    select x.id from public.lieux_stock x where x.boutique_id = p_boutique_id
     order by (p_mode = 'domicile' and p_gouvernorat = any (x.dessert)) desc nulls last, x.sert_les_commandes desc, x.position, x.created_at
     limit 1) end;
$$;
revoke execute on function private.lieu_habituel(uuid, text, text) from public, anon, authenticated;

-- (son nom la fait passer avant commandes_note_magasin, qui lit le lieu posé ici)
create function private.commande_prend_lieu()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.lieu_id is null then
    new.lieu_id := private.lieu_habituel(new.boutique_id, new.mode_livraison, new.livraison_gouvernorat);
  end if;
  return new;
end;
$$;
revoke execute on function private.commande_prend_lieu() from public, anon, authenticated;
create trigger commandes_lieu before insert on public.commandes
  for each row execute function private.commande_prend_lieu();

-- Les commandes d'avant, dans une boutique qui a déjà des lieux : celui où elles ont pris le plus de pièces,
-- sinon (elles attendent encore) celui qui sert les commandes.
update public.commandes c set lieu_id = coalesce(
    (select ml.lieu_id
       from public.stock_mouvements m
       join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
      where m.boutique_id = c.boutique_id and m.commande_id = c.id and ml.delta < 0
      group by ml.lieu_id order by sum(ml.delta), ml.lieu_id limit 1),
    case when c.statut in ('a_arbitrer', 'recue', 'confirmee') then private.lieu_habituel(c.boutique_id, c.mode_livraison, null) end)
 where c.lieu_id is null and exists (select 1 from public.lieux_stock x where x.boutique_id = c.boutique_id);


-- ---------------------------------------------------------------------
-- Une vente prend d'abord dans le lieu de la commande
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.repartit_mouvement()',
  $a$  v_reste  integer;$a$,
  $b$  v_ici    uuid;
  v_reste  integer;$b$,
  $a$  if new.delta > 0 then
    if v_lieu is null$a$,
  $b$  if new.commande_id is not null then
    select c.lieu_id into v_ici from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  end if;

  if new.delta > 0 then
    if v_lieu is null$b$,
  $a$      select x.id into v_lieu from public.lieux_stock x where x.boutique_id = new.boutique_id
       order by x.sert_les_commandes desc, x.position, x.created_at limit 1;$a$,
  $b$      select x.id into v_lieu from public.lieux_stock x where x.boutique_id = new.boutique_id
       order by x.id is not distinct from v_ici desc, x.sert_les_commandes desc, x.position, x.created_at limit 1;$b$,
  -- Un arrivage reçu dans un lieu sert aussitôt les précommandes : la vente n'est pas tenue à ce seul lieu
  -- (cinq pièces promises, trois reçues au dépôt, deux déjà au magasin : la réception échouait).
  $a$  if v_lieu is not null then
    select coalesce((select s.quantite$a$,
  $b$  if v_lieu is not null and new.motif::text <> 'vente' then
    select coalesce((select s.quantite$b$,
  $a$  -- Sans lieu dit (une vente) : le lieu qui sert les commandes d'abord, puis les autres dans leur ordre.$a$,
  $b$  -- Une vente : le lieu de la commande d'abord, puis celui où la pièce vient d'arriver, celui qui sert les
  -- commandes, et les autres dans leur ordre.$b$,
  $a$     order by x.sert_les_commandes desc, x.position, x.created_at
  loop$a$,
  $b$     order by x.id is not distinct from v_ici desc, x.id is not distinct from v_lieu desc,
              x.sert_les_commandes desc, x.position, x.created_at
  loop$b$);

-- Les pièces promises, par lieu : un changement de lieu les a déplacées (lignes « transfert » de la commande).
select pg_temp.retouche('private.stock_reserve_lieux(uuid)',
  $a$m.motif in ('vente', 'annulation')$a$, $b$m.motif::text in ('vente', 'annulation', 'transfert')$b$);


-- ---------------------------------------------------------------------
-- Où prendre les pièces ; changer de lieu
-- ---------------------------------------------------------------------
-- Ce que la commande tient, article par article et lieu par lieu.
create function private.prises_de_commande(p_boutique_id uuid, p_commande_id uuid)
returns table (variante_id uuid, lieu_id uuid, quantite integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.variante_id, ml.lieu_id, (-sum(ml.delta))::integer
    from public.stock_mouvements m
    join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
   where m.boutique_id = p_boutique_id and m.commande_id = p_commande_id
   group by m.variante_id, ml.lieu_id
  having sum(ml.delta) < 0;
$$;
revoke execute on function private.prises_de_commande(uuid, uuid) from public, anon, authenticated;

-- « 3 au Magasin Gabès, 2 au Dépôt », pour l'écran : le lieu de la commande d'abord. (p_variante_id nul : toute la commande)
create function private.ou_prendre(p_boutique_id uuid, p_commande_id uuid, p_lieu_id uuid, p_variante_id uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('lieu', x.nom, 'quantite', q.n, 'ici', x.id is not distinct from p_lieu_id)
                   order by x.id is not distinct from p_lieu_id desc, x.position, x.created_at)
    from (select p.lieu_id, sum(p.quantite)::integer as n from private.prises_de_commande(p_boutique_id, p_commande_id) p
           where p_variante_id is null or p.variante_id = p_variante_id group by p.lieu_id) q
    join public.lieux_stock x on x.boutique_id = p_boutique_id and x.id = q.lieu_id;
$$;
revoke execute on function private.ou_prendre(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- D'où cette commande peut partir : ce que chaque lieu a d'elle (ses pièces, plus celles qu'elle y tient déjà).
-- Un retrait ne change que pour un autre magasin ouvert au retrait. Partie : null, on ne change plus.
create function private.lieux_possibles(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_c.statut in ('a_arbitrer', 'recue', 'confirmee') and private.choix_lieux(p_c.boutique_id) is not null then (
    select jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom, 'articles', a.total, 'complets', a.complets)
                     order by x.position, x.created_at)
      from public.lieux_stock x
      cross join lateral (
        select count(*)::integer as total,
               count(*) filter (where coalesce(s.quantite, 0) + coalesce(p.quantite, 0) >= l.quantite)::integer as complets
          from (select cl.variante_id, sum(cl.quantite)::integer as quantite from public.commande_lignes cl
                 where cl.boutique_id = p_c.boutique_id and cl.commande_id = p_c.id and cl.variante_id is not null
                   and not (cl.precommande and cl.precommande_servie_le is null)
                 group by cl.variante_id) l
          left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = l.variante_id
          left join private.prises_de_commande(p_c.boutique_id, p_c.id) p on p.lieu_id = x.id and p.variante_id = l.variante_id) a
     where x.boutique_id = p_c.boutique_id and (p_c.magasin is null or x.retrait or x.id = p_c.lieu_id)) end;
$$;
revoke execute on function private.lieux_possibles(public.commandes) from public, anon, authenticated;

-- Les pièces suivent : ce que la commande tient ailleurs passe au nouveau lieu, autant qu'il en a. Le stock à
-- vendre ne bouge pas : une pièce rendue ici, une prise là, deux lignes au journal.
create function private.deplace_commande(p_c public.commandes, p_lieu_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p          record;
  v_nom      text;
  v_la       integer;
  v_stock    integer;
  v_n        integer;
  v_pieces   integer := 0;
begin
  select x.nom into v_nom from public.lieux_stock x where x.boutique_id = p_c.boutique_id and x.id = p_lieu_id;
  -- Les déclinaisons verrouillées dans un ordre stable, comme une commande qui se passe.
  perform 1 from public.variantes v
   where v.boutique_id = p_c.boutique_id and v.id in (select x.variante_id from private.prises_de_commande(p_c.boutique_id, p_c.id) x)
   order by v.id for update;
  for p in
    select q.variante_id, q.lieu_id, q.quantite, x.nom
      from private.prises_de_commande(p_c.boutique_id, p_c.id) q
      join public.lieux_stock x on x.boutique_id = p_c.boutique_id and x.id = q.lieu_id
     where q.lieu_id <> p_lieu_id
     order by q.variante_id, q.quantite desc, q.lieu_id
  loop
    select coalesce((select s.quantite from public.stock_lieux s
                      where s.boutique_id = p_c.boutique_id and s.lieu_id = p_lieu_id and s.variante_id = p.variante_id), 0) into v_la;
    v_n := least(p.quantite, v_la);
    continue when v_n <= 0;
    select v.stock into v_stock from public.variantes v where v.boutique_id = p_c.boutique_id and v.id = p.variante_id;
    perform set_config('skanecom.lieu', p.lieu_id::text, true);
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_c.boutique_id, p.variante_id, v_n, v_stock, 'transfert', p_c.id, 'Commande ' || p_c.numero || ' : rendu ici, pris à ' || v_nom, private.auteur());
    perform set_config('skanecom.lieu', p_lieu_id::text, true);
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_c.boutique_id, p.variante_id, -v_n, v_stock, 'transfert', p_c.id, 'Commande ' || p_c.numero || ' : pris ici au lieu de ' || p.nom, private.auteur());
    perform set_config('skanecom.lieu', '', true);
    v_pieces := v_pieces + v_n;
  end loop;
  update public.commandes set lieu_id = p_lieu_id where boutique_id = p_c.boutique_id and id = p_c.id;
  return jsonb_build_object('lieu', v_nom, 'pieces', v_pieces,
    'ailleurs', (select coalesce(sum(q.quantite), 0)::integer from private.prises_de_commande(p_c.boutique_id, p_c.id) q where q.lieu_id <> p_lieu_id));
end;
$$;
revoke execute on function private.deplace_commande(public.commandes, uuid) from public, anon, authenticated;

create function public.gestion_changer_lieu_commande(p_boutique_id uuid, p_numero text, p_lieu_id uuid, p_statut_attendu text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_avant text;
  v_res   jsonb;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', p_statut_attendu);
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
    raise exception 'Cette commande est déjà partie : son lieu ne se change plus' using errcode = 'check_violation', hint = 'change';
  end if;
  if not private.lieux_actifs(p_boutique_id)
     or not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  -- (le même lieu, deux fois : rien à refaire)
  if v_c.lieu_id is not distinct from p_lieu_id then
    return jsonb_build_object('lieu', (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id), 'pieces', 0, 'ailleurs', 0, 'inchange', true);
  end if;
  if v_c.magasin is not null and not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id and x.retrait) then
    raise exception 'Le client vient retirer cette commande : choisissez un magasin ouvert au retrait' using errcode = 'check_violation', hint = 'magasin';
  end if;
  select x.nom into v_avant from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_c.lieu_id;
  v_res := private.deplace_commande(v_c, p_lieu_id);
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Lieu changé : ' || coalesce(v_avant, '—') || ' → ' || (v_res ->> 'lieu'), private.auteur());
  return v_res || jsonb_build_object('retrait', v_c.magasin is not null);
end;
$$;
revoke execute on function public.gestion_changer_lieu_commande(uuid, text, uuid, text) from public, anon;
grant  execute on function public.gestion_changer_lieu_commande(uuid, text, uuid, text) to authenticated, service_role;

-- Une adresse corrigée pour un autre gouvernorat (par l'équipe ou par le client) : le lieu suit, sauf si
-- l'équipe en avait choisi un autre que l'habituel.
create function private.lieu_suit_adresse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avant uuid := private.lieu_habituel(old.boutique_id, old.mode_livraison, old.livraison_gouvernorat);
  v_apres uuid := private.lieu_habituel(new.boutique_id, new.mode_livraison, new.livraison_gouvernorat);
  v_res   jsonb;
begin
  if new.statut in ('a_arbitrer', 'recue', 'confirmee') and new.lieu_id is not distinct from v_avant and v_apres is distinct from v_avant and v_apres is not null then
    v_res := private.deplace_commande(new, v_apres);
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (new.boutique_id, new.id, new.statut, new.statut,
            'Lieu changé : ' || coalesce((select x.nom from public.lieux_stock x where x.boutique_id = new.boutique_id and x.id = v_avant), '—')
            || ' → ' || (v_res ->> 'lieu') || ', qui dessert la nouvelle adresse', private.auteur());
  end if;
  return null;
end;
$$;
revoke execute on function private.lieu_suit_adresse() from public, anon, authenticated;
create trigger commandes_lieu_suit_adresse after update of livraison_gouvernorat on public.commandes
  for each row when (old.livraison_gouvernorat is distinct from new.livraison_gouvernorat and new.lieu_id is not null)
  execute function private.lieu_suit_adresse();


-- ---------------------------------------------------------------------
-- La fiche, la liste, les bordereaux
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_commande(uuid,text)',
  $a$    'contact', jsonb_build_object('nom', c.contact_nom,$a$,
  $b$    -- D'où elle part, et d'où elle pourrait partir (…_lieu_des_commandes) ; null à un seul lieu.
    'lieu', case when private.choix_lieux(c.boutique_id) is not null then
              (select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,
    'lieux', private.lieux_possibles(c),
    'contact', jsonb_build_object('nom', c.contact_nom,$b$,
  $a$'stock_restant', v.stock,$a$,
  $b$'stock_restant', v.stock,
               'prises', case when private.choix_lieux(c.boutique_id) is not null then private.ou_prendre(c.boutique_id, c.id, c.lieu_id, l.variante_id) end,$b$);

select pg_temp.retouche('public.gestion_liste_commandes(uuid,text,text,integer,integer,boolean)',
  $a$p_moi boolean DEFAULT false)$a$, $b$p_moi boolean DEFAULT false, p_lieu uuid DEFAULT NULL::uuid)$b$,
  $a$  v_resultat jsonb;
begin$a$, $b$  v_resultat jsonb;
  v_lieux    jsonb := private.choix_lieux(p_boutique_id);
begin$b$,
  $a$      and (not coalesce(p_moi, false) or c.pris_par = auth.uid())$a$,
  $b$      and (not coalesce(p_moi, false) or c.pris_par = auth.uid())
      and (p_lieu is null or c.lieu_id = p_lieu)$b$,
  $a$      from public.commandes c where c.boutique_id = p_boutique_id),$a$,
  $b$      from public.commandes c where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)),
    -- Les lieux de la boutique, avec ce que chacun a à cette étape ; null à un seul lieu.
    'lieux', (select jsonb_agg(l.x || jsonb_build_object('nombre', (
                       select count(*) from public.commandes c
                        where c.boutique_id = p_boutique_id and c.lieu_id = (l.x ->> 'id')::uuid and c.statut = any (v_statuts)
                          and (v_etape <> 'a_preparer' or not c.en_attente_arrivage) and (v_etape <> 'precommandes' or c.en_attente_arrivage)))
                     order by l.n)
                from jsonb_array_elements(v_lieux) with ordinality as l(x, n)),$b$,
  $a$        'mode_livraison', p.mode_livraison,$a$,
  $b$        'lieu', case when v_lieux is not null then (select x.nom from public.lieux_stock x where x.boutique_id = p.boutique_id and x.id = p.lieu_id) end,
        'prises', case when v_lieux is not null and v_etape = 'a_preparer' then private.ou_prendre(p.boutique_id, p.id, p.lieu_id) end,
        'mode_livraison', p.mode_livraison,$b$);
drop function public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean);
revoke execute on function public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid) from public, anon;
grant  execute on function public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid) to authenticated, service_role;

select pg_temp.retouche('public.gestion_bordereaux(uuid,text[],text)',
  $a$p_etape text DEFAULT NULL::text)$a$, $b$p_etape text DEFAULT NULL::text, p_lieu uuid DEFAULT NULL::uuid)$b$,
  $a$AS $function$
begin$a$, $b$AS $function$
declare
  v_lieux jsonb := private.choix_lieux(p_boutique_id);
begin$b$,
  $a$    'commandes', coalesce(($a$,
  $b$    'lieux', v_lieux,
    'commandes', coalesce(($b$,
  $a$               'zone', c.livraison_zone_nom, 'note_client', c.note_client,$a$,
  $b$               'zone', c.livraison_zone_nom, 'note_client', c.note_client,
               -- Le colis part de ce lieu : son adresse et son téléphone, s'il en a, sont ceux de l'expéditeur.
               'lieu', case when v_lieux is not null then (
                 select jsonb_build_object('nom', x.nom, 'adresse', x.adresse, 'ville', x.ville, 'telephone', x.telephone)
                   from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,$b$,
  $a$'reference', l.sku, 'quantite', l.quantite)$a$,
  $b$'reference', l.sku, 'quantite', l.quantite,
                                                     'prises', case when v_lieux is not null then private.ou_prendre(c.boutique_id, c.id, c.lieu_id, l.variante_id) end)$b$,
  $a$         and c.mode_livraison = 'domicile'$a$,
  $b$         and c.mode_livraison = 'domicile'
         and (p_lieu is null or c.lieu_id = p_lieu)$b$,
  $a$                  where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait'$a$,
  $b$                  where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait' and (p_lieu is null or c.lieu_id = p_lieu)$b$);
drop function public.gestion_bordereaux(uuid, text[], text);
revoke execute on function public.gestion_bordereaux(uuid, text[], text, uuid) from public, anon;
grant  execute on function public.gestion_bordereaux(uuid, text[], text, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Régler un lieu : les gouvernorats qu'il sert d'abord ; le premier lieu
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_lieux(uuid)',
  $a$'pieces', (select coalesce(sum(s.quantite), 0)::int$a$, $b$'dessert', to_jsonb(x.dessert),
               'pieces', (select coalesce(sum(s.quantite), 0)::int$b$);

create function public.gestion_regler_desserte_lieu(p_boutique_id uuid, p_lieu_id uuid, p_gouvernorats text[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nom   text;
  v_codes text[] := array(select distinct g.code from public.gouvernorats g where g.code = any (coalesce(p_gouvernorats, '{}')) and g.actif order by g.code);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if cardinality(v_codes) <> (select count(distinct x) from unnest(coalesce(p_gouvernorats, '{}')) x) then
    raise exception 'Gouvernorat inconnu' using errcode = 'check_violation', hint = 'gouvernorat';
  end if;
  select x.nom into v_nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id for update;
  if not found then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  -- Un gouvernorat n'a qu'un lieu : le donner à celui-ci le retire aux autres.
  update public.lieux_stock x set dessert = array(select d from unnest(x.dessert) d where d <> all (v_codes))
   where x.boutique_id = p_boutique_id and x.id <> p_lieu_id and x.dessert && v_codes;
  update public.lieux_stock x set dessert = v_codes where x.boutique_id = p_boutique_id and x.id = p_lieu_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'lieu.desserte', v_nom, null, jsonb_build_object('gouvernorats', to_jsonb(v_codes)));
  return cardinality(v_codes);
end;
$$;
revoke execute on function public.gestion_regler_desserte_lieu(uuid, uuid, text[]) from public, anon;
grant  execute on function public.gestion_regler_desserte_lieu(uuid, uuid, text[]) to authenticated, service_role;

-- Le premier lieu nommé reçoit le stock présent, et les commandes en cours : elles en partiront.
select pg_temp.retouche('public.gestion_enregistrer_lieu(uuid,uuid,text,boolean,boolean)',
  $a$      select p_boutique_id, v_id, v.id, v.stock from public.variantes v where v.boutique_id = p_boutique_id and v.stock > 0;$a$,
  $b$      select p_boutique_id, v_id, v.id, v.stock from public.variantes v where v.boutique_id = p_boutique_id and v.stock > 0;
      update public.commandes c set lieu_id = v_id
       where c.boutique_id = p_boutique_id and c.lieu_id is null and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee');$b$);


-- ---------------------------------------------------------------------
-- La vente au comptoir : dans quel lieu
-- ---------------------------------------------------------------------
create function private.lieu_du_comptoir(p_boutique_id uuid, p_choix text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_choix text := nullif(btrim(coalesce(p_choix, '')), '');
begin
  if v_choix is null or not private.lieux_actifs(p_boutique_id) then return null; end if;
  if not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id::text = v_choix) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  return v_choix::uuid;
end;
$$;
revoke execute on function private.lieu_du_comptoir(uuid, text) from public, anon, authenticated;

-- Ce que chaque lieu a de ces articles : combien il lui en manque.
create function private.lieux_du_panier(p_boutique_id uuid, p_lignes jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom, 'manquent', m.n) order by x.position, x.created_at)
    from public.lieux_stock x
    cross join lateral (
      select count(*)::integer as n
        from jsonb_array_elements(case when jsonb_typeof(p_lignes) = 'array' then p_lignes else '[]'::jsonb end) l
        left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = (l ->> 'variante_id')::uuid
       where coalesce((l ->> 'disponible')::boolean, false) and coalesce(s.quantite, 0) < (l ->> 'quantite')::integer) m
   where x.boutique_id = p_boutique_id and private.choix_lieux(p_boutique_id) is not null;
$$;
revoke execute on function private.lieux_du_panier(uuid, jsonb) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_saisie(uuid)',
  $a$    'magasins', case$a$, $b$    'lieux', (select private.lieux_du_panier(p_boutique_id, '[]')),
    'magasins', case$b$);
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid,text,jsonb,jsonb,jsonb)',
  $a$  v_client_id uuid;
begin$a$, $b$  v_client_id uuid;
  v_devis     jsonb;
begin$b$,
  $a$  return private.avec_magasins(p_boutique_id, private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements));$a$,
  $b$  v_devis := private.avec_magasins(p_boutique_id, private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements));
  return v_devis || case when private.choix_lieux(p_boutique_id) is not null
                         then jsonb_build_object('lieux', private.lieux_du_panier(p_boutique_id, v_devis -> 'lignes')) else '{}'::jsonb end;$b$);
select pg_temp.retouche('public.gestion_saisir_commande(uuid,text,text,jsonb,jsonb,jsonb,jsonb,boolean,text,bigint)',
  $a$    v_magasin := private.magasin_choisi(p_boutique_id, v_mode, v_adresse ->> 'magasin');$a$,
  $b$    v_magasin := case when v_mode = 'comptoir' then private.lieu_du_comptoir(p_boutique_id, v_adresse ->> 'lieu')
                      else private.magasin_choisi(p_boutique_id, v_mode, v_adresse ->> 'magasin') end;$b$);
