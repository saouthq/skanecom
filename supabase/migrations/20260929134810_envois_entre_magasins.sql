-- =====================================================================
-- SkanEcom — ENVOYER À L'AUTRE MAGASIN (alpha, Mourad, N051)
-- =====================================================================
--
-- « Une commande se retire à Gabès, ses gants sont à Sfax. Bilel, à Sfax, n'a rien
-- dans sa liste ; il ne peut pas les transférer, parce qu'ils sont promis ; et Tarek,
-- à Gabès, peut dire "Prête" sans les avoir. Le client a lu "prête sous 2 jours". »
--
-- LES PIÈCES D'UNE COMMANDE VOYAGENT AVEC ELLE. Une commande confirmée, dont des pièces
-- sont prises dans un autre lieu que le sien, donne :
--   · à ce lieu, une ligne « à envoyer » ; « Envoyé » la met en route ;
--   · au lieu de la commande, une ligne « à recevoir » ; « Reçu » l'y pose.
-- Reçue sans avoir été notée envoyée (Bilel a oublié) : « Tout est arrivé » suffit.
--
-- AUCUN MOUVEMENT DE STOCK. La pièce promise a déjà quitté le stock à vendre, le jour de
-- la commande. L'envoi ne change que l'endroit où elle se trouve : private.prises_de_commande
-- le lit par-dessus le journal, et tout le reste en découle : l'inventaire d'un lieu n'attend
-- plus une pièce partie, la pièce d'une commande annulée ou refusée se remet en vente là où
-- elle est (en route : au magasin où elle va, on l'y rangera).
--
-- « PRÊTE » ATTEND LES PIÈCES. Un retrait n'est pas prêt tant qu'il en manque une, et le
-- refus dit laquelle et où elle est. Une livraison non plus, sauf à le demander : deux
-- magasins peuvent faire deux colis (p_sans_attendre).
--
-- Une boutique à un seul stock, ou une commande dont tout est sur place : rien ne change.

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
-- L'envoi
-- ---------------------------------------------------------------------
create table public.commande_envois (
  id            uuid primary key default gen_random_uuid(),
  boutique_id   uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id   uuid not null,
  variante_id   uuid not null,
  de_lieu_id    uuid not null,
  vers_lieu_id  uuid not null,
  quantite      integer not null,
  envoye_le     timestamptz not null default now(),
  envoye_par    uuid references auth.users (id) on delete set null,
  recu_le       timestamptz,
  recu_par      uuid references auth.users (id) on delete set null,
  constraint commande_envois_quantite check (quantite between 1 and 100000),
  constraint commande_envois_deux_lieux check (de_lieu_id <> vers_lieu_id),
  constraint commande_envois_dans_lordre check (recu_le is null or recu_le >= envoye_le),
  unique (boutique_id, id),
  foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete cascade,
  foreign key (boutique_id, de_lieu_id) references public.lieux_stock (boutique_id, id) on delete cascade,
  foreign key (boutique_id, vers_lieu_id) references public.lieux_stock (boutique_id, id) on delete cascade
);
comment on table public.commande_envois is
  'Les pièces d''une commande envoyées d''un lieu à celui de la commande : en route tant que recu_le est vide. Aucun mouvement de stock : private.prises_de_commande en tient compte.';
create index commande_envois_commande_idx on public.commande_envois (boutique_id, commande_id);
create index commande_envois_variante_idx on public.commande_envois (boutique_id, variante_id);
create index commande_envois_de_idx on public.commande_envois (boutique_id, de_lieu_id);
create index commande_envois_vers_idx on public.commande_envois (boutique_id, vers_lieu_id);
create index commande_envois_en_route_idx on public.commande_envois (boutique_id) where recu_le is null;
create index commande_envois_envoye_par_idx on public.commande_envois (envoye_par) where envoye_par is not null;
create index commande_envois_recu_par_idx on public.commande_envois (recu_par) where recu_par is not null;
create trigger commande_envois_boutique_immuable before update of boutique_id on public.commande_envois
  for each row execute function private.boutique_immuable();
alter table public.commande_envois enable row level security;
create policy "commande_envois: l'équipe lit ceux de sa boutique" on public.commande_envois
  for select to authenticated
  using (boutique_id in (select private.mes_boutiques('{proprietaire,admin,confirmateur,preparateur,lecture,vendeur}'::text[])));
-- (comme les autres tables : on lit ce que la politique laisse voir, on n'écrit que par les fonctions)
revoke insert, update, delete, truncate on public.commande_envois from anon, authenticated;


-- ---------------------------------------------------------------------
-- Où sont les pièces d'une commande : le journal, puis les envois
-- ---------------------------------------------------------------------
create or replace function private.prises_de_commande(p_boutique_id uuid, p_commande_id uuid)
returns table (variante_id uuid, lieu_id uuid, quantite integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.variante_id, x.lieu_id, (-sum(x.delta))::integer
    from (select m.variante_id, ml.lieu_id, ml.delta
            from public.stock_mouvements m
            join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
           where m.boutique_id = p_boutique_id and m.commande_id = p_commande_id
          union all
          -- Partie d'ici…
          select e.variante_id, e.de_lieu_id, e.quantite from public.commande_envois e
           where e.boutique_id = p_boutique_id and e.commande_id = p_commande_id
          union all
          -- … posée là. En route, elle n'est nulle part.
          select e.variante_id, e.vers_lieu_id, -e.quantite from public.commande_envois e
           where e.boutique_id = p_boutique_id and e.commande_id = p_commande_id and e.recu_le is not null) x
   group by x.variante_id, x.lieu_id
  having sum(x.delta) < 0;
$$;

-- Les pièces promises, par lieu : ce que l'inventaire de ce lieu trouve encore sur l'étagère.
create or replace function private.stock_reserve_lieux(p_boutique_id uuid)
returns table (variante_id uuid, lieu_id uuid, reserve integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.variante_id, x.lieu_id, (-sum(x.delta))::integer
    from (select m.variante_id, ml.lieu_id, ml.delta
            from public.stock_mouvements m
            join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
            join public.commandes c on c.boutique_id = m.boutique_id and c.id = m.commande_id
           where m.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue', 'confirmee')
             and m.motif::text in ('vente', 'annulation', 'transfert')
          union all
          select e.variante_id, y.lieu_id, y.delta
            from public.commande_envois e
            join public.commandes c on c.boutique_id = e.boutique_id and c.id = e.commande_id
            cross join lateral (values (e.de_lieu_id, e.quantite), (case when e.recu_le is not null then e.vers_lieu_id end, -e.quantite)) as y(lieu_id, delta)
           where e.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue', 'confirmee') and y.lieu_id is not null) x
   group by x.variante_id, x.lieu_id
  having sum(x.delta) < 0
$$;

-- Une pièce qui revient à la vente (annulation, refus, retour) revient là où elle est ; encore en route, là où elle va.
select pg_temp.retouche('private.repartit_mouvement()',
  $a$      -- Le retour d'une commande : chaque pièce revient au lieu d'où elle était partie (ce que la
      -- commande y a pris, moins ce qu'elle y a déjà rendu).$a$,
  $b$      -- Le retour d'une commande : chaque pièce revient au lieu où la commande la tient (d'où elle est
      -- partie, ou bien le magasin où un envoi l'a posée), moins ce qu'elle y a déjà rendu.$b$,
  $a$        select ml.lieu_id, (-sum(ml.delta))::integer as pris
          from public.stock_mouvements m
          join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
         where m.boutique_id = new.boutique_id and m.commande_id = new.commande_id and m.variante_id = new.variante_id and m.id <> new.id
         group by ml.lieu_id having sum(ml.delta) < 0
         order by sum(ml.delta)
      loop$a$,
  $b$        (select 0 as rang, q.lieu_id, q.quantite as pris
           from private.prises_de_commande(new.boutique_id, new.commande_id) q where q.variante_id = new.variante_id
         union all
         select 1, e.vers_lieu_id, sum(e.quantite)::integer
           from public.commande_envois e
          where e.boutique_id = new.boutique_id and e.commande_id = new.commande_id and e.variante_id = new.variante_id and e.recu_le is null
          group by e.vers_lieu_id)
         order by rang, pris desc, lieu_id
      loop$b$);


-- ---------------------------------------------------------------------
-- Ce qu'une commande attend d'un autre lieu
-- ---------------------------------------------------------------------
-- Une ligne par article et par lieu : à envoyer (envoi_id vide), ou en route. Vide quand tout est sur place.
create function private.pieces_attendues(p_c public.commandes)
returns table (variante_id uuid, de_lieu_id uuid, quantite integer, envoi_id uuid, envoye_le timestamptz, envoye_par uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select q.variante_id, q.lieu_id, q.quantite, null::uuid, null::timestamptz, null::uuid
    from private.prises_de_commande(p_c.boutique_id, p_c.id) q
   where p_c.lieu_id is not null and q.lieu_id <> p_c.lieu_id and private.choix_lieux(p_c.boutique_id) is not null
  union all
  select e.variante_id, e.de_lieu_id, e.quantite, e.id, e.envoye_le, e.envoye_par
    from public.commande_envois e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.recu_le is null
     and p_c.statut in ('a_arbitrer', 'recue', 'confirmee') and private.choix_lieux(p_c.boutique_id) is not null;
$$;
revoke execute on function private.pieces_attendues(public.commandes) from public, anon, authenticated;

-- Un article, tel qu'on le cherche sur l'étagère.
create function private.article_a_prendre(p_boutique_id uuid, p_variante_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('variante_id', v.id, 'nom', coalesce(p.nom_fr, p.nom_ar), 'libelle', private.libelle_variante(v.boutique_id, v.produit_id, v.options),
           'sku', v.sku, 'photo', coalesce(v.image_chemin, (select i.chemin from public.produit_images i
                                                             where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position limit 1)))
    from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
   where v.boutique_id = p_boutique_id and v.id = p_variante_id;
$$;
revoke execute on function private.article_a_prendre(uuid, uuid) from public, anon, authenticated;

-- « 2 pièces à « Magasin Sfax » », « 1 pièce en route depuis « Magasin Sfax » » : la phrase du refus et des listes ; null : rien.
create function private.phrase_attendue(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(q.n || case when q.n > 1 then ' pièces' else ' pièce' end || case when q.en_route then ' en route depuis « ' else ' à « ' end || x.nom || ' »', ', '
                    order by q.en_route, x.position, x.created_at)
    from (select a.de_lieu_id, a.envoi_id is not null as en_route, sum(a.quantite)::integer as n from private.pieces_attendues(p_c) a group by 1, 2) q
    join public.lieux_stock x on x.boutique_id = p_c.boutique_id and x.id = q.de_lieu_id;
$$;
revoke execute on function private.phrase_attendue(public.commandes) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- « Prête », « Expédiée » : quand tout est là
-- ---------------------------------------------------------------------
create function private.garde_pieces()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quoi text;
begin
  if coalesce(current_setting('skanecom.sans_attendre', true), '') = 'on' and new.mode_livraison = 'domicile' then
    return new;
  end if;
  v_quoi := private.phrase_attendue(old);
  if v_quoi is not null then
    raise exception '%', case when new.mode_livraison = 'retrait' then 'Elle n''est pas prête : il manque ' else 'Le colis n''est pas complet : il manque ' end || v_quoi
      using errcode = 'check_violation', hint = 'pieces_attendues';
  end if;
  return new;
end;
$$;
revoke execute on function private.garde_pieces() from public, anon, authenticated;
create trigger commandes_garde_pieces before update of statut on public.commandes
  for each row when (old.statut = 'confirmee' and new.statut = 'expediee' and not new.sur_place and new.lieu_id is not null)
  execute function private.garde_pieces();

select pg_temp.retouche('public.gestion_expedier(uuid, text, text, text, text)',
  'p_numero_suivi text DEFAULT NULL::text)', 'p_numero_suivi text DEFAULT NULL::text, p_sans_attendre boolean DEFAULT false)',
  E'  update public.commandes\n     set statut = ''expediee'',',
  E'  -- Deux magasins, deux colis : l''équipe l''a demandé (un retrait, lui, attend toujours ses pièces).\n'
  || E'  if coalesce(p_sans_attendre, false) then perform set_config(''skanecom.sans_attendre'', ''on'', true); end if;\n'
  || E'  update public.commandes\n     set statut = ''expediee'',',
  E'   where boutique_id = p_boutique_id and id = v_commande.id;\n', E'   where boutique_id = p_boutique_id and id = v_commande.id;\n  perform set_config(''skanecom.sans_attendre'', '''', true);\n');
drop function public.gestion_expedier(uuid, text, text, text, text);
revoke execute on function public.gestion_expedier(uuid, text, text, text, text, boolean) from public, anon;
grant  execute on function public.gestion_expedier(uuid, text, text, text, text, boolean) to authenticated, service_role;

-- Un lot remis au livreur : celles qui attendent une pièce restent, et sont nommées à part.
select pg_temp.retouche('public.gestion_expedier_lot(uuid, text[], text)',
  E'  v_ignorees   text[] := ''{}'';\n', E'  v_ignorees   text[] := ''{}'';\n  v_attendent  text[] := ''{}'';\n',
  E'      continue;\n    end if;\n    update public.commandes',
  E'      continue;\n    end if;\n    if private.phrase_attendue(v_commande) is not null then\n      v_attendent := v_attendent || v_numero;\n      continue;\n    end if;\n    update public.commandes',
  '''ignorees'', to_jsonb(v_ignorees)', '''ignorees'', to_jsonb(v_ignorees), ''attendent'', to_jsonb(v_attendent)');


-- ---------------------------------------------------------------------
-- L'écran « Entre magasins »
-- ---------------------------------------------------------------------
-- Les commandes confirmées qui attendent des pièces d'un autre lieu (une précommande attend d'abord son arrivage).
create function private.commandes_qui_attendent(p_boutique_id uuid)
returns table (c public.commandes, variante_id uuid, de_lieu_id uuid, quantite integer)
language sql
stable
security definer
set search_path = ''
as $$
  select k, a.variante_id, a.de_lieu_id, a.quantite
    from public.commandes k cross join lateral private.pieces_attendues(k) a
   where k.boutique_id = p_boutique_id and k.statut = 'confirmee' and not k.en_attente_arrivage and a.envoi_id is null
     and private.choix_lieux(p_boutique_id) is not null;
$$;
revoke execute on function private.commandes_qui_attendent(uuid) from public, anon, authenticated;

-- p_lieu : un seul lieu (ce qu'il envoie, ce qu'il reçoit) ; quelqu'un qui ne travaille qu'à un lieu a le sien.
create function public.gestion_envois(p_boutique_id uuid, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mien uuid := private.mon_lieu(p_boutique_id);
  v_lieu uuid := coalesce(private.mon_lieu(p_boutique_id), p_lieu);
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
  return jsonb_build_object(
    'lieux', case when v_mien is null then private.choix_lieux(p_boutique_id) end,
    'actif', private.choix_lieux(p_boutique_id) is not null,
    -- Par trajet : de « Sfax » vers « Gabès », les pièces commande par commande.
    'a_envoyer', coalesce((
      select jsonb_agg(jsonb_build_object('de', jsonb_build_object('id', d.id, 'nom', d.nom), 'vers', jsonb_build_object('id', a.id, 'nom', a.nom),
                                          -- (elle n'est à préparer que par qui travaille au lieu de départ)
                                          'ici', v_mien is null or v_mien = d.id, 'pieces', t.pieces, 'lignes', t.lignes)
                       order by d.position, d.created_at, a.position, a.created_at)
        from (select q.de_lieu_id, (q.c).lieu_id as vers, sum(q.quantite)::integer as pieces,
                     jsonb_agg(private.article_a_prendre(p_boutique_id, q.variante_id)
                               || jsonb_build_object('numero', (q.c).numero, 'quantite', q.quantite, 'retrait', (q.c).mode_livraison = 'retrait',
                                                     'confirmee_le', (q.c).confirmee_at, 'visible', private.a_ma_portee(p_boutique_id, (q.c).lieu_id))
                               order by (q.c).confirmee_at, (q.c).numero, q.variante_id) as lignes
                from private.commandes_qui_attendent(p_boutique_id) q
               where v_lieu is null or q.de_lieu_id = v_lieu or (q.c).lieu_id = v_lieu
               group by 1, 2) t
        join public.lieux_stock d on d.boutique_id = p_boutique_id and d.id = t.de_lieu_id
        join public.lieux_stock a on a.boutique_id = p_boutique_id and a.id = t.vers), '[]'::jsonb),
    'en_route', coalesce((
      select jsonb_agg(jsonb_build_object('de', jsonb_build_object('id', d.id, 'nom', d.nom), 'vers', jsonb_build_object('id', a.id, 'nom', a.nom),
                                          'ici', v_mien is null or v_mien = a.id, 'pieces', t.pieces, 'lignes', t.lignes)
                       order by d.position, d.created_at, a.position, a.created_at)
        from (select e.de_lieu_id, e.vers_lieu_id, sum(e.quantite)::integer as pieces,
                     jsonb_agg(private.article_a_prendre(p_boutique_id, e.variante_id)
                               || jsonb_build_object('envoi_id', e.id, 'numero', c.numero, 'quantite', e.quantite, 'retrait', c.mode_livraison = 'retrait',
                                                     'envoye_le', e.envoye_le, 'envoye_par', (select u.email from auth.users u where u.id = e.envoye_par),
                                                     -- La commande n'en a plus besoin : la pièce se remet en rayon à l'arrivée (elle y est déjà comptée).
                                                     'en_rayon', c.statut not in ('a_arbitrer', 'recue', 'confirmee'),
                                                     'visible', private.a_ma_portee(p_boutique_id, c.lieu_id))
                               order by e.envoye_le, c.numero, e.id) as lignes
                from public.commande_envois e
                join public.commandes c on c.boutique_id = e.boutique_id and c.id = e.commande_id
               where e.boutique_id = p_boutique_id and e.recu_le is null and (v_lieu is null or e.de_lieu_id = v_lieu or e.vers_lieu_id = v_lieu)
               group by 1, 2) t
        join public.lieux_stock d on d.boutique_id = p_boutique_id and d.id = t.de_lieu_id
        join public.lieux_stock a on a.boutique_id = p_boutique_id and a.id = t.vers_lieu_id), '[]'::jsonb),
    'recus', coalesce((
      select jsonb_agg(private.article_a_prendre(p_boutique_id, e.variante_id)
                       || jsonb_build_object('envoi_id', e.id, 'numero', c.numero, 'quantite', e.quantite, 'recu_le', e.recu_le,
                                             'recu_par', (select u.email from auth.users u where u.id = e.recu_par),
                                             'de', (select x.nom from public.lieux_stock x where x.id = e.de_lieu_id), 'vers', (select x.nom from public.lieux_stock x where x.id = e.vers_lieu_id),
                                             'defaisable', c.statut = 'confirmee' and (v_mien is null or v_mien = e.vers_lieu_id),
                                             'visible', private.a_ma_portee(p_boutique_id, c.lieu_id))
                       order by e.recu_le desc, e.id)
        from (select * from public.commande_envois x
               where x.boutique_id = p_boutique_id and x.recu_le > now() - interval '7 days' and (v_lieu is null or x.de_lieu_id = v_lieu or x.vers_lieu_id = v_lieu)
               order by x.recu_le desc limit 30) e
        join public.commandes c on c.boutique_id = e.boutique_id and c.id = e.commande_id), '[]'::jsonb));
end;
$$;
revoke execute on function public.gestion_envois(uuid, uuid) from public, anon;
grant  execute on function public.gestion_envois(uuid, uuid) to authenticated, service_role;

-- Le compte, pour les listes et « Aujourd'hui » : ce que je peux envoyer, ce que je peux recevoir. Null à un seul lieu.
create function public.gestion_envois_etat(p_boutique_id uuid, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lieu uuid := coalesce(private.mon_lieu(p_boutique_id), p_lieu);
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
  if private.choix_lieux(p_boutique_id) is null then return null; end if;
  return (
    with tous as (
      select false as en_route, q.de_lieu_id as de, (q.c).lieu_id as vers, q.quantite as n from private.commandes_qui_attendent(p_boutique_id) q
      union all
      select true, e.de_lieu_id, e.vers_lieu_id, e.quantite from public.commande_envois e where e.boutique_id = p_boutique_id and e.recu_le is null
    )
    select jsonb_build_object(
      'a_envoyer', coalesce(sum(t.n) filter (where not t.en_route and (v_lieu is null or t.de = v_lieu)), 0)::integer,
      'vers', (select jsonb_agg(x.nom order by x.position, x.created_at) from public.lieux_stock x
                where x.boutique_id = p_boutique_id and x.id in (select t2.vers from tous t2 where not t2.en_route and (v_lieu is null or t2.de = v_lieu))),
      'a_recevoir', coalesce(sum(t.n) filter (where t.en_route and (v_lieu is null or t.vers = v_lieu)), 0)::integer,
      -- (attendues d'un autre lieu, qui ne les a pas encore envoyées)
      'attendues', coalesce(sum(t.n) filter (where not t.en_route and v_lieu is not null and t.vers = v_lieu), 0)::integer)
      from tous t);
end;
$$;
revoke execute on function public.gestion_envois_etat(uuid, uuid) from public, anon;
grant  execute on function public.gestion_envois_etat(uuid, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- Les gestes
-- ---------------------------------------------------------------------
create function private.envoi_au_journal(p_c public.commandes, p_texte text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_c.boutique_id, p_c.id, p_c.statut, p_c.statut, left(p_texte, 500), private.auteur());
$$;
revoke execute on function private.envoi_au_journal(public.commandes, text) from public, anon, authenticated;

-- « Envoyé » : ce lieu met en route les pièces cochées ([{numero, variante_id}]), chacune en entier.
create function public.gestion_envoyer_pieces(p_boutique_id uuid, p_de uuid, p_pieces jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k          record;
  a          record;
  v_c        public.commandes;
  v_de       text;
  v_vers     text;
  v_quoi     text;
  v_n        integer;
  v_pieces   integer := 0;
  v_commandes integer := 0;
  v_deja     integer := 0;
  v_noms     text[] := '{}';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur,vendeur}');
  select x.nom into v_de from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_de;
  if v_de is null or private.choix_lieux(p_boutique_id) is null then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  if private.mon_lieu(p_boutique_id) is not null and private.mon_lieu(p_boutique_id) <> p_de then
    perform private.refuse_autre_lieu(p_boutique_id, 'Vous travaillez à {lieu} : ces pièces partent d''un autre lieu, qui les envoie');
  end if;
  if jsonb_typeof(p_pieces) is distinct from 'array' or jsonb_array_length(p_pieces) not between 1 and 500 then
    raise exception 'Cochez au moins une pièce à envoyer' using errcode = 'check_violation', hint = 'envoi';
  end if;
  -- Commande par commande, dans l'ordre des numéros : deux envois au même moment ne se bloquent pas.
  for k in select x ->> 'numero' as numero, array_agg(distinct x ->> 'variante_id') as variantes from jsonb_array_elements(p_pieces) x group by 1 order by 1 loop
    select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = k.numero for update;
    if not found then
      raise exception 'Commande introuvable : %', k.numero using errcode = 'no_data_found', hint = 'commande';
    end if;
    -- Annulée, partie ou changée de magasin entre-temps ; déjà envoyée (deux clics) : rien à refaire, et l'écran le dit.
    if v_c.statut <> 'confirmee' or v_c.lieu_id = p_de then
      v_deja := v_deja + cardinality(k.variantes);
      continue;
    end if;
    select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_c.lieu_id;
    v_quoi := null; v_n := 0;
    for a in select q.variante_id, q.quantite, private.article_a_prendre(p_boutique_id, q.variante_id) as art
               from private.pieces_attendues(v_c) q
              where q.envoi_id is null and q.de_lieu_id = p_de and q.variante_id::text = any (k.variantes) order by 1 loop
      insert into public.commande_envois (boutique_id, commande_id, variante_id, de_lieu_id, vers_lieu_id, quantite, envoye_par)
      values (p_boutique_id, v_c.id, a.variante_id, p_de, v_c.lieu_id, a.quantite, private.auteur());
      v_n := v_n + 1;
      v_pieces := v_pieces + a.quantite;
      v_quoi := concat_ws(', ', v_quoi, a.quantite || ' × ' || concat_ws(' · ', a.art ->> 'nom', nullif(a.art ->> 'libelle', '')));
    end loop;
    v_deja := v_deja + cardinality(k.variantes) - v_n;
    continue when v_n = 0;
    v_commandes := v_commandes + 1;
    if not v_vers = any (v_noms) then v_noms := v_noms || v_vers; end if;
    perform private.envoi_au_journal(v_c, 'Envoyé : ' || v_de || ' → ' || v_vers || ', ' || v_quoi);
  end loop;
  if v_pieces > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'envoi.parti', v_de || ' → ' || array_to_string(v_noms, ', '), null,
      jsonb_build_object('pieces', v_pieces, 'commandes', v_commandes));
  end if;
  return jsonb_build_object('pieces', v_pieces, 'commandes', v_commandes, 'deja', v_deja, 'de', v_de, 'vers', to_jsonb(v_noms));
end;
$$;
revoke execute on function public.gestion_envoyer_pieces(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.gestion_envoyer_pieces(uuid, uuid, jsonb) to authenticated, service_role;

-- « Reçu » : les pièces cochées sont là. Deux clics : la seconde fois ne trouve plus rien, et le dit.
create function public.gestion_recevoir_pieces(p_boutique_id uuid, p_envois uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k         record;
  v_c       public.commandes;
  v_quoi    text;
  v_vers    text;
  v_n       integer;
  v_pieces  integer := 0;
  v_pretes  text[] := '{}';
  v_noms    text[] := '{}';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur,vendeur}');
  if cardinality(coalesce(p_envois, '{}')) not between 1 and 500 then
    raise exception 'Cochez au moins une pièce reçue' using errcode = 'check_violation', hint = 'envoi';
  end if;
  if private.mon_lieu(p_boutique_id) is not null and exists (
       select 1 from public.commande_envois e where e.boutique_id = p_boutique_id and e.id = any (p_envois) and e.vers_lieu_id <> private.mon_lieu(p_boutique_id)) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Vous travaillez à {lieu} : ces pièces vont à un autre lieu, qui les reçoit');
  end if;
  for k in select c.id, e.vers_lieu_id from public.commande_envois e join public.commandes c on c.boutique_id = e.boutique_id and c.id = e.commande_id
            where e.boutique_id = p_boutique_id and e.id = any (p_envois) group by c.id, c.numero, e.vers_lieu_id order by c.numero, e.vers_lieu_id loop
    select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = k.id for update;
    with recues as (
      update public.commande_envois e set recu_le = now(), recu_par = private.auteur()
       where e.boutique_id = p_boutique_id and e.id = any (p_envois) and e.commande_id = k.id and e.vers_lieu_id = k.vers_lieu_id and e.recu_le is null
      returning e.variante_id, e.quantite)
    select coalesce(sum(r.quantite), 0)::integer, string_agg(r.quantite || ' × ' || concat_ws(' · ', x.art ->> 'nom', nullif(x.art ->> 'libelle', '')), ', ')
      into v_n, v_quoi from recues r cross join lateral (select private.article_a_prendre(p_boutique_id, r.variante_id) as art) x;
    continue when v_n = 0;
    v_pieces := v_pieces + v_n;
    select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = k.vers_lieu_id;
    if not v_vers = any (v_noms) then v_noms := v_noms || v_vers; end if;
    perform private.envoi_au_journal(v_c, 'Reçu à ' || v_vers || ' : ' || v_quoi);
    if v_c.statut = 'confirmee' and private.phrase_attendue(v_c) is null then v_pretes := v_pretes || v_c.numero; end if;
  end loop;
  if v_pieces > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'envoi.recu', array_to_string(v_noms, ', '), null, jsonb_build_object('pieces', v_pieces));
  end if;
  -- `completes` : les commandes qui ont maintenant toutes leurs pièces, à préparer.
  return jsonb_build_object('pieces', v_pieces, 'vers', to_jsonb(v_noms), 'completes', to_jsonb(v_pretes));
end;
$$;
revoke execute on function public.gestion_recevoir_pieces(uuid, uuid[]) from public, anon;
grant  execute on function public.gestion_recevoir_pieces(uuid, uuid[]) to authenticated, service_role;

-- « Tout est arrivé », depuis la fiche de la commande : ce qui était en route, et ce que l'autre lieu a remis sans le noter.
create function public.gestion_pieces_arrivees(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c      public.commandes;
  a        record;
  v_n      integer := 0;
  v_quoi   text;
  v_vers   text;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,preparateur,vendeur}', null);
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
    raise exception 'Cette commande est déjà partie ou close' using errcode = 'check_violation', hint = 'change';
  end if;
  select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = v_c.lieu_id;
  for a in select q.*, private.article_a_prendre(p_boutique_id, q.variante_id) as art from private.pieces_attendues(v_c) q order by q.variante_id loop
    if a.envoi_id is null then
      insert into public.commande_envois (boutique_id, commande_id, variante_id, de_lieu_id, vers_lieu_id, quantite, envoye_par, recu_le, recu_par)
      values (p_boutique_id, v_c.id, a.variante_id, a.de_lieu_id, v_c.lieu_id, a.quantite, null, now(), private.auteur());
    elsif a.de_lieu_id = v_c.lieu_id then
      -- (la commande est revenue au lieu qui l'envoyait : la pièce n'a pas bougé, ou elle est rentrée)
      delete from public.commande_envois e where e.boutique_id = p_boutique_id and e.id = a.envoi_id;
    else
      -- (son magasin a pu changer pendant le trajet : la pièce est ici)
      update public.commande_envois e set recu_le = now(), recu_par = private.auteur(), vers_lieu_id = v_c.lieu_id
       where e.boutique_id = p_boutique_id and e.id = a.envoi_id;
    end if;
    v_n := v_n + a.quantite;
    v_quoi := concat_ws(', ', v_quoi, a.quantite || ' × ' || concat_ws(' · ', a.art ->> 'nom', nullif(a.art ->> 'libelle', '')));
  end loop;
  if v_n > 0 then
    perform private.envoi_au_journal(v_c, 'Reçu à ' || v_vers || ' : ' || v_quoi);
    perform private.console_trace(auth.uid(), p_boutique_id, 'envoi.recu', v_vers || ', ' || p_numero, null, jsonb_build_object('pieces', v_n));
  end if;
  return jsonb_build_object('pieces', v_n, 'lieu', v_vers);
end;
$$;
revoke execute on function public.gestion_pieces_arrivees(uuid, text) from public, anon;
grant  execute on function public.gestion_pieces_arrivees(uuid, text) to authenticated, service_role;

-- Un envoi ou une réception cochés par erreur : un pas en arrière, tant que la commande attend.
create function public.gestion_defaire_envoi(p_boutique_id uuid, p_envoi uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e       public.commande_envois;
  v_c     public.commandes;
  v_de    text;
  v_vers  text;
  v_mien  uuid := private.mon_lieu(p_boutique_id);
  v_pose  integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,preparateur,vendeur}');
  select * into e from public.commande_envois x where x.boutique_id = p_boutique_id and x.id = p_envoi;
  if e.id is null then
    raise exception 'Cet envoi n''existe plus : il a déjà été défait' using errcode = 'no_data_found', hint = 'envoi';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = e.commande_id for update;
  select * into e from public.commande_envois x where x.boutique_id = p_boutique_id and x.id = p_envoi for update;
  if e.id is null then
    raise exception 'Cet envoi n''existe plus : il a déjà été défait' using errcode = 'no_data_found', hint = 'envoi';
  end if;
  if v_mien is not null and v_mien <> (case when e.recu_le is null then e.de_lieu_id else e.vers_lieu_id end) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Vous travaillez à {lieu} : ce geste revient à l''autre lieu');
  end if;
  select x.nom into v_de from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = e.de_lieu_id;
  select x.nom into v_vers from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = e.vers_lieu_id;
  -- La pièce doit encore être à la commande : annulée ou changée entre-temps, elle a été remise en vente là-bas.
  if e.recu_le is not null then
    v_pose := coalesce((select q.quantite from private.prises_de_commande(p_boutique_id, v_c.id) q where q.variante_id = e.variante_id and q.lieu_id = e.vers_lieu_id), 0);
  else
    v_pose := e.quantite - coalesce((select sum(ml.delta) from public.stock_mouvements m
                                       join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
                                      where m.boutique_id = p_boutique_id and m.commande_id = v_c.id and m.variante_id = e.variante_id and ml.lieu_id = e.vers_lieu_id
                                     having sum(ml.delta) > 0), 0);
  end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') or v_pose < e.quantite then
    raise exception 'La commande % a changé depuis : la pièce est comptée à « % ». Recevez-la, puis transférez-la si besoin.', v_c.numero, v_vers
      using errcode = 'check_violation', hint = 'envoi';
  end if;
  if e.recu_le is not null then
    update public.commande_envois x set recu_le = null, recu_par = null where x.boutique_id = p_boutique_id and x.id = e.id;
    perform private.envoi_au_journal(v_c, 'Réception défaite : la pièce n''est pas encore à ' || v_vers);
  else
    delete from public.commande_envois x where x.boutique_id = p_boutique_id and x.id = e.id;
    perform private.envoi_au_journal(v_c, 'Envoi défait : la pièce est encore à ' || v_de);
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'envoi.defait', v_c.numero, null, jsonb_build_object('pieces', e.quantite, 'recue', e.recu_le is not null));
  return jsonb_build_object('numero', v_c.numero, 'recue', e.recu_le is not null, 'de', v_de, 'vers', v_vers);
end;
$$;
revoke execute on function public.gestion_defaire_envoi(uuid, uuid) from public, anon;
grant  execute on function public.gestion_defaire_envoi(uuid, uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- La fiche, la liste, la liste de préparation
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$    'contact', jsonb_build_object('nom', c.contact_nom,$a$,
  $b$    -- Ce qui manque pour qu'elle soit prête, et où c'est (…_envois_entre_magasins) ; null quand tout est sur place.
    'attend', case when c.statut in ('a_arbitrer', 'recue', 'confirmee') then (
      select jsonb_agg(private.article_a_prendre(c.boutique_id, a.variante_id)
                       || jsonb_build_object('quantite', a.quantite, 'lieu', x.nom, 'en_route', a.envoi_id is not null, 'envoye_le', a.envoye_le)
                       order by a.envoi_id is not null, x.position, a.variante_id)
        from private.pieces_attendues(c) a join public.lieux_stock x on x.boutique_id = c.boutique_id and x.id = a.de_lieu_id) end,
    'contact', jsonb_build_object('nom', c.contact_nom,$b$);
select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $a$        'mode_livraison', p.mode_livraison,$a$,
  $b$        'attend', case when v_lieux is not null and p.statut = 'confirmee' then private.phrase_attendue((select k from public.commandes k where k.boutique_id = p.boutique_id and k.id = p.id)) end,
        'mode_livraison', p.mode_livraison,$b$);

-- La liste de préparation d'un lieu : tout ce qui sort de SES étagères. Les commandes à retirer aussi (elles
-- n'étaient dans aucune liste), et les pièces promises à un autre magasin.
select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  $a$    -- Les commandes à retirer en magasin n'ont pas de bordereau : on les compte.$a$,
  $b$    -- Plusieurs lieux : les retraits à préparer, et ce que d'autres lieux attendent d'ici (…_envois_entre_magasins).
    'a_retirer', case when v_lieux is not null and p_numeros is null and p_etape = 'a_preparer' then coalesce((
      select jsonb_agg(jsonb_build_object('numero', c.numero, 'lignes', coalesce((
                 select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'declinaison', l.variante_libelle, 'reference', l.sku, 'quantite', l.quantite,
                                                     'prises', private.ou_prendre(c.boutique_id, c.id, c.lieu_id, l.variante_id)) order by l.created_at, l.produit_nom)
                   from public.commande_lignes l where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb))
               order by c.created_at, c.numero)
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait' and c.statut = 'confirmee' and not c.en_attente_arrivage
         and (p_lieu is null or c.lieu_id = p_lieu)), '[]'::jsonb) end,
    'a_envoyer', case when v_lieux is not null and p_numeros is null and p_etape = 'a_preparer' and p_lieu is not null then coalesce((
      select jsonb_agg(private.article_a_prendre(p_boutique_id, q.variante_id)
                       || jsonb_build_object('numero', (q.c).numero, 'quantite', q.quantite, 'vers', (select x.nom from public.lieux_stock x where x.id = (q.c).lieu_id))
                       order by (q.c).confirmee_at, (q.c).numero, q.variante_id)
        from private.commandes_qui_attendent(p_boutique_id) q where q.de_lieu_id = p_lieu), '[]'::jsonb) end,
    -- Les commandes à retirer en magasin n'ont pas de bordereau : on les compte.$b$);


-- ---------------------------------------------------------------------
-- Autour : retirer un lieu, transférer une pièce promise
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_retirer_lieu(uuid, uuid)',
  $a$  if exists (select 1 from plateforme.membres m where$a$,
  $b$  if exists (select 1 from public.commande_envois e where e.boutique_id = p_boutique_id and e.recu_le is null and p_lieu_id in (e.de_lieu_id, e.vers_lieu_id)) then
    raise exception 'Des pièces sont en route depuis ou vers ce lieu : recevez-les d''abord' using errcode = 'check_violation', hint = 'commandes';
  end if;
  if exists (select 1 from plateforme.membres m where$b$);

-- « N'a aucune pièce à vendre » : celles qui sont là sont promises. Le dire, et dire par où elles partent.
create function private.promises_ici(p_boutique_id uuid, p_lieu_id uuid, p_variante_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when r.reserve > 0 then '. ' || case when r.reserve > 1 then r.reserve || ' y sont promises à des commandes : elles s''envoient' else 'Une y est promise à une commande : elle s''envoie' end
                                      || ' depuis « Entre magasins »' else '' end
    from (select coalesce((select x.reserve from private.stock_reserve_lieux(p_boutique_id) x where x.variante_id = p_variante_id and x.lieu_id = p_lieu_id), 0) as reserve) r;
$$;
revoke execute on function private.promises_ici(uuid, uuid, uuid) from public, anon, authenticated;
select pg_temp.retouche('public.gestion_transferer_lot(uuid, uuid, uuid, jsonb, text)',
  $a$'cet article'), v_q$a$, $b$'cet article'), v_q || private.promises_ici(p_boutique_id, p_de, l.variante_id::uuid)$b$);
select pg_temp.retouche('public.gestion_transferer_stock(uuid, uuid, uuid, uuid, integer, text)',
  $a$    raise exception '« % » % à vendre de cet article', v_de,$a$, $b$    raise exception '« % » % à vendre de cet article%', v_de,$b$,
  $a$else 'n''a que ' || v_la || ' pièces' end
      using$a$, $b$else 'n''a que ' || v_la || ' pièces' end, private.promises_ici(p_boutique_id, p_de, p_variante_id)
      using$b$);
