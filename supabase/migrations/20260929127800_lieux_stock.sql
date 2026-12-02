-- =====================================================================
-- SkanEcom — PLUSIEURS LIEUX DE STOCK (revue du module stock, 02/12/2026)
-- =====================================================================
--
-- Une boutique range parfois son stock en plusieurs endroits : un dépôt et
-- un magasin, deux magasins, une réserve. Jusqu'ici le stock était un seul
-- nombre par déclinaison.
--
-- Les deux, en réglage (stock.lieux), coupé par défaut :
--   · coupé : un seul lieu, rien ne change ;
--   · allumé : la boutique nomme ses lieux ; chaque pièce est dans l'un d'eux.
--
-- LE PRINCIPE. variantes.stock reste LA quantité à vendre, tous lieux
-- confondus : la vitrine, les commandes et les chiffres ne changent pas.
-- Les lieux en sont la RÉPARTITION : public.stock_lieux (une quantité par
-- lieu et par déclinaison), dont la somme égale variantes.stock.
--
-- Chaque mouvement du journal est réparti par un déclencheur, sans toucher
-- aux fonctions qui l'écrivent :
--   · une entrée ou une sortie SAISIE avec son lieu (réception, inventaire,
--     casse…) va dans ce lieu ;
--   · une VENTE sort du lieu qui sert les commandes, puis des autres dans
--     leur ordre s'il n'y suffit pas ;
--   · un RETOUR de commande (annulation, refus, retour du client) revient au
--     lieu d'où la pièce était partie ;
--   · une réception sans lieu va au lieu qui reçoit les arrivages.
-- Un TRANSFERT déplace des pièces d'un lieu à l'autre : le stock à vendre ne
-- bouge pas, le journal garde les deux lignes.

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('stock.lieux', 'booleen', null, 'false', 'commande', null, false,
     'Plusieurs lieux de stock',
     'Oui = vous rangez le stock en plusieurs endroits (dépôt, magasin, réserve) : chaque réception, inventaire ou casse se fait dans un lieu, et vous transférez des pièces de l''un à l''autre. Non = un seul stock.', 42);

alter type public.motif_mouvement_stock add value if not exists 'transfert';


-- ---------------------------------------------------------------------
-- Les lieux, et ce que chacun contient
-- ---------------------------------------------------------------------
create table public.lieux_stock (
  id                   uuid primary key default gen_random_uuid(),
  boutique_id          uuid not null references plateforme.boutiques (id) on delete cascade,
  nom                  text not null constraint lieux_stock_nom check (char_length(btrim(nom)) between 2 and 40),
  position             smallint not null default 0,
  -- Le lieu d'où partent d'abord les commandes ; celui où entrent les arrivages. Un seul de chaque.
  sert_les_commandes   boolean not null default false,
  recoit_les_arrivages boolean not null default false,
  created_at           timestamptz not null default now(),
  unique (boutique_id, id)
);
create unique index lieux_stock_nom_idx on public.lieux_stock (boutique_id, lower(btrim(nom)));
create unique index lieux_stock_commandes_idx on public.lieux_stock (boutique_id) where sert_les_commandes;
create unique index lieux_stock_arrivages_idx on public.lieux_stock (boutique_id) where recoit_les_arrivages;
comment on table public.lieux_stock is
  'Les lieux où une boutique range son stock (réglage stock.lieux) : dépôt, magasin, réserve. L''un sert d''abord les commandes, l''un reçoit les arrivages.';

create table public.stock_lieux (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  lieu_id     uuid not null,
  variante_id uuid not null,
  quantite    integer not null constraint stock_lieux_quantite check (quantite >= 0),
  primary key (boutique_id, lieu_id, variante_id),
  foreign key (boutique_id, lieu_id) references public.lieux_stock (boutique_id, id) on delete cascade,
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade
);
create index stock_lieux_variante_idx on public.stock_lieux (boutique_id, variante_id);
comment on table public.stock_lieux is
  'La répartition du stock à vendre entre les lieux : leur somme, pour une déclinaison, égale variantes.stock. Tenue par le déclencheur du journal (private.repartit_mouvement).';

-- Où chaque mouvement du journal a pris ou posé ses pièces.
create table public.stock_mouvement_lieux (
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  mouvement_id uuid not null,
  lieu_id      uuid not null,
  delta        integer not null constraint stock_mouvement_lieux_delta check (delta <> 0),
  primary key (boutique_id, mouvement_id, lieu_id),
  foreign key (boutique_id, mouvement_id) references public.stock_mouvements (boutique_id, id) on delete cascade,
  foreign key (boutique_id, lieu_id) references public.lieux_stock (boutique_id, id) on delete cascade
);
create index stock_mouvement_lieux_lieu_idx on public.stock_mouvement_lieux (boutique_id, lieu_id);

create trigger lieux_stock_boutique_immuable before update of boutique_id on public.lieux_stock
  for each row execute function private.boutique_immuable();
create trigger stock_lieux_boutique_immuable before update of boutique_id on public.stock_lieux
  for each row execute function private.boutique_immuable();
create trigger stock_mouvement_lieux_boutique_immuable before update of boutique_id on public.stock_mouvement_lieux
  for each row execute function private.boutique_immuable();
alter table public.lieux_stock enable row level security;
alter table public.stock_lieux enable row level security;
alter table public.stock_mouvement_lieux enable row level security;
create policy "lieux_stock: l'équipe lit ceux de sa boutique"
  on public.lieux_stock for select using (boutique_id in (select private.mes_boutiques()));
create policy "stock_lieux: l'équipe lit ceux de sa boutique"
  on public.stock_lieux for select using (boutique_id in (select private.mes_boutiques()));
create policy "stock_mouvement_lieux: l'équipe lit ceux de sa boutique"
  on public.stock_mouvement_lieux for select using (boutique_id in (select private.mes_boutiques()));
revoke insert, update, delete, truncate on public.lieux_stock, public.stock_lieux, public.stock_mouvement_lieux from anon, authenticated;
grant select on public.lieux_stock, public.stock_lieux, public.stock_mouvement_lieux to authenticated;


-- ---------------------------------------------------------------------
-- La répartition : chaque ligne du journal trouve son lieu
-- ---------------------------------------------------------------------
create function private.pose_dans_lieu(p_boutique_id uuid, p_mouvement_id uuid, p_lieu_id uuid, p_variante_id uuid, p_delta integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
  values (p_boutique_id, p_lieu_id, p_variante_id, greatest(p_delta, 0))
  on conflict (boutique_id, lieu_id, variante_id) do update set quantite = public.stock_lieux.quantite + p_delta;
  insert into public.stock_mouvement_lieux (boutique_id, mouvement_id, lieu_id, delta)
  values (p_boutique_id, p_mouvement_id, p_lieu_id, p_delta)
  on conflict (boutique_id, mouvement_id, lieu_id) do update set delta = public.stock_mouvement_lieux.delta + excluded.delta;
end;
$$;
revoke execute on function private.pose_dans_lieu(uuid, uuid, uuid, uuid, integer) from public, anon, authenticated;

create function private.repartit_mouvement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lieu   uuid := nullif(current_setting('skanecom.lieu', true), '')::uuid;
  v_reste  integer;
  v_prend  integer;
  l        record;
begin
  -- Sans lieux, rien à répartir (le réglage coupé, ou une boutique à un seul stock).
  if not exists (select 1 from public.lieux_stock x where x.boutique_id = new.boutique_id) then
    return new;
  end if;
  if v_lieu is not null and not exists (select 1 from public.lieux_stock x where x.boutique_id = new.boutique_id and x.id = v_lieu) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;

  if new.delta > 0 then
    if v_lieu is null and new.commande_id is not null then
      -- Le retour d'une commande : chaque pièce revient au lieu d'où elle était partie (ce que la
      -- commande y a pris, moins ce qu'elle y a déjà rendu).
      v_reste := new.delta;
      for l in
        select ml.lieu_id, (-sum(ml.delta))::integer as pris
          from public.stock_mouvements m
          join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
         where m.boutique_id = new.boutique_id and m.commande_id = new.commande_id and m.variante_id = new.variante_id and m.id <> new.id
         group by ml.lieu_id having sum(ml.delta) < 0
         order by sum(ml.delta)
      loop
        exit when v_reste <= 0;
        v_prend := least(v_reste, l.pris);
        perform private.pose_dans_lieu(new.boutique_id, new.id, l.lieu_id, new.variante_id, v_prend);
        v_reste := v_reste - v_prend;
      end loop;
      if v_reste <= 0 then
        return new;
      end if;
      -- (le reste : une commande d'avant les lieux — au lieu qui sert les commandes)
      select x.id into v_lieu from public.lieux_stock x where x.boutique_id = new.boutique_id
       order by x.sert_les_commandes desc, x.position, x.created_at limit 1;
      perform private.pose_dans_lieu(new.boutique_id, new.id, v_lieu, new.variante_id, v_reste);
      return new;
    end if;
    if v_lieu is null then
      select x.id into v_lieu from public.lieux_stock x where x.boutique_id = new.boutique_id
       order by (case when new.motif::text = 'reception' then x.recoit_les_arrivages else x.sert_les_commandes end) desc, x.position, x.created_at limit 1;
    end if;
    perform private.pose_dans_lieu(new.boutique_id, new.id, v_lieu, new.variante_id, new.delta);
    return new;
  end if;

  -- Une sortie.
  v_reste := -new.delta;
  if v_lieu is not null then
    select coalesce((select s.quantite from public.stock_lieux s
                      where s.boutique_id = new.boutique_id and s.lieu_id = v_lieu and s.variante_id = new.variante_id), 0) into v_prend;
    if v_prend < v_reste then
      raise exception 'Ce lieu % de cet article : impossible d''en retirer %',
        case v_prend when 0 then 'n''a aucune pièce' when 1 then 'n''a qu''une pièce' else 'n''a que ' || v_prend || ' pièces' end, v_reste
        using errcode = 'check_violation', hint = 'stock';
    end if;
    perform private.pose_dans_lieu(new.boutique_id, new.id, v_lieu, new.variante_id, -v_reste);
    return new;
  end if;
  -- Sans lieu dit (une vente) : le lieu qui sert les commandes d'abord, puis les autres dans leur ordre.
  for l in
    select x.id, coalesce(s.quantite, 0) as quantite
      from public.lieux_stock x
      left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = new.variante_id
     where x.boutique_id = new.boutique_id
     order by x.sert_les_commandes desc, x.position, x.created_at
  loop
    exit when v_reste <= 0;
    v_prend := least(v_reste, l.quantite);
    if v_prend > 0 then
      perform private.pose_dans_lieu(new.boutique_id, new.id, l.id, new.variante_id, -v_prend);
      v_reste := v_reste - v_prend;
    end if;
  end loop;
  -- (un reste voudrait dire que la répartition avait perdu des pièces : la vente n'est jamais bloquée pour cela)
  return new;
end;
$$;
revoke execute on function private.repartit_mouvement() from public, anon, authenticated;

create trigger stock_mouvements_repartit
  after insert on public.stock_mouvements
  for each row execute function private.repartit_mouvement();


-- ---------------------------------------------------------------------
-- Les gestes : nommer ses lieux, transférer, saisir dans un lieu
-- ---------------------------------------------------------------------
-- Les lieux et ce qu'ils contiennent. Sans lieu encore : { actif: false, lieux: [] }.
create function public.gestion_lieux(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'actif', coalesce((private.reglage(p_boutique_id, 'stock.lieux') #>> '{}')::boolean, false),
    'lieux', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'nom', x.nom, 'sert_les_commandes', x.sert_les_commandes, 'recoit_les_arrivages', x.recoit_les_arrivages,
               'pieces', (select coalesce(sum(s.quantite), 0)::int from public.stock_lieux s where s.boutique_id = x.boutique_id and s.lieu_id = x.id),
               'references', (select count(*)::int from public.stock_lieux s where s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.quantite > 0))
             order by x.position, x.created_at)
        from public.lieux_stock x where x.boutique_id = p_boutique_id), '[]'::jsonb));
end;
$$;

-- Créer un lieu (p_lieu_id nul) ou le modifier. Le premier lieu reçoit tout le stock présent.
create function public.gestion_enregistrer_lieu(
  p_boutique_id uuid, p_lieu_id uuid, p_nom text,
  p_sert_les_commandes boolean default null, p_recoit_les_arrivages boolean default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_nom     text := btrim(coalesce(p_nom, ''));
  v_id      uuid;
  v_premier boolean;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if char_length(v_nom) < 2 or char_length(v_nom) > 40 then
    raise exception 'Le nom d''un lieu fait de 2 à 40 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and lower(btrim(x.nom)) = lower(v_nom) and x.id is distinct from p_lieu_id) then
    raise exception 'Un lieu porte déjà ce nom' using errcode = 'unique_violation', hint = 'nom';
  end if;
  -- (verrou : deux créations en même temps ne font pas deux « premiers lieux »)
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for update;
  v_premier := not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id);

  if p_lieu_id is null then
    if (select count(*) from public.lieux_stock x where x.boutique_id = p_boutique_id) >= 12 then
      raise exception 'Douze lieux au plus' using errcode = 'check_violation', hint = 'nombre';
    end if;
    insert into public.lieux_stock (boutique_id, nom, position, sert_les_commandes, recoit_les_arrivages)
    values (p_boutique_id, v_nom,
            (select coalesce(max(x.position), -1) + 1 from public.lieux_stock x where x.boutique_id = p_boutique_id),
            v_premier, v_premier)
    returning id into v_id;
    if v_premier then
      -- Tout ce que la boutique a déjà est dans ce premier lieu.
      insert into public.stock_lieux (boutique_id, lieu_id, variante_id, quantite)
      select p_boutique_id, v_id, v.id, v.stock from public.variantes v where v.boutique_id = p_boutique_id and v.stock > 0;
    end if;
  else
    update public.lieux_stock x set nom = v_nom where x.boutique_id = p_boutique_id and x.id = p_lieu_id returning x.id into v_id;
    if v_id is null then
      raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
    end if;
  end if;

  -- Un seul lieu sert les commandes, un seul reçoit les arrivages : le dire d'un lieu le retire aux autres.
  if coalesce(p_sert_les_commandes, false) then
    update public.lieux_stock x set sert_les_commandes = false where x.boutique_id = p_boutique_id and x.id <> v_id and x.sert_les_commandes;
    update public.lieux_stock x set sert_les_commandes = true where x.boutique_id = p_boutique_id and x.id = v_id;
  end if;
  if coalesce(p_recoit_les_arrivages, false) then
    update public.lieux_stock x set recoit_les_arrivages = false where x.boutique_id = p_boutique_id and x.id <> v_id and x.recoit_les_arrivages;
    update public.lieux_stock x set recoit_les_arrivages = true where x.boutique_id = p_boutique_id and x.id = v_id;
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, case when p_lieu_id is null then 'lieu.creer' else 'lieu.modifier' end, v_nom, null, null);
  return v_id;
end;
$$;

-- Retirer un lieu vide (jamais le dernier, ni celui qui sert les commandes ou reçoit les arrivages).
create function public.gestion_retirer_lieu(p_boutique_id uuid, p_lieu_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_l public.lieux_stock;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_l from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id for update;
  if not found then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  if exists (select 1 from public.stock_lieux s where s.boutique_id = p_boutique_id and s.lieu_id = p_lieu_id and s.quantite > 0) then
    raise exception 'Ce lieu contient encore des pièces : transférez-les d''abord' using errcode = 'check_violation', hint = 'plein';
  end if;
  if v_l.sert_les_commandes or v_l.recoit_les_arrivages then
    raise exception 'Ce lieu sert les commandes ou reçoit les arrivages : confiez d''abord ce rôle à un autre lieu' using errcode = 'check_violation', hint = 'role_lieu';
  end if;
  delete from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'lieu.retirer', v_l.nom, null, null);
end;
$$;

-- Un transfert : des pièces passent d'un lieu à l'autre ; le stock à vendre ne bouge pas.
create function public.gestion_transferer_stock(
  p_boutique_id uuid, p_variante_id uuid, p_de uuid, p_vers uuid, p_quantite integer, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_stock integer;
  v_la    integer;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_de    text;
  v_vers  text;
  v_id    uuid;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if p_de is null or p_vers is null or p_de = p_vers then
    raise exception 'Choisissez deux lieux différents' using errcode = 'check_violation', hint = 'lieu';
  end if;
  if p_quantite is null or p_quantite <= 0 or p_quantite > 100000 then
    raise exception 'Quantité invalide' using errcode = 'check_violation', hint = 'quantite';
  end if;
  if length(coalesce(v_note, '')) > 300 then
    raise exception 'Commentaire trop long' using errcode = 'check_violation', hint = 'commentaire';
  end if;
  select x.nom into v_de from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_de;
  select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_vers;
  if v_de is null or v_vers is null then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  select v.stock into v_stock from public.variantes v where v.boutique_id = p_boutique_id and v.id = p_variante_id for update;
  if not found then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  select coalesce((select s.quantite from public.stock_lieux s
                    where s.boutique_id = p_boutique_id and s.lieu_id = p_de and s.variante_id = p_variante_id), 0) into v_la;
  if v_la < p_quantite then
    raise exception '« % » % à vendre de cet article', v_de,
      case v_la when 0 then 'n''a aucune pièce' when 1 then 'n''a qu''une pièce' else 'n''a que ' || v_la || ' pièces' end
      using errcode = 'check_violation', hint = 'stock';
  end if;

  -- Deux lignes au journal, chacune dans son lieu ; le stock à vendre reste le même.
  perform set_config('skanecom.lieu', p_de::text, true);
  insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire, auteur_id)
  values (p_boutique_id, p_variante_id, -p_quantite, v_stock, 'transfert', 'Vers ' || v_vers || coalesce(' : ' || v_note, ''), private.auteur())
  returning id into v_id;
  perform set_config('skanecom.lieu', p_vers::text, true);
  insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commentaire, auteur_id)
  values (p_boutique_id, p_variante_id, p_quantite, v_stock, 'transfert', 'Depuis ' || v_de || coalesce(' : ' || v_note, ''), private.auteur());
  perform set_config('skanecom.lieu', '', true);
  return jsonb_build_object('de', v_de, 'vers', v_vers, 'quantite', p_quantite,
    'reste', v_la - p_quantite,
    'la_bas', (select s.quantite from public.stock_lieux s where s.boutique_id = p_boutique_id and s.lieu_id = p_vers and s.variante_id = p_variante_id));
end;
$$;

-- Un transfert en série : le réassort du magasin depuis le dépôt, en un envoi. Tout passe, ou rien ;
-- un refus nomme l'article qui manque.
create function public.gestion_transferer_lot(p_boutique_id uuid, p_de uuid, p_vers uuid, p_lignes jsonb, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l        record;
  v_q      integer;
  v_la     integer;
  v_n      integer := 0;
  v_pieces integer := 0;
  v_de     text;
  v_vers   text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if p_de is null or p_vers is null or p_de = p_vers then
    raise exception 'Choisissez deux lieux différents' using errcode = 'check_violation', hint = 'lieu';
  end if;
  select x.nom into v_de from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_de;
  select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_vers;
  if v_de is null or v_vers is null then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) > 500 then
    raise exception 'Liste de pièces illisible' using errcode = 'check_violation', hint = 'quantite';
  end if;
  for l in
    select x ->> 'variante_id' as variante_id, btrim(coalesce(x ->> 'quantite', '')) as quantite
      from jsonb_array_elements(p_lignes) x order by 1
  loop
    if l.variante_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or l.quantite !~ '^[0-9]{1,6}$' then
      raise exception 'Quantité illisible' using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_q := l.quantite::integer;
    continue when v_q = 0;
    select coalesce((select s.quantite from public.stock_lieux s
                      where s.boutique_id = p_boutique_id and s.lieu_id = p_de and s.variante_id = l.variante_id::uuid), 0) into v_la;
    if v_la < v_q then
      raise exception '« % » % à vendre de « % » : impossible d''en transférer %', v_de,
        case v_la when 0 then 'n''a aucune pièce' when 1 then 'n''a qu''une pièce' else 'n''a que ' || v_la || ' pièces' end,
        coalesce((select concat_ws(' · ', coalesce(p.nom_fr, p.nom_ar), private.libelle_variante(v.boutique_id, v.produit_id, v.options))
                    from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
                   where v.boutique_id = p_boutique_id and v.id = l.variante_id::uuid), 'cet article'), v_q
        using errcode = 'check_violation', hint = 'stock';
    end if;
    perform public.gestion_transferer_stock(p_boutique_id, l.variante_id::uuid, p_de, p_vers, v_q, p_note);
    v_n := v_n + 1;
    v_pieces := v_pieces + v_q;
  end loop;
  if v_n = 0 then
    raise exception 'Aucune pièce à transférer : tapez au moins une quantité' using errcode = 'check_violation', hint = 'quantite';
  end if;
  return jsonb_build_object('declinaisons', v_n, 'pieces', v_pieces, 'de', v_de, 'vers', v_vers);
end;
$$;

-- Un mouvement saisi dans un lieu (réception, casse, perte… ; l'inventaire y compte ce lieu).
create function public.gestion_mouvement_stock_lieu(
  p_boutique_id uuid, p_variante_id uuid, p_lieu_id uuid, p_mode text, p_quantite integer, p_commentaire text default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_stock   integer;
  v_la      integer;
  v_reserve integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  if p_lieu_id is null or not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  if p_mode = 'inventaire' then
    -- On compte CE lieu : ce qui y est à vendre, plus les pièces promises qui en sont sorties sans être parties.
    if p_quantite is null or p_quantite < 0 or p_quantite > 100000 then
      raise exception 'Quantité invalide' using errcode = 'check_violation', hint = 'quantite';
    end if;
    select v.stock into v_stock from public.variantes v where v.boutique_id = p_boutique_id and v.id = p_variante_id for update;
    if not found then
      raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
    end if;
    select coalesce((select s.quantite from public.stock_lieux s
                      where s.boutique_id = p_boutique_id and s.lieu_id = p_lieu_id and s.variante_id = p_variante_id), 0) into v_la;
    select coalesce((select r.reserve from private.stock_reserve_lieux(p_boutique_id) r
                      where r.variante_id = p_variante_id and r.lieu_id = p_lieu_id), 0) into v_reserve;
    if greatest(p_quantite - v_reserve, 0) = v_la then
      return v_stock;
    end if;
    perform set_config('skanecom.lieu', p_lieu_id::text, true);
    v_stock := public.mouvement_stock(p_boutique_id, p_variante_id, greatest(p_quantite - v_reserve, 0) - v_la, 'correction',
      coalesce(nullif(btrim(coalesce(p_commentaire, '')), ''), 'Inventaire'));
    perform set_config('skanecom.lieu', '', true);
    return v_stock;
  end if;
  perform set_config('skanecom.lieu', p_lieu_id::text, true);
  v_stock := public.gestion_mouvement_stock(p_boutique_id, p_variante_id, p_mode, p_quantite, p_commentaire);
  perform set_config('skanecom.lieu', '', true);
  return v_stock;
end;
$$;

-- Les pièces promises, par lieu : sorties d'un lieu pour une commande pas encore partie.
create function private.stock_reserve_lieux(p_boutique_id uuid)
returns table (variante_id uuid, lieu_id uuid, reserve integer)
language sql
stable
security definer
set search_path = ''
as $$
  select m.variante_id, ml.lieu_id, (-sum(ml.delta))::integer
    from public.stock_mouvements m
    join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
    join public.commandes c on c.boutique_id = m.boutique_id and c.id = m.commande_id
   where m.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue', 'confirmee')
     and m.motif in ('vente', 'annulation')
   group by m.variante_id, ml.lieu_id
  having sum(ml.delta) < 0
$$;
revoke execute on function private.stock_reserve_lieux(uuid) from public, anon, authenticated;

-- La répartition d'un article : ce que chaque lieu contient de chacune de ses déclinaisons.
create function public.gestion_stock_lieux_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_object_agg(v.id, coalesce((
             select jsonb_object_agg(s.lieu_id, s.quantite) from public.stock_lieux s
              where s.boutique_id = v.boutique_id and s.variante_id = v.id and s.quantite > 0), '{}'::jsonb))
      from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id), '{}'::jsonb);
end;
$$;

revoke execute on function public.gestion_lieux(uuid) from public, anon;
revoke execute on function public.gestion_enregistrer_lieu(uuid, uuid, text, boolean, boolean) from public, anon;
revoke execute on function public.gestion_retirer_lieu(uuid, uuid) from public, anon;
revoke execute on function public.gestion_transferer_stock(uuid, uuid, uuid, uuid, integer, text) from public, anon;
revoke execute on function public.gestion_transferer_lot(uuid, uuid, uuid, jsonb, text) from public, anon;
revoke execute on function public.gestion_mouvement_stock_lieu(uuid, uuid, uuid, text, integer, text) from public, anon;
revoke execute on function public.gestion_stock_lieux_produit(uuid, uuid) from public, anon;
grant  execute on function public.gestion_lieux(uuid) to authenticated, service_role;
grant  execute on function public.gestion_enregistrer_lieu(uuid, uuid, text, boolean, boolean) to authenticated, service_role;
grant  execute on function public.gestion_retirer_lieu(uuid, uuid) to authenticated, service_role;
grant  execute on function public.gestion_transferer_stock(uuid, uuid, uuid, uuid, integer, text) to authenticated, service_role;
grant  execute on function public.gestion_transferer_lot(uuid, uuid, uuid, jsonb, text) to authenticated, service_role;
grant  execute on function public.gestion_mouvement_stock_lieu(uuid, uuid, uuid, text, integer, text) to authenticated, service_role;
grant  execute on function public.gestion_stock_lieux_produit(uuid, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- La réception et l'inventaire, dans un lieu
-- ---------------------------------------------------------------------
create function private.exige_lieu(p_boutique_id uuid, p_lieu_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_lieu_id is null or not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
end;
$$;
revoke execute on function private.exige_lieu(uuid, uuid) from public, anon, authenticated;

create function public.gestion_reception_lieu(p_boutique_id uuid, p_lieu_id uuid, p_lignes jsonb, p_commentaire text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  perform private.exige_lieu(p_boutique_id, p_lieu_id);
  perform set_config('skanecom.lieu', p_lieu_id::text, true);
  v_r := to_jsonb(public.gestion_reception(p_boutique_id, p_lignes, p_commentaire));
  perform set_config('skanecom.lieu', '', true);
  return v_r;
end;
$$;

create function public.gestion_recevoir_arrivage_lieu(p_boutique_id uuid, p_lieu_id uuid, p_arrivage_id uuid, p_lignes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  perform private.exige_lieu(p_boutique_id, p_lieu_id);
  perform set_config('skanecom.lieu', p_lieu_id::text, true);
  v_r := to_jsonb(public.gestion_recevoir_arrivage(p_boutique_id, p_arrivage_id, p_lignes));
  perform set_config('skanecom.lieu', '', true);
  return v_r;
end;
$$;

-- Ce qu'on compte dans un lieu : ce qui y est à vendre, plus ce qui y est promis.
create function public.gestion_inventaire_liste_lieu(p_boutique_id uuid, p_lieu_id uuid, p_rayon uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_lieu(p_boutique_id, p_lieu_id);
  return coalesce((
    with recursive r as (
      select c.id from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon
      union
      select c.id from public.categories c join r on c.parent_id = r.id where c.boutique_id = p_boutique_id
    ),
    res as (select * from private.stock_reserve_lieux(p_boutique_id) x where x.lieu_id = p_lieu_id)
    select jsonb_agg(jsonb_build_object(
             'variante_id', v.id, 'produit_id', p.id, 'nom', coalesce(p.nom_fr, p.nom_ar),
             'libelle', private.libelle_variante(v.boutique_id, v.produit_id, v.options), 'sku', v.sku,
             'stock', coalesce(s.quantite, 0), 'reserve', coalesce(res.reserve, 0), 'hors_vente', not v.actif,
             'rayon', (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = p.boutique_id and c.id = p.categorie_id),
             'photo', coalesce(v.image_chemin, (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)))
           order by coalesce(p.nom_fr, p.nom_ar), v.position, v.sku)
      from public.variantes v
      join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
      left join public.stock_lieux s on s.boutique_id = v.boutique_id and s.lieu_id = p_lieu_id and s.variante_id = v.id
      left join res on res.variante_id = v.id
     where v.boutique_id = p_boutique_id and (v.actif or coalesce(s.quantite, 0) > 0 or coalesce(res.reserve, 0) > 0)
       and (p_rayon is null or p.categorie_id in (select id from r))
  ), '[]'::jsonb);
end;
$$;

create function public.gestion_inventaire_lieu(p_boutique_id uuid, p_lieu_id uuid, p_comptes jsonb, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e record;
  v_la        integer;
  v_reserve   integer;
  v_compte    integer;
  v_ecarts    integer := 0;
  v_confirmes integer := 0;
  v_pieces    integer := 0;
  v_note text := coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Inventaire');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur}');
  perform private.exige_lieu(p_boutique_id, p_lieu_id);
  if p_comptes is null or jsonb_typeof(p_comptes) <> 'object' then
    raise exception 'Comptage illisible' using errcode = 'invalid_parameter_value';
  end if;
  for e in select * from jsonb_each_text(p_comptes) where btrim(coalesce(value, '')) <> '' loop
    if e.value !~ '^\s*[0-9]{1,6}\s*$' then
      raise exception 'Quantité invalide : %', e.value using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_compte := btrim(e.value)::integer;
    select coalesce((select s.quantite from public.stock_lieux s
                      where s.boutique_id = p_boutique_id and s.lieu_id = p_lieu_id and s.variante_id = e.key::uuid), 0) into v_la;
    select coalesce((select x.reserve from private.stock_reserve_lieux(p_boutique_id) x
                      where x.variante_id = e.key::uuid and x.lieu_id = p_lieu_id), 0) into v_reserve;
    if greatest(v_compte - v_reserve, 0) = v_la then
      v_confirmes := v_confirmes + 1;
    else
      perform public.gestion_mouvement_stock_lieu(p_boutique_id, e.key::uuid, p_lieu_id, 'inventaire', v_compte, v_note);
      v_ecarts := v_ecarts + 1;
      v_pieces := v_pieces + (greatest(v_compte - v_reserve, 0) - v_la);
    end if;
  end loop;
  return jsonb_build_object('ecarts', v_ecarts, 'confirmes', v_confirmes, 'pieces', v_pieces, 'manquent', '[]'::jsonb);
end;
$$;

revoke execute on function public.gestion_reception_lieu(uuid, uuid, jsonb, text) from public, anon;
revoke execute on function public.gestion_recevoir_arrivage_lieu(uuid, uuid, uuid, jsonb) from public, anon;
revoke execute on function public.gestion_inventaire_liste_lieu(uuid, uuid, uuid) from public, anon;
revoke execute on function public.gestion_inventaire_lieu(uuid, uuid, jsonb, text) from public, anon;
grant  execute on function public.gestion_reception_lieu(uuid, uuid, jsonb, text) to authenticated, service_role;
grant  execute on function public.gestion_recevoir_arrivage_lieu(uuid, uuid, uuid, jsonb) to authenticated, service_role;
grant  execute on function public.gestion_inventaire_liste_lieu(uuid, uuid, uuid) to authenticated, service_role;
grant  execute on function public.gestion_inventaire_lieu(uuid, uuid, jsonb, text) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Le journal nomme le lieu ; « Tout le stock » montre la répartition
-- ---------------------------------------------------------------------
create or replace function public.gestion_journal_stock(p_boutique_id uuid, p_motif text default null, p_jours integer default 30,
                                             p_recherche text default null, p_decalage integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    with m as (
      select m.id, m.delta, m.stock_apres, m.motif::text as motif, m.commentaire, m.created_at,
             c.numero as commande, v.sku, coalesce(p.nom_fr, p.nom_ar) as nom, p.id as produit_id,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             (select u.email from auth.users u where u.id = m.auteur_id) as auteur,
             -- Le ou les lieux où la ligne a pris ou posé ses pièces (réglage stock.lieux).
             (select string_agg(x.nom, ', ' order by x.position, x.created_at)
                from public.stock_mouvement_lieux ml join public.lieux_stock x on x.boutique_id = ml.boutique_id and x.id = ml.lieu_id
               where ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id) as lieu
        from public.stock_mouvements m
        join public.variantes v on v.boutique_id = m.boutique_id and v.id = m.variante_id
        join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.commandes c on c.boutique_id = m.boutique_id and c.id = m.commande_id
       where m.boutique_id = p_boutique_id
         and (p_motif is null or m.motif::text = p_motif)
         and m.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_jours, 30), 3650)))
         and (v_q is null or coalesce(p.nom_fr, p.nom_ar) ilike '%' || v_q || '%' or v.sku ilike '%' || v_q || '%' or c.numero ilike '%' || v_q || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from m)::int,
      'entrees', (select coalesce(sum(delta) filter (where delta > 0 and motif <> 'transfert'), 0) from m)::int,
      'sorties', (select coalesce(-sum(delta) filter (where delta < 0 and motif <> 'transfert'), 0) from m)::int,
      'lignes', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc)
                            from (select * from m order by created_at desc limit 100 offset greatest(0, coalesce(p_decalage, 0))) q), '[]'::jsonb))
  );
end;
$$;

create or replace function public.gestion_etat_stock(
  p_boutique_id uuid,
  p_recherche   text default null,
  p_rayon       uuid default null,
  p_filtre      text default 'tout',
  p_limite      integer default 40,
  p_decalage    integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_recherche, '')), '');
begin
  perform private.catalogue_exige(p_boutique_id);
  if coalesce(p_filtre, 'tout') not in ('tout', 'rupture', 'bas', 'promis', 'hors_vente') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;
  return (
    with recursive r as (
      select c.id from public.categories c where c.boutique_id = p_boutique_id and c.id = p_rayon
      union
      select c.id from public.categories c join r on c.parent_id = r.id where c.boutique_id = p_boutique_id
    ),
    res as (select * from private.stock_reserve(p_boutique_id)),
    attendu as (
      select al.variante_id, sum(al.quantite)::int as n
        from public.arrivage_lignes al
        join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id
       where al.boutique_id = p_boutique_id and a.statut = 'attendu'
       group by al.variante_id
    ),
    v as (
      select v.id, v.produit_id, v.sku, v.code_barres, v.stock, v.seuil_alerte_stock as seuil, v.prix_millimes, v.actif, v.position,
             private.libelle_variante(v.boutique_id, v.produit_id, v.options) as libelle,
             coalesce(res.reserve, 0) as reserve, coalesce(attendu.n, 0) as attendu
        from public.variantes v
        left join res on res.variante_id = v.id
        left join attendu on attendu.variante_id = v.id
       where v.boutique_id = p_boutique_id
    ),
    p as (
      select pr.id, coalesce(pr.nom_fr, pr.nom_ar) as nom, pr.marque, pr.publie, pr.categorie_id,
             (select coalesce(c.nom_fr, c.nom_ar) from public.categories c where c.boutique_id = pr.boutique_id and c.id = pr.categorie_id) as rayon,
             (select i.chemin from public.produit_images i where i.boutique_id = pr.boutique_id and i.produit_id = pr.id order by i.position limit 1) as photo
        from public.produits pr
       where pr.boutique_id = p_boutique_id
         and (p_rayon is null or pr.categorie_id in (select id from r))
         and (v_q is null
              or public.sans_accents(coalesce(pr.nom_fr, '') || ' ' || coalesce(pr.nom_ar, '') || ' ' || coalesce(pr.marque, '')) ilike '%' || public.sans_accents(v_q) || '%'
              or exists (select 1 from public.variantes x where x.boutique_id = pr.boutique_id and x.produit_id = pr.id
                          and (x.sku ilike '%' || v_q || '%' or x.code_barres = v_q)))
    ),
    -- Un produit passe le filtre si l'une de ses déclinaisons le passe.
    retenus as (
      select p.*,
             (select coalesce(sum(v.stock), 0) from v where v.produit_id = p.id)::int   as stock,
             (select coalesce(sum(v.reserve), 0) from v where v.produit_id = p.id)::int as reserve,
             (select coalesce(sum(v.attendu), 0) from v where v.produit_id = p.id)::int as attendu,
             (select coalesce(sum(v.stock::bigint * v.prix_millimes), 0) from v where v.produit_id = p.id)::bigint as valeur
        from p
       where exists (select 1 from v where v.produit_id = p.id)
         and case coalesce(p_filtre, 'tout')
               when 'rupture'    then exists (select 1 from v where v.produit_id = p.id and v.actif and v.stock = 0)
               when 'bas'        then exists (select 1 from v where v.produit_id = p.id and v.actif and v.stock > 0 and v.stock <= v.seuil)
               when 'promis'     then exists (select 1 from v where v.produit_id = p.id and v.reserve > 0)
               when 'hors_vente' then exists (select 1 from v where v.produit_id = p.id and v.stock > 0 and not (v.actif and p.publie))
               else true end
    )
    select jsonb_build_object(
      'total',   (select count(*) from retenus)::int,
      'pieces',  (select coalesce(sum(stock), 0) from retenus)::int,
      'reserve', (select coalesce(sum(reserve), 0) from retenus)::int,
      'attendu', (select coalesce(sum(attendu), 0) from retenus)::int,
      'valeur_millimes', (select coalesce(sum(valeur), 0) from retenus)::bigint,
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'produit_id', f.id, 'nom', f.nom, 'marque', f.marque, 'rayon', f.rayon, 'photo', f.photo, 'publie', f.publie,
                 'stock', f.stock, 'reserve', f.reserve, 'attendu', f.attendu, 'valeur_millimes', f.valeur,
                 'variantes', (select jsonb_agg(jsonb_build_object(
                                 'variante_id', v.id, 'libelle', v.libelle, 'sku', v.sku, 'code_barres', v.code_barres,
                                 'stock', v.stock, 'reserve', v.reserve, 'attendu', v.attendu, 'seuil', v.seuil, 'actif', v.actif,
                                 -- { lieu: quantité } quand la boutique range son stock en plusieurs lieux.
                                 'lieux', coalesce((select jsonb_object_agg(s.lieu_id, s.quantite) from public.stock_lieux s
                                                     where s.boutique_id = p_boutique_id and s.variante_id = v.id and s.quantite > 0), '{}'::jsonb))
                               order by v.position, v.sku)
                                 from v where v.produit_id = f.id))
               order by f.nom, f.id)
          from (select * from retenus order by nom, id
                 limit greatest(1, least(coalesce(p_limite, 40), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
    )
  );
end;
$$;
