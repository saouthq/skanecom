-- =====================================================================
-- SkanEcom · un échange dit CONTRE QUOI (testeurs du 28/12 : nadia N066, clients N048)
-- =====================================================================
-- Yosra rapporte son blazer 36, Nadia lui donne le 38. L'écran ne demandait
-- pas la pièce donnée : le 38 restait en stock, donc en vente sur la vitrine
-- alors qu'il était chez Yosra ; rien à préparer, pas de bordereau pour le lui
-- envoyer, et l'écart de prix, quand l'autre pièce est plus chère, n'existait
-- nulle part.
--
-- Un échange est maintenant une COMMANDE D'ÉCHANGE, attachée à celle d'où
-- vient la pièce (commandes.echange_de). Tout ce que la maison sait faire
-- d'une commande vaut donc pour lui sans être réécrit : la pièce est réservée
-- à la seconde, le colis se prépare, part avec son bordereau, se livre ou se
-- refuse, le livreur encaisse et reverse. Elle naît confirmée : on a eu le
-- client, il n'y a personne à rappeler.
--
-- L'argent ne se compte qu'une fois. La pièce rendue vaut ce que le client en
-- avait payé (son prix, remise déduite) : c'est le crédit.
--   · la nouvelle vaut plus : la commande d'échange porte l'écart, à encaisser
--     (total = nouvelle pièce + livraison − crédit) ;
--   · elle vaut moins : la commande d'échange est à zéro, et la différence est
--     rendue sur la commande d'origine, comme au retour d'un client ;
--   · dans les deux cas, livré d'origine − rendu + livré de l'échange = le prix
--     de ce que le client a gardé. Le tableau de bord, les encaissements et les
--     marges s'additionnent sans correction ; seuls les COMPTES de commandes
--     (reçues, panier moyen, livrées) l'écartent : ce n'est pas une vente de plus.
-- Le même article dans une autre taille : seule la différence entre les deux
-- versions compte, aujourd'hui. Une promotion passée ne se repaie pas.
--
-- La pièce rendue est déjà là, ou le livreur la rapportera : dans ce cas elle
-- reste « attendue » et n'entre au stock que quand elle y est vraiment.
--
-- Annuler remet tout : la nouvelle pièce revient en vente, l'ancienne repart
-- avec le client, l'argent rendu revient. Si l'ancienne est déjà revendue, on
-- garde le retour et on rend l'argent. Refusé à la porte alors que le client a
-- toujours sa pièce : l'échange se défait tout seul.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ce qui s'ajoute
-- ---------------------------------------------------------------------
alter table public.commandes
  add column echange_de uuid,
  add column echange_credit_millimes bigint not null default 0,
  add constraint commandes_echange_fk foreign key (boutique_id, echange_de) references public.commandes (boutique_id, id) on delete set null (echange_de),
  add constraint commandes_echange_autre check (echange_de is distinct from id),
  add constraint commandes_echange_credit check (echange_credit_millimes >= 0);
create index commandes_echange_de on public.commandes (boutique_id, echange_de) where echange_de is not null;
comment on column public.commandes.echange_de is 'La commande dont une pièce est échangée : celle-ci porte la pièce donnée à la place. Null : une vente.';
comment on column public.commandes.echange_credit_millimes is 'Ce que valaient les pièces rendues, déduit de cet échange : le client l''avait déjà payé avec la commande d''origine.';

alter table public.commande_remboursements
  add column echange_id uuid,
  add constraint commande_remboursements_echange_fk foreign key (boutique_id, echange_id) references public.commandes (boutique_id, id) on delete set null (echange_id);
create index commande_remboursements_echange on public.commande_remboursements (boutique_id, echange_id) where echange_id is not null;
comment on column public.commande_remboursements.echange_id is 'La commande d''échange à laquelle ce retour (et l''écart rendu, s''il y en a un) répond.';

alter table public.commande_retours
  add column attendue boolean not null default false,
  add column arrivee_le timestamptz,
  add column mouvement_id uuid,
  add constraint commande_retours_attendue check (not (attendue and remis_en_stock)),
  add constraint commande_retours_mouvement_fk foreign key (boutique_id, mouvement_id) references public.stock_mouvements (boutique_id, id) on delete set null (mouvement_id);
comment on column public.commande_retours.attendue is 'Pièce d''un échange que le client a encore : le livreur la rapporte. Elle n''est pas en stock.';
comment on column public.commande_retours.mouvement_id is 'Le mouvement qui a remis la pièce en vente (pièces d''un échange) : l''annuler la fait ressortir du même lieu.';

-- Un avoir SkanFact peut se partager entre deux factures (l'écart sur l'une, le reste sur l'autre).
alter table public.skanfact_envois add column montant_millimes bigint check (montant_millimes > 0);
comment on column public.skanfact_envois.montant_millimes is 'La part de ce remboursement que porte cet avoir, quand il se partage entre deux factures ; null : tout.';

-- ---------------------------------------------------------------------
-- 2. Le prix d'une pièce rendue, celui d'une pièce donnée
-- ---------------------------------------------------------------------
-- La part du prix affiché que le client a vraiment payée : remise déduite ; sur un échange, le crédit compte comme payé.
create function private.part_payee(p_c public.commandes)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_c.sous_total_millimes > 0
              then least(1, greatest(0, (p_c.total_millimes - p_c.frais_livraison_millimes + p_c.echange_credit_millimes)::numeric / p_c.sous_total_millimes))
              else 1 end;
$$;
comment on function private.part_payee(public.commandes) is 'La part du prix des articles que le client a payée : 1 sans remise ; le crédit d''un échange compte comme payé.';
revoke execute on function private.part_payee(public.commandes) from public, anon, authenticated, service_role;

create function private.prix_du_jour(p_boutique_id uuid, p_variante_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.est_pro(p_boutique_id) then least(coalesce(pp.prix_millimes, v.prix_millimes), v.prix_millimes) else v.prix_millimes end
    from public.variantes v
    left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
   where v.boutique_id = p_boutique_id and v.id = p_variante_id;
$$;
comment on function private.prix_du_jour(uuid, uuid) is 'Le prix d''une version aujourd''hui, au tarif du client désigné par skanecom.saisie_client (pro s''il l''est).';
revoke execute on function private.prix_du_jour(uuid, uuid) from public, anon, authenticated, service_role;

create function private.chiffre_echange(p_c public.commandes, p_lignes jsonb, p_contre jsonb, p_livree boolean, p_frais boolean, p_cadeau boolean, p_piece_la boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_part     numeric := private.part_payee(p_c);
  v_rendues  jsonb := '[]'::jsonb;
  v_nouvelles jsonb := '[]'::jsonb;
  v_pris     jsonb := '{}'::jsonb;
  l          record;
  n          record;
  v_deja     integer;
  v_credit   bigint := 0;
  v_sous     bigint := 0;
  v_poids    integer := 0;
  v_complet  boolean := true;
  v_pc       bigint;
  v_pq       integer;
  v_pj       bigint;
  v_avant    integer;
  v_couv     integer;
  v_prix     bigint;
  v_total    bigint;
  v_dispo    integer;
  v_offert   bigint := 0;
  v_livraison bigint := 0;
  v_ecart    bigint;
  v_frais    bigint;
  v_rendre   bigint;
begin
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or p_contre is null or jsonb_typeof(p_contre) <> 'array' then
    raise exception 'Dites ce qui revient, et contre quoi' using errcode = 'check_violation', hint = 'lignes';
  end if;
  perform set_config('skanecom.saisie_client', coalesce(p_c.client_id::text, ''), true);

  -- Ce que le client rend, à ce qu'il l'avait payé (au millime : trois pièces rendues une à une rendent la ligne entière).
  for l in
    select cl.id, cl.variante_id, v.produit_id, cl.produit_nom, cl.variante_libelle, cl.quantite as livrees, cl.total_ligne_millimes, d.quantite, d.remettre
      from (select (x ->> 'ligne_id')::uuid as ligne_id, sum((x ->> 'quantite')::integer)::integer as quantite,
                   bool_or(coalesce((x ->> 'remettre')::boolean, false)) as remettre
              from jsonb_array_elements(p_lignes) x where coalesce((x ->> 'quantite')::integer, 0) > 0 group by 1) d
      left join public.commande_lignes cl on cl.boutique_id = p_c.boutique_id and cl.commande_id = p_c.id and cl.id = d.ligne_id
      left join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
     order by cl.created_at, cl.id
  loop
    if l.id is null then
      raise exception 'Cette ligne n''est pas dans la commande' using errcode = 'no_data_found', hint = 'ligne';
    end if;
    select coalesce(sum(rt.quantite), 0)::integer into v_deja from public.commande_retours rt where rt.boutique_id = p_c.boutique_id and rt.ligne_id = l.id;
    if l.quantite > l.livrees - v_deja then
      raise exception '« % » : % pièce(s) au plus peu(ven)t encore revenir', l.produit_nom, l.livrees - v_deja using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_total := (round(l.total_ligne_millimes * v_part * (v_deja + l.quantite) / l.livrees) - round(l.total_ligne_millimes * v_part * v_deja / l.livrees))::bigint;
    v_credit := v_credit + v_total;
    v_rendues := v_rendues || jsonb_build_object('ligne_id', l.id, 'variante_id', l.variante_id, 'produit_id', l.produit_id, 'nom', l.produit_nom,
      'libelle', l.variante_libelle, 'quantite', l.quantite, 'remettre', l.remettre and l.variante_id is not null, 'credit_millimes', v_total,
      'prix_du_jour', private.prix_du_jour(p_c.boutique_id, l.variante_id));
  end loop;
  if jsonb_array_length(v_rendues) = 0 then
    raise exception 'Indiquez au moins une pièce qui revient' using errcode = 'check_violation', hint = 'lignes';
  end if;

  -- Ce que la boutique donne à la place.
  for n in
    select d.variante_id, d.quantite, v.id, v.produit_id, v.sku, v.stock, coalesce(v.poids_grammes, 0) as poids, coalesce(p.nom_fr, p.nom_ar) as nom,
           private.libelle_variante(p_c.boutique_id, v.produit_id, v.options) as libelle, coalesce(v.actif and p.publie, false) as vendable
      from (select (x ->> 'variante_id')::uuid as variante_id, sum((x ->> 'quantite')::integer)::integer as quantite
              from jsonb_array_elements(p_contre) x where coalesce((x ->> 'quantite')::integer, 0) > 0 group by 1) d
      left join public.variantes v on v.boutique_id = p_c.boutique_id and v.id = d.variante_id
      left join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     order by coalesce(p.nom_fr, p.nom_ar), v.sku, d.variante_id
  loop
    if n.id is null or not n.vendable then
      raise exception 'Cet article n''est plus en vente : choisissez-en un autre' using errcode = 'check_violation', hint = 'article';
    end if;
    if n.quantite > 999 then
      raise exception 'Quantité trop grande' using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_prix := private.prix_du_jour(p_c.boutique_id, n.id);
    -- Le même article, une autre version : le prix payé, plus la différence entre les deux versions aujourd'hui.
    select sum((r ->> 'credit_millimes')::bigint), sum((r ->> 'quantite')::integer),
           round(sum((r ->> 'prix_du_jour')::numeric * (r ->> 'quantite')::integer) / nullif(sum((r ->> 'quantite')::integer), 0))::bigint
      into v_pc, v_pq, v_pj
      from jsonb_array_elements(v_rendues) r where r ->> 'produit_id' = n.produit_id::text and r ->> 'prix_du_jour' is not null;
    v_avant := coalesce((v_pris ->> n.produit_id::text)::integer, 0);
    v_couv := least(n.quantite, greatest(coalesce(v_pq, 0) - v_avant, 0));
    v_total := (n.quantite - v_couv) * v_prix;
    if v_couv > 0 then
      v_total := v_total + greatest(0, round(v_pc::numeric * (v_avant + v_couv) / v_pq)::bigint - round(v_pc::numeric * v_avant / v_pq)::bigint + v_couv * (v_prix - v_pj));
      v_pris := v_pris || jsonb_build_object(n.produit_id::text, v_avant + v_couv);
    end if;
    -- Une pièce rendue et remise en vente à l'instant peut être celle qu'on redonne.
    v_dispo := n.stock + case when p_piece_la then coalesce((select sum((r ->> 'quantite')::integer) from jsonb_array_elements(v_rendues) r
                                                              where r ->> 'variante_id' = n.id::text and (r ->> 'remettre')::boolean), 0)::integer else 0 end;
    v_complet := v_complet and v_dispo >= n.quantite;
    v_sous := v_sous + v_total;
    v_poids := v_poids + n.poids * n.quantite;
    v_nouvelles := v_nouvelles || jsonb_build_object('variante_id', n.id, 'nom', n.nom, 'libelle', nullif(n.libelle, ''), 'sku', n.sku, 'quantite', n.quantite,
      'prix_unitaire_millimes', round(v_total::numeric / n.quantite)::bigint, 'total_ligne_millimes', v_total, 'meme_article', v_couv > 0,
      'stock', v_dispo, 'disponible', v_dispo >= n.quantite);
  end loop;
  perform set_config('skanecom.saisie_client', '', true);
  if jsonb_array_length(v_nouvelles) = 0 then
    raise exception 'Choisissez la pièce donnée à la place' using errcode = 'check_violation', hint = 'contre';
  end if;

  if p_livree and p_frais then
    -- Sans le seuil de gratuité : on a choisi de faire payer ce trajet.
    v_livraison := coalesce(public.frais_livraison_millimes(p_c.boutique_id, p_c.livraison_gouvernorat, 0, v_poids), 0);
  end if;
  v_ecart := v_sous - v_credit;
  if v_ecart > 0 and p_cadeau then
    v_offert := v_ecart;
    v_ecart := 0;
  end if;
  if v_ecart >= 0 then
    v_frais := v_livraison;
    v_rendre := 0;
  else
    -- La livraison à sa charge se prend d'abord sur ce qu'on lui doit.
    v_frais := greatest(0, v_livraison + v_ecart);
    v_rendre := greatest(0, -v_ecart - v_livraison);
  end if;
  return jsonb_build_object(
    'rendues', v_rendues, 'nouvelles', v_nouvelles, 'complet', v_complet,
    'credit_millimes', v_credit, 'sous_total_millimes', v_sous, 'offert_millimes', v_offert,
    'livraison_millimes', v_livraison, 'frais_livraison_millimes', v_frais,
    'remise_millimes', v_sous - greatest(v_ecart, 0),
    'a_encaisser_millimes', greatest(v_ecart, 0) + v_frais, 'a_rendre_millimes', v_rendre);
end;
$$;
comment on function private.chiffre_echange(public.commandes, jsonb, jsonb, boolean, boolean, boolean, boolean) is
  'Un échange, chiffré sans rien écrire : ce que valent les pièces rendues, celles données à la place, et l''écart à encaisser ou à rendre.';
revoke execute on function private.chiffre_echange(public.commandes, jsonb, jsonb, boolean, boolean, boolean, boolean) from public, anon, authenticated, service_role;

create function private.pieces_en_clair(p_pieces jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select string_agg((x ->> 'quantite') || ' × ' || (x ->> 'nom') || coalesce(' · ' || nullif(x ->> 'libelle', ''), ''), ', ' order by n)
    from jsonb_array_elements(p_pieces) with ordinality t(x, n);
$$;
revoke execute on function private.pieces_en_clair(jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. L'avoir chez SkanFact : sur la bonne facture
-- ---------------------------------------------------------------------
-- L'argent rendu sur une commande facturée part en avoir. Une pièce reçue EN ÉCHANGE a été payée par la facture
-- d'origine : l'avoir va d'abord sur la facture de l'échange (l'écart, s'il y en a un), le reste sur celle d'avant.
create function private.skanfact_avoir_client(p_c public.commandes, p_remboursement_id uuid, p_montant bigint, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  k         public.commandes := p_c;
  v_reste   bigint := p_montant;
  v_part    bigint;
  v_derniere uuid;
  v_pas     integer := 0;
  v_cle     text := 'retour-' || p_remboursement_id::text;
begin
  if p_montant <= 0 or not private.skanfact_actif(p_c.boutique_id) then return; end if;
  -- (un SAV résolu « Remboursé » a déjà mis son avoir en file pour cette commande : il porte
  --  l'argent rendu ; un second avoir le compterait deux fois chez SkanFact.)
  if exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id
              and s.genre = 'retour' and s.cle like 'sav-%' and s.etat <> 'annule') then return; end if;
  while k.id is not null and v_reste > 0 and v_pas < 20 loop
    v_pas := v_pas + 1;
    if exists (select 1 from public.skanfact_envois f
                 join plateforme.skanfact_connexions c on c.boutique_id = f.boutique_id and c.entreprise = f.entreprise
                where f.boutique_id = k.boutique_id and f.commande_id = k.id and f.genre = 'facture' and f.etat <> 'annule') then
      v_part := v_reste;
      if k.echange_de is not null then
        v_part := least(v_reste, greatest(0, k.total_millimes - coalesce((
          select sum(coalesce(s.montant_millimes, r.montant_millimes)) from public.skanfact_envois s
            join public.commande_remboursements r on r.boutique_id = s.boutique_id and r.id = s.remboursement_id
           where s.boutique_id = k.boutique_id and s.commande_id = k.id and s.genre = 'retour' and s.etat <> 'annule'), 0)));
      end if;
      if v_part > 0 then
        perform private.skanfact_mettre(k.boutique_id, k.id, 'retour', v_cle, null, p_motif);
        update public.skanfact_envois s set remboursement_id = p_remboursement_id, montant_millimes = case when v_part <> p_montant then v_part end
         where s.boutique_id = k.boutique_id and s.commande_id = k.id and s.genre = 'retour' and s.cle = v_cle;
        v_reste := v_reste - v_part;
        v_derniere := k.id;
      end if;
    end if;
    if k.echange_de is null then exit; end if;
    select * into k from public.commandes c where c.boutique_id = p_c.boutique_id and c.id = k.echange_de;
  end loop;
  -- La facture d'avant n'existe pas (boutique branchée depuis) : tout sur celle qu'on a trouvée.
  if v_reste > 0 and v_derniere is not null then
    update public.skanfact_envois s set montant_millimes = coalesce(s.montant_millimes, p_montant) + v_reste
     where s.boutique_id = p_c.boutique_id and s.commande_id = v_derniere and s.genre = 'retour' and s.cle = v_cle;
  end if;
end;
$$;
revoke execute on function private.skanfact_avoir_client(public.commandes, uuid, bigint, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Échanger
-- ---------------------------------------------------------------------
create function public.gestion_echanger(
  p_boutique_id uuid, p_numero text, p_cle text, p_lignes jsonb, p_contre jsonb, p_raison text default null, p_note text default null,
  p_remise jsonb default '{}'::jsonb, p_ecart jsonb default '{}'::jsonb, p_simuler boolean default true,
  p_encaisser_attendu bigint default null, p_rendre_attendu bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_e       public.commandes;
  v_remise  jsonb := case when jsonb_typeof(p_remise) = 'object' then p_remise else '{}'::jsonb end;
  v_argent  jsonb := case when jsonb_typeof(p_ecart) = 'object' then p_ecart else '{}'::jsonb end;
  v_mode    text := coalesce(nullif(v_remise ->> 'mode', ''), 'place');
  v_la      boolean;
  v_cadeau  boolean := coalesce((v_argent ->> 'cadeau')::boolean, false);
  v_rendre_mode text := nullif(v_argent ->> 'mode', '');
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_ch      jsonb;
  v_lieu    uuid;
  v_remb    uuid;
  v_remb2   uuid;
  v_mvt     uuid;
  v_stock   integer;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_lieu_avant text := current_setting('skanecom.lieu', true);
  r         jsonb;
  v_quoi    text;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  if not p_simuler then
    if p_cle is null or p_cle !~ '^[A-Za-z0-9-]{16,100}$' then
      raise exception 'Clé d''idempotence invalide' using errcode = 'check_violation', hint = 'cle';
    end if;
    -- Deux envois du même échange (double clic, réseau coupé) : un seul.
    perform pg_advisory_xact_lock(hashtextextended('saisie:' || p_boutique_id::text || ':' || p_cle, 0));
    select e.* into v_e from public.commandes e join public.commandes o on o.boutique_id = e.boutique_id and o.id = e.echange_de
     where e.boutique_id = p_boutique_id and e.cle_idempotence = p_cle and o.numero = p_numero;
    if found then
      return jsonb_build_object('ok', true, 'enregistre', true, 'rejoue', true, 'numero', v_e.numero, 'sur_place', v_e.sur_place,
                                'a_encaisser_millimes', v_e.total_millimes);
    end if;
  end if;
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, private.saisie_roles(), 'livree');
  if (select b.statut::text from plateforme.boutiques b where b.id = p_boutique_id) = 'fermee' then
    raise exception 'La boutique est fermée : un échange ne s''enregistre plus' using errcode = 'check_violation', hint = 'fermee';
  end if;
  if v_mode not in ('place', 'envoi', 'retrait') then
    raise exception 'Dites comment la nouvelle pièce part' using errcode = 'check_violation', hint = 'remise';
  end if;
  if v_mode = 'envoi' and (v_c.livraison_ligne1 is null or v_c.livraison_ville is null or v_c.livraison_gouvernorat is null) then
    raise exception 'Cette commande n''a pas d''adresse de livraison : remettez la pièce sur place, ou au retrait' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_mode = 'retrait' and private.retrait_propose(p_boutique_id) is null then
    raise exception 'La boutique ne propose pas le retrait en magasin' using errcode = 'check_violation', hint = 'retrait';
  end if;
  if v_cadeau and not private.est_membre(p_boutique_id, '{proprietaire,admin}') then
    raise exception 'Seule la direction fait cadeau de l''écart' using errcode = 'insufficient_privilege', hint = 'ajustement';
  end if;
  -- Remise sur place : le client est là, sa pièce aussi.
  v_la := v_mode = 'place' or coalesce(v_remise ->> 'piece', 'la') <> 'livreur';

  -- Les versions des deux côtés, verrouillées dans un ordre stable, avant de lire leur stock.
  if not p_simuler then
    perform 1 from public.variantes v
     where v.boutique_id = p_boutique_id
       and v.id in (select (x ->> 'variante_id')::uuid from jsonb_array_elements(case when jsonb_typeof(p_contre) = 'array' then p_contre else '[]' end) x
                    union select l.variante_id from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id)
     order by v.id for update;
  end if;
  v_ch := private.chiffre_echange(v_c, p_lignes, p_contre, v_mode = 'envoi', coalesce((v_remise ->> 'frais')::boolean, false), v_cadeau, v_la);
  if p_simuler then
    return v_ch || jsonb_build_object('ok', true, 'enregistre', false);
  end if;

  if p_raison is null or p_raison not in ('taille', 'defaut', 'erreur', 'avis', 'autre') then
    raise exception 'Dites pourquoi la pièce revient' using errcode = 'check_violation', hint = 'raison';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'Note trop longue' using errcode = 'check_violation', hint = 'note';
  end if;
  if not (v_ch ->> 'complet')::boolean then
    raise exception 'Pas assez de stock : %', (select string_agg((x ->> 'nom') || coalesce(' · ' || (x ->> 'libelle'), '') || ' (il en reste ' || (x ->> 'stock') || ')', ', ')
                                                 from jsonb_array_elements(v_ch -> 'nouvelles') x where not (x ->> 'disponible')::boolean)
      using errcode = 'check_violation', hint = 'stock';
  end if;
  if (p_encaisser_attendu, p_rendre_attendu) is distinct from ((v_ch ->> 'a_encaisser_millimes')::bigint, (v_ch ->> 'a_rendre_millimes')::bigint) then
    return v_ch || jsonb_build_object('ok', true, 'enregistre', false, 'change', true);
  end if;
  if (v_ch ->> 'a_rendre_millimes')::bigint > 0 and (v_rendre_mode is null or v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun')) then
    raise exception 'Dites comment l''écart est rendu au client' using errcode = 'check_violation', hint = 'mode';
  end if;

  -- D'où part la nouvelle pièce : sur place, le lieu où l'on est ; sinon, comme une commande.
  if v_mode = 'retrait' then
    v_lieu := private.magasin_choisi(p_boutique_id, 'retrait', coalesce(nullif(v_remise ->> 'lieu', ''), case when v_c.mode_livraison = 'retrait' and not v_c.sur_place then v_c.lieu_id::text end));
  elsif v_mode = 'place' then
    v_lieu := coalesce(private.mon_lieu(p_boutique_id), private.lieu_du_comptoir(p_boutique_id, v_remise ->> 'lieu'), v_c.lieu_id);
  else
    v_lieu := coalesce(private.mon_lieu(p_boutique_id), private.lieu_du_comptoir(p_boutique_id, v_remise ->> 'lieu'));
  end if;
  if private.mon_lieu(p_boutique_id) is not null and v_lieu is distinct from private.mon_lieu(p_boutique_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Vous travaillez à {lieu} : l''échange se fait depuis ce lieu');
  end if;

  -- Ce qui revient, d'abord.
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, 0, 'echange', private.auteur()) returning id into v_remb;
  for r in select x from jsonb_array_elements(v_ch -> 'rendues') x loop
    v_mvt := null;
    if v_la and (r ->> 'remettre')::boolean then
      perform set_config('skanecom.lieu', case when v_mode = 'place' then coalesce(v_lieu::text, '') else '' end, true);
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + (r ->> 'quantite')::integer
       where boutique_id = p_boutique_id and id = (r ->> 'variante_id')::uuid returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, (r ->> 'variante_id')::uuid, (r ->> 'quantite')::integer, v_stock, 'retour_client', v_c.id,
              'Commande ' || v_c.numero || ' — échange : la pièce revient', private.auteur()) returning id into v_mvt;
      perform set_config('skanecom.lieu', coalesce(v_lieu_avant, ''), true);
    end if;
    insert into public.commande_retours (boutique_id, commande_id, ligne_id, variante_id, quantite, remis_en_stock, raison, note, auteur_id, remboursement_id, attendue, arrivee_le, mouvement_id)
    values (p_boutique_id, v_c.id, (r ->> 'ligne_id')::uuid, (r ->> 'variante_id')::uuid, (r ->> 'quantite')::integer, v_mvt is not null, p_raison, v_note,
            private.auteur(), v_remb, not v_la, case when v_la then now() end, v_mvt);
  end loop;

  -- La commande d'échange : confirmée d'emblée, ses lignes réservent le stock.
  insert into public.commandes (
    boutique_id, cle_idempotence, origine, canal, saisie_par, client_id, statut, mode_paiement, statut_paiement, mode_livraison, sur_place,
    contact_nom, contact_telephone, contact_email,
    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
    sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes, transporteur, facturation, lieu_id, confirmee_at,
    echange_de, echange_credit_millimes)
  select p_boutique_id, p_cle, 'manuelle', coalesce(v_c.canal, 'autre'), auth.uid(), v_c.client_id, 'confirmee', 'cod', 'en_attente',
         case when v_mode = 'envoi' then 'domicile' else 'retrait' end, v_mode = 'place',
         v_c.contact_nom, v_c.contact_telephone, v_c.contact_email,
         case when v_mode = 'envoi' then v_c.livraison_ligne1 end, case when v_mode = 'envoi' then v_c.livraison_ligne2 end,
         case when v_mode = 'envoi' then v_c.livraison_ville end, case when v_mode = 'envoi' then v_c.livraison_gouvernorat end,
         case when v_mode = 'envoi' then v_c.livraison_code_postal end, case when v_mode = 'envoi' then v_c.livraison_zone_nom end,
         (v_ch ->> 'sous_total_millimes')::bigint, (v_ch ->> 'frais_livraison_millimes')::bigint, (v_ch ->> 'remise_millimes')::bigint, (v_ch ->> 'a_encaisser_millimes')::bigint,
         case when v_mode = 'envoi' then nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '') end,
         v_c.facturation, v_lieu, now(), v_c.id,
         (v_ch ->> 'credit_millimes')::bigint - (v_ch ->> 'a_rendre_millimes')::bigint
  returning * into v_e;
  insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite, total_ligne_millimes)
  select p_boutique_id, v_e.id, (x ->> 'variante_id')::uuid, x ->> 'nom', x ->> 'libelle', x ->> 'sku', (x ->> 'prix_unitaire_millimes')::bigint,
         (x ->> 'quantite')::integer, (x ->> 'total_ligne_millimes')::bigint
    from jsonb_array_elements(v_ch -> 'nouvelles') x;
  update public.commande_remboursements set echange_id = v_e.id where boutique_id = p_boutique_id and id = v_remb;
  -- La pièce rendue peut servir une précommande, une fois l'échange servi.
  if v_la then
    perform private.servir_precommandes(p_boutique_id, (x ->> 'variante_id')::uuid) from jsonb_array_elements(v_ch -> 'rendues') x where (x ->> 'remettre')::boolean;
  end if;

  -- La nouvelle vaut moins : la différence est rendue, déduite du livré d'origine.
  if (v_ch ->> 'a_rendre_millimes')::bigint > 0 and v_rendre_mode <> 'aucun' then
    insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id, echange_id)
    values (p_boutique_id, v_c.id, (v_ch ->> 'a_rendre_millimes')::bigint, v_rendre_mode, private.auteur(), v_e.id) returning id into v_remb2;
    update public.commandes set rembourse_millimes = rembourse_millimes + (v_ch ->> 'a_rendre_millimes')::bigint where boutique_id = p_boutique_id and id = v_c.id;
    perform private.skanfact_avoir_client(v_c, v_remb2, (v_ch ->> 'a_rendre_millimes')::bigint, 'Échange contre un article moins cher');
  end if;

  -- Sur place : prête, remise et payée d'un geste, comme une vente au comptoir.
  if v_mode = 'place' then
    update public.commandes set statut = 'expediee' where boutique_id = p_boutique_id and id = v_e.id;
    update public.commandes set statut = 'livree', statut_paiement = 'paye' where boutique_id = p_boutique_id and id = v_e.id returning * into v_e;
  end if;

  v_quoi := private.pieces_en_clair(v_ch -> 'rendues') || ' contre ' || private.pieces_en_clair(v_ch -> 'nouvelles');
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Échange : ' || v_quoi || ' (commande ' || v_e.numero || ')' || coalesce(' : ' || v_note, ''), 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.echange', v_c.numero, null,
    jsonb_build_object('echange', v_e.numero, 'quoi', left(v_quoi, 400), 'raison', p_raison, 'remise', v_mode, 'piece_la', v_la,
                       'a_encaisser_millimes', v_ch -> 'a_encaisser_millimes', 'a_rendre_millimes', v_ch -> 'a_rendre_millimes', 'offert_millimes', v_ch -> 'offert_millimes'));
  return v_ch || jsonb_build_object('ok', true, 'enregistre', true, 'rejoue', false, 'numero', v_e.numero, 'sur_place', v_e.sur_place);
end;
$$;
comment on function public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint) is
  'Échange des pièces d''une commande livrée contre d''autres : le retour, une commande d''échange qui réserve la nouvelle pièce, et l''écart de prix. p_simuler : chiffré, rien n''est écrit.';
revoke execute on function public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint) from public, anon;
grant  execute on function public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Défaire
-- ---------------------------------------------------------------------
-- Le client reprend (ou garde) sa pièce, l'argent rendu revient : comme si l'échange n'avait pas eu lieu.
-- Rend pourquoi ce n'est plus possible ; null quand c'est fait. (Les deux commandes sont verrouillées par l'appelant.)
create function private.echange_efface(p_e public.commandes)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rt         record;
  v_stock    integer;
  v_rendu    bigint;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_lieu     text := current_setting('skanecom.lieu', true);
begin
  if exists (select 1 from public.commande_remboursements x join public.skanfact_envois s on s.boutique_id = x.boutique_id and s.remboursement_id = x.id and s.etat = 'fait'
              where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id) then
    return 'L''avoir de l''écart rendu est déjà parti chez SkanFact.';
  end if;
  if exists (select 1 from public.commande_remboursements x join public.commandes o on o.boutique_id = x.boutique_id and o.code_promo_id = x.code_promo_id and o.statut <> 'annulee'
              where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id) then
    return 'L''avoir donné au client a déjà servi.';
  end if;
  if exists (
    select 1 from (select t.variante_id, coalesce(sl.lieu_id, null) as lieu_id, sum(coalesce(sl.delta, t.quantite)) as q
                     from public.commande_retours t
                     join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_e.id
                     left join public.stock_mouvement_lieux sl on sl.boutique_id = t.boutique_id and sl.mouvement_id = t.mouvement_id
                    where t.boutique_id = p_e.boutique_id and t.remis_en_stock group by 1, 2) r
      join public.variantes v on v.boutique_id = p_e.boutique_id and v.id = r.variante_id
     where v.stock < r.q
        or (r.lieu_id is not null and coalesce((select s.quantite from public.stock_lieux s
                                                 where s.boutique_id = p_e.boutique_id and s.lieu_id = r.lieu_id and s.variante_id = r.variante_id), 0) < r.q)) then
    return 'La pièce rendue n''est plus en stock (vendue, réservée ou déplacée).';
  end if;

  for rt in
    select t.variante_id, sl.lieu_id, sum(coalesce(sl.delta, t.quantite))::integer as q, min(o.numero) as numero, t.commande_id
      from public.commande_retours t
      join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_e.id
      join public.commandes o on o.boutique_id = t.boutique_id and o.id = t.commande_id
      left join public.stock_mouvement_lieux sl on sl.boutique_id = t.boutique_id and sl.mouvement_id = t.mouvement_id
     where t.boutique_id = p_e.boutique_id and t.remis_en_stock
     group by t.variante_id, sl.lieu_id, t.commande_id order by t.variante_id
  loop
    perform set_config('skanecom.lieu', coalesce(rt.lieu_id::text, ''), true);
    perform set_config('skanecom.ecriture_stock', 'on', true);
    update public.variantes set stock = stock - rt.q where boutique_id = p_e.boutique_id and id = rt.variante_id returning stock into v_stock;
    perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_e.boutique_id, rt.variante_id, -rt.q, v_stock, 'retour_client', rt.commande_id,
            'Commande ' || rt.numero || ' — échange annulé : le client reprend sa pièce', private.auteur());
  end loop;
  perform set_config('skanecom.lieu', coalesce(v_lieu, ''), true);

  select coalesce(sum(x.montant_millimes), 0) into v_rendu from public.commande_remboursements x where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id;
  if v_rendu > 0 then
    update public.commandes c set rembourse_millimes = greatest(c.rembourse_millimes - v_rendu, 0) where c.boutique_id = p_e.boutique_id and c.id = p_e.echange_de;
  end if;
  delete from public.commande_remboursements x where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id;
  return null;
end;
$$;
revoke execute on function private.echange_efface(public.commandes) from public, anon, authenticated, service_role;

-- Annulé, ou refusé à la porte, alors que le client a toujours sa pièce : il n'y a rien à régler, l'échange se défait seul.
create function private.echange_suit_statut()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.statut not in ('annulee', 'refusee') or old.statut in ('annulee', 'refusee') then return new; end if;
  if not exists (select 1 from public.commande_remboursements x where x.boutique_id = new.boutique_id and x.echange_id = new.id) then return new; end if;
  if exists (select 1 from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = new.id
              where t.boutique_id = new.boutique_id and not t.attendue) then return new; end if;
  perform 1 from public.commandes o where o.boutique_id = new.boutique_id and o.id = new.echange_de for update;
  if private.echange_efface(new) is null then
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    select o.boutique_id, o.id, o.statut, o.statut,
           'Échange ' || case when new.statut = 'annulee' then 'annulé' else 'refusé à la livraison' end || ' (commande ' || new.numero || ') : le client garde sa pièce', private.auteur()
      from public.commandes o where o.boutique_id = new.boutique_id and o.id = new.echange_de;
  end if;
  return new;
end;
$$;
revoke execute on function private.echange_suit_statut() from public, anon, authenticated, service_role;
create trigger commandes_echange after update of statut on public.commandes
  for each row when (new.echange_de is not null) execute function private.echange_suit_statut();

create function public.gestion_annuler_echange(p_boutique_id uuid, p_numero text, p_suite text, p_montant bigint default 0, p_mode text default null, p_motif text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_e      public.commandes;
  v_c      public.commandes;
  v_ancien public.commande_remboursements;
  v_motif  text := coalesce(nullif(btrim(coalesce(p_motif, '')), ''), 'Échange annulé');
  v_raison text;
  v_neuf   uuid;
  v_max    bigint;
begin
  v_e := private.commande_a_gerer(p_boutique_id, p_numero, private.saisie_roles(), null);
  if v_e.echange_de is null then
    raise exception 'Cette commande n''est pas un échange' using errcode = 'check_violation', hint = 'echange';
  end if;
  if p_suite is null or p_suite not in ('comme_avant', 'rendre') then
    raise exception 'Dites ce que devient la pièce rendue' using errcode = 'check_violation', hint = 'suite';
  end if;
  if char_length(v_motif) > 300 then
    raise exception 'Motif trop long' using errcode = 'check_violation', hint = 'motif';
  end if;
  select * into v_c from public.commandes o where o.boutique_id = p_boutique_id and o.id = v_e.echange_de for update;
  -- Deux clics, ou un collègue plus rapide : c'est déjà fait.
  if v_e.statut in ('annulee', 'refusee')
     and not exists (select 1 from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.echange_id = v_e.id) then
    return jsonb_build_object('ok', true, 'deja', true, 'origine', v_c.numero);
  end if;
  if v_e.statut = 'expediee' then
    raise exception 'La nouvelle pièce est partie : dites d''abord si elle est livrée ou refusée' using errcode = 'check_violation', hint = 'partie';
  elsif v_e.statut = 'livree' and not (v_e.sur_place and v_e.livree_at > now() - interval '24 hours') then
    raise exception 'Le client a la nouvelle pièce : s''il la rapporte, enregistrez son retour' using errcode = 'check_violation', hint = 'livree';
  elsif v_e.statut = 'livree' and (exists (select 1 from public.commande_retours t where t.boutique_id = p_boutique_id and t.commande_id = v_e.id)
        or exists (select 1 from public.commandes s where s.boutique_id = p_boutique_id and s.echange_de = v_e.id and s.statut <> 'annulee')) then
    raise exception 'La nouvelle pièce est déjà revenue, ou échangée à son tour' using errcode = 'check_violation', hint = 'livree';
  end if;

  if v_e.statut not in ('annulee', 'refusee') then
    -- La nouvelle pièce revient en vente (…_reintegre_stock_commande) ; ce qui l'attendait chez SkanFact s'annule.
    update public.commandes set statut = 'annulee', motif_annulation = v_motif, statut_paiement = case when statut_paiement = 'paye' and mode_paiement = 'cod' then 'en_attente' else statut_paiement end
     where boutique_id = p_boutique_id and id = v_e.id returning * into v_e;
  end if;

  if p_suite = 'comme_avant' then
    if exists (select 1 from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.echange_id = v_e.id) then
      v_raison := private.echange_efface(v_e);
      if v_raison is not null then
        raise exception '% Gardez la pièce rendue et rendez l''argent.', v_raison using errcode = 'check_violation', hint = 'efface';
      end if;
      insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
      values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Échange annulé (commande ' || v_e.numero || ') : le client garde sa pièce, tout est revenu comme avant', 500), private.auteur());
    end if;
  else
    -- La pièce rendue reste à la boutique : l'échange devient un retour, et l'argent est rendu.
    if p_mode is null or p_mode not in ('especes', 'virement', 'avoir', 'aucun') or (p_mode = 'aucun') <> (coalesce(p_montant, 0) = 0) or p_montant < 0 then
      raise exception 'Dites combien vous rendez, et comment' using errcode = 'check_violation', hint = 'mode';
    end if;
    select * into v_c from public.commandes o where o.boutique_id = p_boutique_id and o.id = v_e.echange_de;
    v_max := v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes;
    if coalesce(p_montant, 0) > v_max then
      raise exception 'On ne rend pas plus que la commande : % au plus', private.montant_lisible(v_max) using errcode = 'check_violation', hint = 'montant';
    end if;
    if exists (select 1 from public.commande_retours t join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = v_e.id
                where t.boutique_id = p_boutique_id and t.attendue) then
      raise exception 'Le client a encore sa pièce : il n''y a rien à lui rendre' using errcode = 'check_violation', hint = 'suite';
    end if;
    select * into v_ancien from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.echange_id = v_e.id and x.mode = 'echange' for update;
    insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
    values (p_boutique_id, v_c.id, coalesce(p_montant, 0), p_mode, private.auteur()) returning id into v_neuf;
    update public.commande_retours t set remboursement_id = v_neuf where t.boutique_id = p_boutique_id and t.remboursement_id = v_ancien.id;
    delete from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = v_ancien.id;
    update public.commande_remboursements x set echange_id = null where x.boutique_id = p_boutique_id and x.echange_id = v_e.id;
    if p_montant > 0 then
      update public.commandes set rembourse_millimes = rembourse_millimes + p_montant where boutique_id = p_boutique_id and id = v_c.id;
      perform private.skanfact_avoir_client(v_c, v_neuf, p_montant, 'Articles rapportés par le client');
    end if;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Échange annulé (commande ' || v_e.numero || ') : la pièce rendue reste à la boutique'
            || case when p_montant > 0 then ', ' || private.montant_lisible(p_montant) || ' rendus ' || case p_mode when 'especes' then 'en espèces' when 'virement' then 'par virement' else 'en avoir' end else ', rien n''est rendu' end, 500), private.auteur());
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.echange_annule', v_c.numero, null,
    jsonb_build_object('echange', v_e.numero, 'suite', p_suite, 'rembourse_millimes', case when p_suite = 'rendre' then coalesce(p_montant, 0) else 0 end, 'motif', v_motif));
  return jsonb_build_object('ok', true, 'deja', false, 'origine', v_c.numero);
end;
$$;
comment on function public.gestion_annuler_echange(uuid, text, text, bigint, text, text) is
  'Annule un échange (le numéro de la commande d''échange). comme_avant : le client garde sa pièce, le stock et l''argent reviennent ; rendre : la pièce reste, l''argent est rendu.';
revoke execute on function public.gestion_annuler_echange(uuid, text, text, bigint, text, text) from public, anon;
grant  execute on function public.gestion_annuler_echange(uuid, text, text, bigint, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. La pièce que le livreur rapporte
-- ---------------------------------------------------------------------
create function public.gestion_piece_echange(p_boutique_id uuid, p_retour_id uuid, p_geste text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  rt         public.commande_retours;
  v_c        public.commandes;
  v_nom      text;
  v_stock    integer;
  v_mvt      uuid;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_lieu     text := current_setting('skanecom.lieu', true);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur,vendeur}');
  if p_geste is null or p_geste not in ('remettre', 'abimee', 'jamais') then
    raise exception 'Dites dans quel état la pièce est revenue' using errcode = 'check_violation', hint = 'geste';
  end if;
  select c.* into v_c from public.commandes c join public.commande_retours t on t.boutique_id = c.boutique_id and t.commande_id = c.id
   where t.boutique_id = p_boutique_id and t.id = p_retour_id for update of c;
  if not found then raise exception 'Pièce introuvable' using errcode = 'no_data_found', hint = 'ligne'; end if;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
  select * into rt from public.commande_retours t where t.boutique_id = p_boutique_id and t.id = p_retour_id for update;
  if not rt.attendue then return jsonb_build_object('ok', true, 'deja', true, 'numero', v_c.numero); end if;
  if p_geste = 'remettre' and rt.variante_id is null then
    raise exception 'Sa fiche a été supprimée : la pièce ne peut plus être remise en vente' using errcode = 'check_violation', hint = 'article';
  end if;
  select concat_ws(' · ', l.produit_nom, nullif(l.variante_libelle, '')) into v_nom from public.commande_lignes l where l.boutique_id = p_boutique_id and l.id = rt.ligne_id;
  if p_geste = 'remettre' then
    perform set_config('skanecom.lieu', coalesce(private.mon_lieu(p_boutique_id)::text, ''), true);
    perform set_config('skanecom.ecriture_stock', 'on', true);
    update public.variantes set stock = stock + rt.quantite where boutique_id = p_boutique_id and id = rt.variante_id returning stock into v_stock;
    perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
    insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_boutique_id, rt.variante_id, rt.quantite, v_stock, 'retour_client', v_c.id, 'Commande ' || v_c.numero || ' — échange : la pièce est revenue', private.auteur())
    returning id into v_mvt;
    perform set_config('skanecom.lieu', coalesce(v_lieu, ''), true);
  end if;
  update public.commande_retours t
     set attendue = false, remis_en_stock = v_mvt is not null, mouvement_id = v_mvt, arrivee_le = case when p_geste <> 'jamais' then now() end,
         note = case when p_geste = 'jamais' then left(concat_ws(' ; ', t.note, 'jamais revenue'), 300) when p_geste = 'abimee' then left(concat_ws(' ; ', t.note, 'revenue abîmée'), 300) else t.note end
   where t.boutique_id = p_boutique_id and t.id = rt.id;
  if v_mvt is not null then perform private.servir_precommandes(p_boutique_id, rt.variante_id); end if;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Pièce de l''échange ' || case p_geste when 'remettre' then 'revenue, remise en vente' when 'abimee' then 'revenue, pas remise en vente' else 'jamais revenue' end
          || ' : ' || rt.quantite || ' × ' || coalesce(v_nom, '?'), 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.piece_echange', v_c.numero, null, jsonb_build_object('geste', p_geste, 'quoi', v_nom, 'quantite', rt.quantite));
  return jsonb_build_object('ok', true, 'deja', false, 'numero', v_c.numero);
end;
$$;
comment on function public.gestion_piece_echange(uuid, uuid, text) is 'La pièce d''un échange que le livreur rapporte : remise en vente, revenue abîmée, ou jamais revenue.';
revoke execute on function public.gestion_piece_echange(uuid, uuid, text) from public, anon;
grant  execute on function public.gestion_piece_echange(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Le lire
-- ---------------------------------------------------------------------
-- Une commande d'échange, telle que les écrans la montrent.
create function private.echange_lu(p_e public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero', p_e.numero, 'statut', p_e.statut, 'mode_livraison', p_e.mode_livraison, 'sur_place', p_e.sur_place, 'cree_le', p_e.created_at,
    'origine', (select o.numero from public.commandes o where o.boutique_id = p_e.boutique_id and o.id = p_e.echange_de),
    'a_encaisser_millimes', p_e.total_millimes, 'credit_millimes', p_e.echange_credit_millimes, 'frais_livraison_millimes', p_e.frais_livraison_millimes,
    'offert_millimes', greatest(0, p_e.remise_millimes - p_e.echange_credit_millimes),
    'nouvelles', (select jsonb_agg(jsonb_build_object('nom', l.produit_nom, 'libelle', nullif(l.variante_libelle, ''), 'quantite', l.quantite, 'total_ligne_millimes', l.total_ligne_millimes) order by l.created_at, l.id)
                    from public.commande_lignes l where l.boutique_id = p_e.boutique_id and l.commande_id = p_e.id),
    'rendues', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nom', l.produit_nom, 'libelle', nullif(l.variante_libelle, ''), 'quantite', t.quantite,
                                   'attendue', t.attendue, 'remis_en_stock', t.remis_en_stock, 'en_catalogue', t.variante_id is not null, 'note', t.note) order by l.created_at, l.id)
                  from public.commande_retours t
                  join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_e.id
                  join public.commande_lignes l on l.boutique_id = t.boutique_id and l.id = t.ligne_id
                 where t.boutique_id = p_e.boutique_id), '[]'::jsonb),
    'rendu', (select jsonb_build_object('montant_millimes', x.montant_millimes, 'mode', x.mode, 'code', p.code)
                from public.commande_remboursements x left join public.codes_promo p on p.boutique_id = x.boutique_id and p.id = x.code_promo_id
               where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id and x.montant_millimes > 0 limit 1),
    -- Annulé ou refusé, la pièce rendue est restée : il faut encore dire ce qu'on en fait.
    'a_regler', p_e.statut in ('annulee', 'refusee') and exists (select 1 from public.commande_remboursements x where x.boutique_id = p_e.boutique_id and x.echange_id = p_e.id and x.mode = 'echange'),
    'annulable', case when p_e.statut in ('recue', 'confirmee') or (p_e.statut = 'livree' and p_e.sur_place and p_e.livree_at > now() - interval '24 hours'
                           and not exists (select 1 from public.commande_retours t where t.boutique_id = p_e.boutique_id and t.commande_id = p_e.id)
                           and not exists (select 1 from public.commandes s where s.boutique_id = p_e.boutique_id and s.echange_de = p_e.id and s.statut <> 'annulee')) then true else false end);
$$;
revoke execute on function private.echange_lu(public.commandes) from public, anon, authenticated, service_role;

create function public.gestion_echange(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then return null; end if;
  return jsonb_build_object(
    -- Cette commande EST un échange.
    'lui', case when v_c.echange_de is not null then private.echange_lu(v_c) end,
    -- Les échanges faits sur cette commande (un échange tout à fait annulé n'y est plus : l'historique le garde).
    'echanges', coalesce((select jsonb_agg(private.echange_lu(e) order by e.created_at) from public.commandes e
                           where e.boutique_id = p_boutique_id and e.echange_de = v_c.id
                             and exists (select 1 from public.commande_remboursements x where x.boutique_id = e.boutique_id and x.echange_id = e.id)), '[]'::jsonb),
    -- Ses lignes, reliées au catalogue : de quoi proposer d'abord les autres versions du même article.
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('ligne_id', l.id, 'variante_id', l.variante_id, 'produit_id', v.produit_id) order by l.created_at, l.id)
                          from public.commande_lignes l left join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
                         where l.boutique_id = p_boutique_id and l.commande_id = v_c.id), '[]'::jsonb),
    'peut_echanger', v_c.statut = 'livree' and private.est_membre(p_boutique_id, private.saisie_roles()),
    'direction', private.est_membre(p_boutique_id, '{proprietaire,admin}'),
    'envoi', v_c.livraison_ligne1 is not null and v_c.livraison_ville is not null and v_c.livraison_gouvernorat is not null,
    'retrait', private.retrait_propose(p_boutique_id) is not null,
    'magasins', case when private.retrait_propose(p_boutique_id) is not null then private.magasins_ouverts(p_boutique_id) end,
    'lieux', case when private.mon_lieu(p_boutique_id) is null then private.choix_lieux(p_boutique_id) end,
    'lieu', v_c.lieu_id);
end;
$$;
comment on function public.gestion_echange(uuid, text) is 'Les échanges d''une commande : ceux qu''on y a faits, celui qu''elle est, et comment on peut en faire un.';
revoke execute on function public.gestion_echange(uuid, text) from public, anon;
grant  execute on function public.gestion_echange(uuid, text) to authenticated;

-- Pour les listes, la préparation et les bordereaux : lesquelles sont des échanges, et la pièce à reprendre.
create function public.gestion_echanges(p_boutique_id uuid, p_numeros text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return coalesce((select jsonb_object_agg(e.numero, private.echange_lu(e)) from public.commandes e
                    where e.boutique_id = p_boutique_id and e.echange_de is not null and e.numero = any (coalesce(p_numeros, '{}')) and private.a_ma_portee(e.boutique_id, e.lieu_id)), '{}'::jsonb);
end;
$$;
comment on function public.gestion_echanges(uuid, text[]) is 'Parmi ces commandes, celles qui sont des échanges, par numéro.';
revoke execute on function public.gestion_echanges(uuid, text[]) from public, anon;
grant  execute on function public.gestion_echanges(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Les retours savent les échanges
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.gestion_retours_commande(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found', hint = 'commande';
  end if;
  return jsonb_build_object(
    'possible', v_c.statut = 'livree',
    'total_millimes', v_c.total_millimes,
    'rembourse_millimes', v_c.rembourse_millimes,
    -- Ce que valent ses articles pour le client : l'argent, plus les pièces qu'il a rendues contre (un échange).
    'valeur_millimes', v_c.total_millimes + v_c.echange_credit_millimes,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ligne_id', l.id, 'nom', l.produit_nom, 'libelle', l.variante_libelle, 'sku', l.sku, 'quantite', l.quantite,
               -- Le prix payé d'une pièce (remises de la ligne comprises) : ce que le formulaire propose de rendre.
               'prix_unitaire_millimes', case when l.quantite > 0 then round(l.total_ligne_millimes::numeric / l.quantite * private.part_payee(v_c))::bigint else 0 end,
               'retournees', coalesce((select sum(rt.quantite) from public.commande_retours rt where rt.boutique_id = l.boutique_id and rt.ligne_id = l.id), 0)::int,
               -- Une fiche supprimée depuis : la pièce peut revenir, pas être remise en vente.
               'en_catalogue', l.variante_id is not null)
             order by l.created_at, l.id)
        from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id), '[]'::jsonb),
    'retours', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', rt.quantite, 'remis_en_stock', rt.remis_en_stock,
               'raison', rt.raison, 'note', rt.note, 'le', rt.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = rt.auteur_id))
             -- Une pièce échangée : la commande qui porte celle donnée à la place, et si elle est revenue.
             || coalesce((select jsonb_build_object('echange', e.numero, 'attendue', rt.attendue)
                            from public.commande_remboursements x join public.commandes e on e.boutique_id = x.boutique_id and e.id = x.echange_id
                           where x.boutique_id = rt.boutique_id and x.id = rt.remboursement_id), '{}'::jsonb)
             order by rt.created_at)
        from public.commande_retours rt join public.commande_lignes l on l.id = rt.ligne_id
       where rt.boutique_id = p_boutique_id and rt.commande_id = v_c.id), '[]'::jsonb),
    'remboursements', coalesce((
      select jsonb_agg(jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at,
               'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = r.auteur_id))
             -- L'avoir : le code donné au client, sa fin, et ce qui en reste (seulement quand il y en a un).
             || coalesce((select jsonb_build_object('avoir', jsonb_build_object('code', p.code, 'fin', p.fin,
                                  'solde_millimes', private.avoir_solde(p.boutique_id, p.id)))
                           from public.codes_promo p where p.boutique_id = r.boutique_id and p.id = r.code_promo_id), '{}'::jsonb)
             || coalesce((select jsonb_build_object('echange', e.numero) from public.commandes e where e.boutique_id = r.boutique_id and e.id = r.echange_id), '{}'::jsonb)
             order by r.created_at)
        from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = v_c.id), '[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_retour_client(p_boutique_id uuid, p_numero text, p_lignes jsonb, p_raison text, p_note text DEFAULT NULL::text, p_rembourse_millimes bigint DEFAULT 0, p_mode text DEFAULT 'aucun'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c        public.commandes;
  e          jsonb;
  v_l        public.commande_lignes;
  v_q        integer;
  v_deja     integer;
  v_remettre boolean;
  v_stock    integer;
  v_pieces   integer := 0;
  v_remises  integer := 0;
  v_rendu    bigint := coalesce(p_rembourse_millimes, 0);
  v_mode     text := coalesce(nullif(btrim(p_mode), ''), case when coalesce(p_rembourse_millimes, 0) > 0 then null else 'aucun' end);
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_remb     uuid;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', 'livree');
  if p_raison is null or p_raison not in ('taille', 'defaut', 'erreur', 'avis', 'autre') then
    raise exception 'Dites pourquoi la pièce revient' using errcode = 'check_violation', hint = 'raison';
  end if;
  if length(coalesce(v_note, '')) > 300 then
    raise exception 'Note trop longue' using errcode = 'check_violation', hint = 'note';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;
  -- Ce qui est rendu : un montant pour les espèces, le virement, l'avoir ; rien pour un échange.
  if v_mode is null or v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun', 'deduit') then
    raise exception 'Dites comment le client est remboursé' using errcode = 'check_violation', hint = 'mode';
  end if;
  if v_rendu < 0 then
    raise exception 'Le montant rendu est invalide' using errcode = 'check_violation', hint = 'montant';
  end if;
  -- Il règle plus tard : on déduit d'abord de ce qu'il doit ; on ne rend que de l'argent reçu.
  if v_mode = 'deduit' and (v_c.mode_paiement <> 'echeance' or v_rendu > v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes) then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %',
      private.montant_lisible(case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end)
      using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then
    raise exception 'Il n''a encore rien réglé : déduisez-le de ce qu''il doit' using errcode = 'check_violation', hint = 'mode';
  end if;
  if v_mode in ('especes', 'virement', 'avoir', 'deduit') and v_rendu = 0 then
    raise exception 'Indiquez le montant rendu au client' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_mode in ('echange', 'aucun') then v_rendu := 0; end if;
  -- (une pièce reçue en échange vaut ce que le client avait rendu contre elle)
  if v_rendu > v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes then
    raise exception 'On ne rend pas plus que la commande : % TND au plus',
      to_char((v_c.total_millimes + v_c.echange_credit_millimes - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')
      using errcode = 'check_violation', hint = 'montant';
  end if;

  -- Ce qui est rendu, d'abord : les pièces de ce retour s'y rattachent (l'avoir SkanFact les reprend).
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_mode, private.auteur())
  returning id into v_remb;

  for e in select x from jsonb_array_elements(p_lignes) x loop
    v_q := (e ->> 'quantite')::integer;
    if v_q is null or v_q <= 0 then continue; end if;
    select * into v_l from public.commande_lignes l
     where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.id = (e ->> 'ligne_id')::uuid for update;
    if not found then
      raise exception 'Cette ligne n''est pas dans la commande' using errcode = 'no_data_found', hint = 'ligne';
    end if;
    select coalesce(sum(rt.quantite), 0) into v_deja from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.ligne_id = v_l.id;
    if v_q > v_l.quantite - v_deja then
      raise exception '« % » : % pièce(s) au plus peu(ven)t encore revenir', v_l.produit_nom, v_l.quantite - v_deja
        using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_remettre := coalesce((e ->> 'remettre')::boolean, false) and v_l.variante_id is not null;

    insert into public.commande_retours (boutique_id, commande_id, ligne_id, variante_id, quantite, remis_en_stock, raison, note, auteur_id, remboursement_id)
    values (p_boutique_id, v_c.id, v_l.id, v_l.variante_id, v_q, v_remettre, p_raison, v_note, private.auteur(), v_remb);
    v_pieces := v_pieces + v_q;

    if v_remettre then
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_q
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_q, v_stock, 'retour_client', v_c.id,
              'Commande ' || v_c.numero || ' — retour du client' || coalesce(' : ' || v_note, ''), private.auteur());
      perform private.servir_precommandes(p_boutique_id, v_l.variante_id);
      v_remises := v_remises + v_q;
    end if;
  end loop;

  if v_pieces = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;

  -- Ce qui est rendu : déduit du livré de la commande.
  if v_rendu > 0 then
    update public.commandes set rembourse_millimes = rembourse_millimes + v_rendu
     where boutique_id = p_boutique_id and id = v_c.id;
  end if;

  -- L'avoir chez SkanFact (revue de Luna, doc. 6, S2) : de l'argent rendu sur une
  -- commande facturée part en avoir, les pièces rendues et le remboursement.
  -- Un échange, ou rien de rendu : la vente tient, pas d'avoir.
  if v_rendu > 0 then
    perform private.skanfact_avoir_client(v_c, v_remb, v_rendu, 'Articles rapportés par le client');
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,
    jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode));
  return jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode);
end;
$function$;

CREATE OR REPLACE FUNCTION private.retour_a_annuler(p_boutique_id uuid, p_commande commandes)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r        public.commande_remboursements;
  v_pieces integer;
  v_remises integer;
  v_raison text;
begin
  select * into r from public.commande_remboursements x
   where x.boutique_id = p_boutique_id and x.commande_id = p_commande.id
   order by x.created_at desc, x.id desc limit 1;
  if r.id is null then
    return jsonb_build_object('possible', false);
  end if;
  -- Un échange s'annule d'un bloc, avec la commande qui porte la nouvelle pièce (gestion_annuler_echange).
  if r.echange_id is not null then
    return jsonb_build_object('possible', false);
  end if;
  select coalesce(sum(rt.quantite), 0)::int, coalesce(sum(rt.quantite) filter (where rt.remis_en_stock), 0)::int
    into v_pieces, v_remises
    from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.remboursement_id = r.id;
  -- (un retour d'avant le rattachement des pièces : on ne sait pas les retrouver)
  if v_pieces = 0 then
    return jsonb_build_object('possible', false);
  end if;

  if r.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce retour.';
  elsif p_commande.statut <> 'livree' then
    v_raison := 'La commande n''est plus livrée.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.remboursement_id = r.id and s.etat = 'fait') then
    v_raison := 'Son avoir est déjà parti chez SkanFact.';
  elsif r.code_promo_id is not null and exists (
          select 1 from public.commandes o
           where o.boutique_id = p_boutique_id and o.code_promo_id = r.code_promo_id and o.statut <> 'annulee') then
    v_raison := 'Le code d''avoir donné au client a déjà servi à une commande.';
  elsif exists (
    -- Les pièces remises en vente : toujours là, au lieu où elles étaient revenues.
    with revenues as (
      select m.variante_id, ml.lieu_id, sum(coalesce(ml.delta, m.delta))::int as q
        from public.stock_mouvements m
        left join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
       where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id and m.motif = 'retour_client'
         and m.delta > 0 and m.created_at >= r.created_at
       group by m.variante_id, ml.lieu_id
    )
    select 1 from revenues v
      join public.variantes va on va.boutique_id = p_boutique_id and va.id = v.variante_id
     where va.stock < (select sum(w.q) from revenues w where w.variante_id = v.variante_id)
        or (v.lieu_id is not null and coalesce((select s.quantite from public.stock_lieux s
                                                 where s.boutique_id = p_boutique_id and s.lieu_id = v.lieu_id and s.variante_id = v.variante_id), 0) < v.q)
  ) then
    v_raison := 'Les pièces remises en vente ne sont plus toutes en stock (vendues, réservées ou déplacées).';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison, 'id', r.id, 'le', r.created_at,
    'jusqu_a', r.created_at + interval '24 hours', 'pieces', v_pieces, 'remises', v_remises,
    'rendu_millimes', r.montant_millimes, 'mode', r.mode, 'auteur', r.auteur_id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.geste_a_defaire(p_boutique_id uuid, p_commande commandes)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e        public.commande_evenements;
  v_raison text;
begin
  select * into e from public.commande_evenements ev
   where ev.boutique_id = p_boutique_id and ev.commande_id = p_commande.id
     -- (une modification, une note, un retour annulé : X → X, pas un geste à défaire ni qui le cache)
     and ev.statut_avant is distinct from ev.statut_apres
   -- À la même heure (deux gestes d'une même transaction), celui qui a mené au statut actuel.
   order by ev.created_at desc, (ev.statut_apres = p_commande.statut) desc, ev.id desc limit 1;
  if e.id is null or e.statut_avant is null or e.statut_apres is distinct from p_commande.statut
     or not ((e.statut_avant::text, e.statut_apres::text) in
             (('recue', 'confirmee'), ('a_arbitrer', 'confirmee'), ('confirmee', 'expediee'), ('expediee', 'livree'), ('expediee', 'refusee'))) then
    return jsonb_build_object('possible', false);
  end if;

  -- Refusé à la porte, un échange s'est défait : le client garde sa pièce. Il n'y a plus d'échange à remettre en route.
  if p_commande.echange_de is not null and e.statut_apres = 'refusee' and not exists (
       select 1 from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.echange_id = p_commande.id) then
    v_raison := 'L''échange s''est défait avec ce refus : enregistrez-en un nouveau sur la commande d''origine.';
  elsif e.created_at < now() - interval '24 hours' then
    v_raison := 'Plus de 24 heures sont passées depuis ce geste.';
  elsif exists (select 1 from public.versement_commandes vc
                  join public.versements v on v.boutique_id = vc.boutique_id and v.id = vc.versement_id
                 where vc.boutique_id = p_boutique_id and vc.commande_id = p_commande.id and v.annule_le is null) then
    v_raison := 'Elle est rapprochée d''un versement du livreur : annulez d''abord ce versement.';
  elsif exists (select 1 from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id)
     or exists (select 1 from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id) then
    v_raison := 'Un retour du client est enregistré sur cette commande.';
  elsif exists (select 1 from public.skanfact_envois s
                 where s.boutique_id = p_boutique_id and s.commande_id = p_commande.id and s.etat = 'fait' and s.cree_le >= e.created_at) then
    v_raison := 'SkanFact a déjà reçu ce que ce geste a envoyé (facture, paiement ou avoir).';
  elsif p_commande.colis_perdu_le is not null and p_commande.colis_perdu_le >= e.created_at then
    v_raison := 'Le colis a été déclaré perdu depuis.';
  -- Confirmée, puis son colis créé chez le transporteur (gestion_noter_colis) : il ne se crée qu'à cette étape.
  elsif e.statut_apres = 'confirmee' and p_commande.colis_reference is not null then
    v_raison := 'Son colis est déjà créé chez le transporteur.';
  elsif e.statut_apres = 'livree' and exists (
          select 1 from public.fidelite_bons b
            join public.commandes k on k.boutique_id = b.boutique_id and k.code_promo_id = b.code_promo_id
           where b.boutique_id = p_boutique_id and b.client_id = p_commande.client_id and b.cree_le >= e.created_at) then
    v_raison := 'Le bon de fidélité gagné par cette livraison a déjà servi.';
  elsif e.statut_apres = 'refusee' and exists (
          select 1 from (select m.variante_id, sum(m.delta) as q from public.stock_mouvements m
                          where m.boutique_id = p_boutique_id and m.commande_id = p_commande.id
                            and m.motif = 'retour_refus' and m.created_at >= e.created_at group by m.variante_id) r
            join public.variantes v on v.boutique_id = p_boutique_id and v.id = r.variante_id
           where v.stock < r.q) then
    v_raison := 'Des pièces revenues avec ce refus sont déjà revendues.';
  end if;

  return jsonb_build_object('possible', v_raison is null, 'raison', v_raison,
    'de', e.statut_apres, 'vers', e.statut_avant, 'le', e.created_at,
    'jusqu_a', e.created_at + interval '24 hours', 'auteur', e.auteur_id);
end;
$function$;

-- ---------------------------------------------------------------------
-- 9. Une commande d'échange ne se modifie pas comme une vente
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.gestion_commande_modifiable(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c public.commandes;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    return jsonb_build_object('ok', false, 'raison', 'role');
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then return jsonb_build_object('ok', false, 'raison', 'partie'); end if;
  if v_c.echange_de is not null then return jsonb_build_object('ok', false, 'raison', 'echange'); end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
  if v_c.code_promo_id is not null then return jsonb_build_object('ok', false, 'raison', 'code_promo'); end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.precommande) then
    return jsonb_build_object('ok', false, 'raison', 'precommande');
  end if;
  return jsonb_build_object('ok', true, 'lignes', coalesce((
    select jsonb_agg(jsonb_build_object(
      'variante_id', l.variante_id, 'produit', l.produit_nom, 'quantite', l.quantite,
      'choix', (select coalesce(jsonb_agg(jsonb_build_object(
                  'variante_id', v.id,
                  'libelle', coalesce(nullif(private.libelle_variante(p_boutique_id, v.produit_id, v.options), ''), 'Modèle unique'),
                  'disponible', v.stock + coalesce((select sum(l2.quantite) from public.commande_lignes l2
                                                     where l2.boutique_id = p_boutique_id and l2.commande_id = v_c.id and l2.variante_id = v.id), 0),
                  'prix_millimes', v.prix_millimes) order by v.position, v.created_at), '[]'::jsonb)
                  from public.variantes v
                  join public.variantes vl on vl.boutique_id = p_boutique_id and vl.id = l.variante_id
                 where v.boutique_id = p_boutique_id and v.produit_id = vl.produit_id and (v.actif or v.id = l.variante_id)))
      order by l.created_at)
      from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null), '[]'::jsonb));
end;
$function$;

-- ---------------------------------------------------------------------
-- 10. SkanFact : pas de facture à zéro, et l'avoir partagé
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.skanfact_suivre_commande()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c       plateforme.skanfact_connexions;
  v_facture public.skanfact_envois;
begin
  if tg_op = 'UPDATE' and new.statut = old.statut then
    return new;
  end if;
  select * into v_c from plateforme.skanfact_connexions c where c.boutique_id = new.boutique_id;
  if not found or not private.skanfact_actif(new.boutique_id) then
    return new;
  end if;
  select * into v_facture from public.skanfact_envois e
   where e.boutique_id = new.boutique_id and e.commande_id = new.id and e.genre = 'facture' and e.etat <> 'annule';
  -- Facturée dans une autre entreprise (la boutique a changé de SkanFact) : son histoire reste là-bas.
  if v_facture.id is not null and v_facture.entreprise <> v_c.entreprise then
    return new;
  end if;

  -- Un échange sans écart de prix : la vente d'origine tient, il n'y a rien à facturer.
  if new.echange_de is not null and new.total_millimes = 0 and v_facture.id is null then
    return new;
  end if;

  if new.statut = 'confirmee' and v_c.moment = 'confirmation' then
    perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
  elsif new.statut = 'livree' then
    if v_facture.id is null then
      -- Facturée à la livraison (ou pas encore facturée) : la facture porte l'encaissement.
      perform private.skanfact_mettre(new.boutique_id, new.id, 'facture', new.numero);
      if new.regle_millimes > 0 then perform private.skanfact_reglements(new.boutique_id, new.id); end if;
    elsif new.statut_paiement = 'paye' and new.mode_paiement = 'cod' then
      perform private.skanfact_mettre(new.boutique_id, new.id, 'paiement', 'livraison');
    end if;
  elsif new.statut in ('refusee', 'annulee') and v_facture.id is not null then
    if v_facture.etat = 'refuse' or (v_facture.etat = 'a_envoyer' and v_facture.essais = 0) then
      -- Jamais facturée chez SkanFact (un refus n'émet rien) : rien à défaire.
      update public.skanfact_envois e set etat = 'annule', erreur = null where e.id = v_facture.id;
    else
      perform private.skanfact_mettre(new.boutique_id, new.id, 'retour', case when new.statut = 'refusee' then 'refus' else 'annulation' end,
        null, case when new.statut = 'refusee' then 'Commande refusée à la livraison' else 'Commande annulée' end);
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_skanfact_facturer(p_boutique_id uuid, p_numero text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_k public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}');
  select * into v_k from public.commandes k where k.boutique_id = p_boutique_id and k.numero = p_numero and private.a_ma_portee(k.boutique_id, k.lieu_id);
  if not found or v_k.statut not in ('confirmee', 'expediee', 'livree') then
    raise exception 'Seule une commande confirmée, expédiée ou livrée se facture' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_k.echange_de is not null and v_k.total_millimes = 0 then
    raise exception 'Un échange sans écart de prix ne se facture pas : la facture d''origine tient' using errcode = 'check_violation', hint = 'echange';
  end if;
  if not exists (select 1 from plateforme.skanfact_connexions c where c.boutique_id = p_boutique_id and c.etat = 'connectee')
     or not private.skanfact_actif(p_boutique_id) then
    raise exception 'La boutique n''est pas connectée à SkanFact' using errcode = 'check_violation', hint = 'connexion';
  end if;
  update public.skanfact_envois e
     set etat = 'a_envoyer', essais = 0, prochain_essai = now(), corps = null, erreur = null,
         entreprise = (select c.entreprise from plateforme.skanfact_connexions c where c.boutique_id = p_boutique_id)
   where e.boutique_id = p_boutique_id and e.commande_id = v_k.id and e.genre = 'facture' and e.etat = 'annule';
  perform private.skanfact_mettre(p_boutique_id, v_k.id, 'facture', v_k.numero);
  perform private.skanfact_reglements(p_boutique_id, v_k.id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.skanfact_file(p_boutique_id uuid, p_numero text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'connexion', jsonb_build_object('entreprise', c.entreprise, 'cle_chiffree', c.cle_chiffree, 'tva_produits', c.tva_produits,
                                    'tva_livraison', c.tva_livraison),
    'jour', (now() at time zone 'Africa/Tunis')::date,
    'envois', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'genre', e.genre, 'cle', e.cle, 'corps', e.corps, 'essais', e.essais, 'motif', e.motif,
        'facture', (select jsonb_build_object('etat', f.etat, 'corps', f.corps) from public.skanfact_envois f
                     where f.boutique_id = e.boutique_id and f.commande_id = e.commande_id and f.genre = 'facture' and f.etat <> 'annule'),
        -- Un paiement à part (B3) : la facture ne le porte pas.
        'paiement_a_part', exists (select 1 from public.skanfact_envois p where p.boutique_id = e.boutique_id and p.commande_id = e.commande_id
                                    and p.genre = 'paiement' and p.etat <> 'annule'),
        -- Un règlement reçu à échéance : son moyen, son montant, sa date, le numéro du chèque ou du virement.
        'reglement', (select jsonb_build_object('moyen', r.moyen, 'montant', rc.montant_millimes, 'recu_le', r.recu_le, 'reference', r.reference)
                        from public.reglements r
                        join public.reglement_commandes rc on rc.boutique_id = r.boutique_id and rc.reglement_id = r.id and rc.commande_id = e.commande_id
                       where e.genre = 'paiement' and r.boutique_id = e.boutique_id and 'reglement-' || r.id::text = e.cle),
        'commande', jsonb_build_object(
          'id', k.id, 'numero', k.numero, 'statut', k.statut, 'mode_paiement', k.mode_paiement, 'reglement_moyen', k.reglement_moyen, 'statut_paiement', k.statut_paiement,
          'client_id', k.client_id, 'nom', k.contact_nom, 'telephone', k.contact_telephone, 'email', k.contact_email,
          'adresse', case when k.facturation -> 'adresse' is not null and jsonb_typeof(k.facturation -> 'adresse') = 'object'
                       then concat_ws(', ', k.facturation #>> '{adresse,ligne1}', k.facturation #>> '{adresse,code_postal}', k.facturation #>> '{adresse,ville}')
                       else concat_ws(', ', k.livraison_ligne1, k.livraison_ligne2, k.livraison_code_postal, k.livraison_ville, k.livraison_gouvernorat) end,
          'matricule', coalesce(k.facturation ->> 'matricule_fiscal',
                                (select cp.matricule_fiscal from public.comptes_pro cp
                                  where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide'),
                                (select cl.matricule_fiscal from public.clients cl where cl.boutique_id = k.boutique_id and cl.id = k.client_id)),
          'raison_sociale', coalesce(k.facturation ->> 'raison_sociale',
                                     (select cp.raison_sociale from public.comptes_pro cp
                                       where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide'),
                                     (select cl.raison_sociale from public.clients cl where cl.boutique_id = k.boutique_id and cl.id = k.client_id)),
          'frais', k.frais_livraison_millimes, 'remise', k.remise_millimes, 'total', k.total_millimes,
          -- Un échange : la facture ne porte que l'écart, et le dit sur ses lignes.
          'echange_de', (select o.numero from public.commandes o where o.boutique_id = k.boutique_id and o.id = k.echange_de)),
        'lignes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'designation', concat_ws(' — ', l.produit_nom, nullif(btrim(l.variante_libelle), '')),
                                                                'code', nullif(btrim(l.sku), ''), 'quantite', l.quantite,
                                                                'prix', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes,
                                                                'tva', private.tva_ligne(l.boutique_id, l.tva, l.variante_id, private.tva_defaut(p_boutique_id))::text)
                                              order by l.created_at, l.produit_nom, l.variante_libelle, l.id)
                              from public.commande_lignes l where l.boutique_id = k.boutique_id and l.commande_id = k.id), '[]'::jsonb),
        'sav_ligne', (select s.ligne_id from public.sav_demandes s where s.id = e.sav_id),
        -- Un retour du client après la livraison : ce qui a été rendu, et les pièces.
        'retour_client', (select jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,
                                   'lignes', coalesce((select jsonb_agg(jsonb_build_object('ligne_id', rt.ligne_id, 'quantite', rt.quantite) order by rt.created_at, rt.id)
                                                         from public.commande_retours rt
                                                        where rt.boutique_id = r.boutique_id and rt.remboursement_id = r.id
                                                           -- Une pièce reçue en échange n'est pas sur la facture d'origine ; un avoir partagé n'est pas le prix d'une pièce.
                                                           and rt.commande_id = e.commande_id and e.montant_millimes is null), '[]'::jsonb))
                            from public.commande_remboursements r
                           where r.boutique_id = e.boutique_id and r.id = e.remboursement_id))
      order by e.cree_le, case e.genre when 'facture' then 0 when 'paiement' then 1 else 2 end, e.id)
      from public.skanfact_envois e join public.commandes k on k.boutique_id = e.boutique_id and k.id = e.commande_id
     where e.boutique_id = p_boutique_id and e.etat = 'a_envoyer' and e.entreprise = c.entreprise
       and e.prochain_essai <= now() and (p_numero is null or k.numero = p_numero)), '[]'::jsonb))
  from plateforme.skanfact_connexions c
  where c.boutique_id = p_boutique_id and c.etat = 'connectee' and c.tva_produits is not null and c.tva_livraison is not null
    and private.skanfact_actif(p_boutique_id);
$function$;

-- ---------------------------------------------------------------------
-- 11. Les chiffres : l'argent compte, l'échange n'est pas une vente de plus
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.compte_client()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.client_id is null or (tg_op = 'INSERT' and new.echange_de is not null) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    update public.clients set nb_commandes = nb_commandes + 1
     where boutique_id = new.boutique_id and id = new.client_id;
  elsif new.statut = 'refusee' and old.statut is distinct from 'refusee'
        and new.refus_origine in ('client', 'injoignable') then
    update public.clients set nb_refus = nb_refus + 1
     where boutique_id = new.boutique_id and id = new.client_id;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_tableau_de_bord(p_boutique_id uuid, p_jours integer DEFAULT 30, p_lieu uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jours   integer := case when p_jours in (7, 30, 90) then p_jours else 30 end;
  v_aujourd date := (now() at time zone 'Africa/Tunis')::date;
  v_debut   timestamptz := ((v_aujourd - (v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
  v_avant   timestamptz := ((v_aujourd - (2 * v_jours - 1)) :: timestamp) at time zone 'Africa/Tunis';
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');

  return (
    with periode as (
      select c.*, case when c.created_at >= v_debut then 'courante' else 'precedente' end as tranche
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.created_at >= v_avant and c.statut <> 'a_arbitrer' and (p_lieu is null or c.lieu_id = p_lieu)
    ), chiffres as (
      select p.tranche,
             -- Un échange n'est pas une vente de plus : il ne se compte pas, son écart de prix, si (…_echange_contre).
             count(*) filter (where p.echange_de is null) as recues,
             count(*) filter (where p.echange_de is null and p.confirmee_at is not null)              as confirmees,
             -- Confirmées à l'instant même où elles sont nées (confirmation automatique, saisie
             -- confirmée avec le client) : elles ne disent rien de la vitesse de l'équipe.
             count(*) filter (where p.echange_de is null and p.confirmee_at = p.created_at)           as d_emblee,
             count(*) filter (where p.echange_de is null and p.statut = 'livree')                     as livrees,
             -- Un colis livré : pas une vente remise au comptoir (rien n'a pu y être refusé).
             count(*) filter (where p.echange_de is null and p.statut = 'livree' and not p.sur_place) as livres_colis,
             count(*) filter (where p.echange_de is null and p.statut = 'refusee')                    as refusees,
             count(*) filter (where p.echange_de is null and p.statut = 'annulee')                    as annulees,
             count(*) filter (where p.echange_de is null and p.statut in ('recue', 'confirmee', 'expediee')) as en_cours,
             count(*) filter (where p.echange_de is null and p.statut = 'recue')                      as a_confirmer,
             coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0)  as encaisse,
             coalesce(sum(p.total_millimes) filter (where p.statut = 'refusee'), 0) as perdu,
             coalesce(round(avg(p.total_millimes) filter (where p.echange_de is null and p.statut <> 'annulee')), 0) as panier_moyen,
             percentile_cont(0.5) within group (order by extract(epoch from p.confirmee_at - p.created_at) / 60)
               filter (where p.confirmee_at is not null and p.confirmee_at <> p.created_at) as confirmation_minutes
        from periode p group by p.tranche
    ), synthese as (
      select c.tranche, jsonb_build_object(
               'recues', c.recues, 'confirmees', c.confirmees, 'livrees', c.livrees, 'refusees', c.refusees,
               'annulees', c.annulees, 'en_cours', c.en_cours, 'a_confirmer', c.a_confirmer,
               'encaisse_millimes', c.encaisse, 'perdu_millimes', c.perdu, 'panier_moyen_millimes', c.panier_moyen,
               -- Confirmées parmi les commandes tranchées (confirmées, ou annulées sans l'être).
               'taux_confirmation', case when c.recues - c.a_confirmer - c.d_emblee > 0
                                         then round((c.confirmees - c.d_emblee)::numeric / (c.recues - c.a_confirmer - c.d_emblee), 3) end,
               -- Refusées parmi les colis arrivés au bout (livrés ou refusés).
               'taux_refus', case when c.livres_colis + c.refusees > 0 then round(c.refusees::numeric / (c.livres_colis + c.refusees), 3) end,
               'confirmation_minutes', round(c.confirmation_minutes::numeric)) as j
        from chiffres c
    )
    select jsonb_build_object(
      'jours', v_jours,
      -- Le livré de la période, ventilé : reçu, chez les livreurs, retenu par eux, remboursé (…_argent_vrai).
      'argent', private.argent_livre(p_boutique_id, v_debut, null, p_lieu),
      'lieux', private.choix_lieux(p_boutique_id),
      -- Les lieux côte à côte : seulement vus de toute la boutique, et s'il y en a deux.
      'par_lieu', case when p_lieu is null and private.choix_lieux(p_boutique_id) is not null then (
        select jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom, 'recues', n.recues, 'livrees', n.livrees,
                                            'retraits', n.retraits, 'comptoir', n.comptoir, 'encaisse_millimes', n.encaisse) order by x.position, x.created_at)
          from public.lieux_stock x
          cross join lateral (
            select count(*) filter (where p.echange_de is null) as recues, count(*) filter (where p.echange_de is null and p.statut = 'livree') as livrees,
                   count(*) filter (where p.echange_de is null and p.mode_livraison = 'retrait' and not p.sur_place) as retraits,
                   count(*) filter (where p.echange_de is null and p.sur_place) as comptoir,
                   coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as encaisse
              from periode p where p.tranche = 'courante' and p.lieu_id = x.id) n
         where x.boutique_id = p_boutique_id) end,
      'du', v_aujourd - (v_jours - 1),
      'au', v_aujourd,
      'courante', coalesce((select s.j from synthese s where s.tranche = 'courante'), '{}'::jsonb),
      'precedente', coalesce((select s.j from synthese s where s.tranche = 'precedente'), '{}'::jsonb),
      'par_jour', (
        select jsonb_agg(jsonb_build_object(
                 'jour', d.jour,
                 'recues', (select count(*) from periode p where p.tranche = 'courante' and p.echange_de is null and (p.created_at at time zone 'Africa/Tunis')::date = d.jour),
                 'livrees', (select count(*) from periode p where p.tranche = 'courante' and p.echange_de is null and p.statut = 'livree'
                                and (p.created_at at time zone 'Africa/Tunis')::date = d.jour))
               order by d.jour)
          from (select gs::date as jour
                  from generate_series((v_aujourd - (v_jours - 1))::timestamp, v_aujourd::timestamp, interval '1 day') gs) d),
      'refus_origines', coalesce((
        select jsonb_agg(jsonb_build_object('origine', x.origine, 'refus', x.n) order by x.n desc, x.origine)
          from (select p.refus_origine::text as origine, count(*) as n from periode p
                 where p.tranche = 'courante' and p.echange_de is null and p.statut = 'refusee' group by 1) x), '[]'::jsonb),
      'gouvernorats', coalesce((
        select jsonb_agg(jsonb_build_object('code', x.code, 'nom', x.nom, 'arrivees', x.arrivees, 'refusees', x.refusees,
                                            'taux_refus', round(x.refusees::numeric / x.arrivees, 3))
                         order by x.refusees desc, x.arrivees desc, x.nom)
          from (select p.livraison_gouvernorat as code, coalesce(g.nom_fr, p.livraison_gouvernorat) as nom,
                       count(*) as arrivees, count(*) filter (where p.statut = 'refusee') as refusees
                  from periode p left join public.gouvernorats g on g.code = p.livraison_gouvernorat
                 where p.tranche = 'courante' and p.echange_de is null and p.statut in ('livree', 'refusee') and p.mode_livraison = 'domicile'
                 group by 1, 2 order by 4 desc, 3 desc limit 6) x), '[]'::jsonb),
      -- D'où viennent les commandes : la vitrine, ou le canal de celles que l'équipe saisit.
      'canaux', coalesce((
        select jsonb_agg(jsonb_build_object('canal', x.canal, 'commandes', x.n, 'livrees', x.l, 'encaisse_millimes', x.e)
                         order by x.n desc, x.e desc, x.canal)
          -- L'écart d'un échange revient au canal de la vente d'origine.
          from (select case when coalesce(o.origine, p.origine) = 'manuelle' then coalesce(o.canal, p.canal) else coalesce(o.origine, p.origine)::text end as canal,
                       count(*) filter (where p.echange_de is null) as n, count(*) filter (where p.echange_de is null and p.statut = 'livree') as l,
                       coalesce(sum(p.total_millimes - p.rembourse_millimes) filter (where p.statut = 'livree'), 0) as e
                  from periode p left join public.commandes o on o.boutique_id = p.boutique_id and o.id = p.echange_de
                 where p.tranche = 'courante' group by 1) x), '[]'::jsonb),
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object('produit', x.produit, 'quantite', x.q, 'montant_millimes', x.m) order by x.q desc, x.produit)
          -- Les pièces rapportées par le client (retour après livraison) ne sont plus vendues.
          from (select l.produit_nom as produit, sum(l.quantite - coalesce(rt.q, 0)) as q,
                       sum(case when l.quantite > 0 then round(l.total_ligne_millimes::numeric * (l.quantite - coalesce(rt.q, 0)) / l.quantite) else 0 end)::bigint as m
                  from periode p join public.commande_lignes l on l.boutique_id = p.boutique_id and l.commande_id = p.id
                  left join lateral (select sum(r.quantite)::int as q from public.commande_retours r
                                      where r.boutique_id = l.boutique_id and r.ligne_id = l.id) rt on true
                 where p.tranche = 'courante' and p.statut = 'livree'
                 group by 1 having sum(l.quantite - coalesce(rt.q, 0)) > 0 order by 2 desc, 1 limit 5) x), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_chiffres_periode(p_boutique_id uuid, p_du date, p_au date, p_lieu uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_debut timestamptz;
  v_fin   timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');
  select b.v_debut, b.v_fin into v_debut, v_fin from private.bornes_periode(p_du, p_au) b;
  return (
    select jsonb_build_object(
      'du', p_du, 'au', p_au, 'jours', p_au - p_du + 1,
      -- Un échange n'est pas une vente de plus : son écart de prix compte, lui non (…_echange_contre).
      'recues',     count(*) filter (where c.echange_de is null),
      'livrees',    count(*) filter (where c.echange_de is null and c.statut = 'livree'),
      'refusees',   count(*) filter (where c.echange_de is null and c.statut = 'refusee'),
      'annulees',   count(*) filter (where c.echange_de is null and c.statut = 'annulee'),
      'en_cours',   count(*) filter (where c.echange_de is null and c.statut in ('recue', 'confirmee', 'expediee')),
      'encaisse_millimes', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree'), 0),
      'en_cours_millimes', coalesce(sum(c.total_millimes) filter (where c.statut in ('recue', 'confirmee', 'expediee')), 0),
      'perdu_millimes',    coalesce(sum(c.total_millimes) filter (where c.statut = 'refusee'), 0),
      'panier_moyen_millimes', coalesce(round(avg(c.total_millimes) filter (where c.echange_de is null and c.statut <> 'annulee')), 0),
      'argent', private.argent_livre(p_boutique_id, v_debut, v_fin, p_lieu))
      from public.commandes c
     where c.boutique_id = p_boutique_id and c.created_at >= v_debut and c.created_at < v_fin and c.statut <> 'a_arbitrer' and (p_lieu is null or c.lieu_id = p_lieu));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_aujourdhui(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_jour      date := (now() at time zone 'Africa/Tunis')::date;
  v_debut     timestamptz := (v_jour::timestamp) at time zone 'Africa/Tunis';
  v_direction boolean;
  v_mien      uuid := private.mon_lieu(p_boutique_id);
  v_base      boolean := private.est_membre(p_boutique_id);
  v_catalogue boolean := private.est_membre(p_boutique_id, private.roles_du_volet('catalogue'));
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commun'));
  v_direction := private.est_membre(p_boutique_id, '{proprietaire,admin,lecture,comptable}');

  return jsonb_build_object(
    'jour', v_jour,
    'direction', v_direction,

    -- Ce qui attend un geste : le compte, et depuis quand.
    'commandes', (
      select jsonb_build_object(
        'a_confirmer',  count(*) filter (where c.statut in ('a_arbitrer', 'recue')),
        -- Le dernier appel n'a pas abouti : injoignable, ou « rappeler ».
        'a_rappeler',   count(*) filter (where c.statut = 'recue' and (
                          select k.resultat from public.confirmations k
                           where k.boutique_id = c.boutique_id and k.commande_id = c.id
                           order by k.created_at desc limit 1) in ('injoignable', 'rappeler')),
        'attente_depuis', min(c.created_at) filter (where c.statut in ('a_arbitrer', 'recue')),
        'a_preparer',   count(*) filter (where c.statut = 'confirmee' and not c.en_attente_arrivage),
        'precommandes', count(*) filter (where c.en_attente_arrivage),
        'en_livraison', count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'domicile'),
        -- En route depuis plus de cinq jours : à suivre avec le transporteur.
        'en_retard',    count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'domicile'
                                           and c.expediee_at < now() - interval '5 days'),
        'retraits_prets', count(*) filter (where c.statut = 'expediee' and c.mode_livraison = 'retrait'))
        from public.commandes c
       where c.boutique_id = p_boutique_id and (v_mien is null or c.lieu_id = v_mien) and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')),

    -- La journée (depuis minuit, heure de Tunis).
    'journee', (
      select jsonb_build_object(
        -- (un échange n'est pas une vente de plus : seul son écart de prix, une fois livré, compte dans l'argent)
        'recues',   count(*) filter (where c.echange_de is null and c.created_at >= v_debut and c.statut <> 'a_arbitrer'),
        'livrees',  count(*) filter (where c.echange_de is null and c.statut = 'livree' and c.livree_at >= v_debut),
        'refusees', count(*) filter (where c.echange_de is null and c.statut = 'refusee' and c.cloturee_at >= v_debut),
        'recues_millimes',  case when v_direction then coalesce(sum(c.total_millimes)
                              filter (where c.echange_de is null and c.created_at >= v_debut and c.statut not in ('a_arbitrer', 'annulee')), 0) end,
        'livrees_millimes', case when v_direction then coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes))
                              filter (where c.statut = 'livree' and c.livree_at >= v_debut), 0) end)
        from public.commandes c
       where c.boutique_id = p_boutique_id
         and (v_mien is null or c.lieu_id = v_mien) and (c.created_at >= v_debut or c.livree_at >= v_debut or c.cloturee_at >= v_debut)),

    -- Ce que les modules actifs demandent (null : module absent).
    'modules', jsonb_build_object(
      'sav',         case when private.est_membre(p_boutique_id, private.roles_du_volet('atelier')) and private.sav_actif(p_boutique_id) then
                       (select count(*) from public.sav_demandes s where s.boutique_id = p_boutique_id and s.statut = 'nouvelle' and (v_mien is null or exists (select 1 from public.commandes k where k.boutique_id = s.boutique_id and k.id = s.commande_id and k.lieu_id = v_mien))) end,
      'devis',       case when v_base and private.devis_actif(p_boutique_id) then
                       (select count(*) from public.devis d where d.boutique_id = p_boutique_id and d.statut = 'demande') end,
      'devis_finissent', case when v_base and private.devis_actif(p_boutique_id) then
                       (select count(*) from public.devis d where d.boutique_id = p_boutique_id and d.statut = 'envoye'
                           and d.valide_jusqu_au between (now() at time zone 'Africa/Tunis')::date and (now() at time zone 'Africa/Tunis')::date + 2) end,
      'avis',        case when v_base and private.avis_actif(p_boutique_id) then
                       (select count(*) from public.avis a where a.boutique_id = p_boutique_id and a.statut = 'en_attente') end,
      'comptes_pro', case when v_base and private.comptes_pro_actif(p_boutique_id) then
                       (select count(*) from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.statut = 'demande') end),

    -- Les pièces en vente épuisées ou sous leur seuil d'alerte ; les six
    -- plus urgentes (épuisées d'abord, puis le moins de stock).
    'stock', (
      with pieces as (
        select v.id, v.sku, case when v_mien is null then v.stock else sl.quantite end as stock, v.seuil_alerte_stock, p.id as produit_id, coalesce(p.nom_fr, p.nom_ar) as produit,
               private.libelle_variante(p_boutique_id, p.id, v.options) as declinaison
          from public.variantes v
          join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id and p.publie
         left join public.stock_lieux sl on sl.boutique_id = v.boutique_id and sl.variante_id = v.id and sl.lieu_id = v_mien
         where v_catalogue and v.boutique_id = p_boutique_id and v.actif and case when v_mien is null then v.stock else sl.quantite end <= v.seuil_alerte_stock)
      select jsonb_build_object(
        'ruptures', (select count(*) from pieces where stock <= 0),
        'bas',      (select count(*) from pieces where stock > 0),
        'pieces',   coalesce((select jsonb_agg(jsonb_build_object(
                                 'produit_id', x.produit_id, 'produit', x.produit, 'declinaison', x.declinaison,
                                 'sku', x.sku, 'stock', x.stock, 'seuil', x.seuil_alerte_stock) order by x.stock, x.produit, x.sku)
                                from (select * from pieces order by stock, produit, sku limit 6) x), '[]'::jsonb)))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_encaissements(p_boutique_id uuid, p_lieu uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_depuis date := (now() at time zone 'Africa/Tunis')::date - 29;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,lecture,comptable}');

  return jsonb_build_object(
    'a_recevoir', coalesce((
      select jsonb_agg(g order by g.plus_ancienne) from (
        -- Le nom du livreur tel qu'il a été saisi sur le plus ancien colis.
        select (array_agg(nullif(btrim(c.transporteur), '') order by c.livree_at, c.numero))[1] as transporteur,
               count(*)::int as nombre,
               sum(c.total_millimes)::bigint as total_millimes,
               min(c.livree_at) as plus_ancienne,
               jsonb_agg(jsonb_build_object(
                 'numero', c.numero, 'client', c.contact_nom, 'ville', c.livraison_ville,
                 'total_millimes', c.total_millimes, 'livree_le', c.livree_at, 'suivi', c.numero_suivi
               ) order by c.livree_at, c.numero) as commandes
          from public.commandes c
         where c.boutique_id = p_boutique_id and (p_lieu is null or c.lieu_id = p_lieu)
           and c.statut = 'livree' and c.mode_paiement = 'cod' and c.mode_livraison = 'domicile'
           and not exists (select 1 from public.versement_commandes vc
                            where vc.boutique_id = c.boutique_id and vc.commande_id = c.id)
           -- Un échange sans écart de prix : le livreur n'a rien encaissé, il ne doit rien.
           and (c.echange_de is null or c.total_millimes > 0)
         group by private.cle_transporteur(c.transporteur)
      ) g), '[]'::jsonb),
    'versements', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'transporteur', v.transporteur, 'recu_le', v.recu_le,
               'attendu_millimes', v.attendu_millimes, 'recu_millimes', v.recu_millimes,
               'ecart_millimes', v.recu_millimes - v.attendu_millimes,
               'reference', v.reference, 'note', v.note, 'numeros', to_jsonb(v.numeros), 'part', case when p_lieu is not null then (select to_jsonb(x) from private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x) end,
               'auteur', (select u.email from auth.users u where u.id = v.auteur_id),
               'cree_le', v.created_at, 'annule_le', v.annule_le,
               'annule_par', (select u.email from auth.users u where u.id = v.annule_par)
             ) order by v.recu_le desc, v.created_at desc)
        from (select * from public.versements v
               where v.boutique_id = p_boutique_id
                 and (p_lieu is null or exists (select 1 from public.commandes c where c.boutique_id = v.boutique_id and c.numero = any (v.numeros) and c.lieu_id = p_lieu))
               order by v.recu_le desc, v.created_at desc limit 50) v), '[]'::jsonb),
    'trente_jours', (
      select jsonb_build_object('nombre', count(*)::int,
                                'recu_millimes', coalesce(sum(x.recu), 0)::bigint,
                                'ecart_millimes', coalesce(sum(x.recu - x.attendu), 0)::bigint)
        from public.versements v
        cross join lateral private.part_du_lieu(p_boutique_id, v.numeros, v.attendu_millimes, v.recu_millimes, p_lieu) x
       where v.boutique_id = p_boutique_id and v.annule_le is null and v.recu_le >= v_depuis and x.nombre > 0),
    'lieux', private.choix_lieux(p_boutique_id),
    -- Payé au magasin, sans livreur : le comptoir et les retraits, lieu par lieu.
    'au_magasin', case when private.choix_lieux(p_boutique_id) is not null then (
      select jsonb_agg(jsonb_build_object('id', l.id, 'nom', l.nom, 'ventes', n.ventes, 'retraits', n.retraits,
                                          'jour_millimes', n.jour, 'trente_millimes', n.trente) order by l.position, l.created_at)
        from public.lieux_stock l
        cross join lateral (
          select count(*) filter (where c.sur_place and c.echange_de is null)::int as ventes, count(*) filter (where not c.sur_place and c.echange_de is null)::int as retraits,
                 coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where (c.livree_at at time zone 'Africa/Tunis')::date = v_depuis + 29), 0)::bigint as jour,
                 coalesce(sum(c.total_millimes - c.rembourse_millimes), 0)::bigint as trente
            from public.commandes c
           where c.boutique_id = l.boutique_id and c.lieu_id = l.id and c.mode_livraison = 'retrait' and c.statut = 'livree' and c.mode_paiement = 'cod'
             and (c.livree_at at time zone 'Africa/Tunis')::date >= v_depuis) n
       where l.boutique_id = p_boutique_id and (p_lieu is null or l.id = p_lieu) and (l.retrait or n.ventes + n.retraits > 0)) end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_client(p_boutique_id uuid, p_cle text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cl public.clients;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_cle ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_cl from public.clients c where c.boutique_id = p_boutique_id and c.id = p_cle::uuid;
  elsif regexp_replace(coalesce(p_cle, ''), '\D', '', 'g') ~ '^[0-9]{8,15}$' then
    select * into v_cl from public.clients c
     where c.boutique_id = p_boutique_id
       and right(regexp_replace(c.telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)
     order by c.user_id is not null desc, c.nb_commandes desc, c.created_at
     limit 1;
  end if;
  if v_cl.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'id', v_cl.id, 'nom', private.nom_du_client(v_cl), 'nom_saisi', v_cl.nom,
    'raison_sociale', private.raison_du_client(v_cl), 'matricule_fiscal', private.matricule_du_client(v_cl), 'telephone', v_cl.telephone, 'email', v_cl.email, 'compte', v_cl.user_id is not null,
    'nb_commandes', v_cl.nb_commandes, 'nb_refus', v_cl.nb_refus, 'niveau_risque', v_cl.niveau_risque,
    'note_interne', v_cl.note_interne, 'depuis', v_cl.created_at, 'version', v_cl.updated_at,
    'chiffres', (select jsonb_build_object(
        'livrees', count(*) filter (where c.echange_de is null and c.statut = 'livree'),
        'refusees', count(*) filter (where c.echange_de is null and c.statut = 'refusee'),
        'annulees', count(*) filter (where c.echange_de is null and c.statut = 'annulee'),
        'en_cours', count(*) filter (where c.echange_de is null and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')),
        'encaisse', coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes)) filter (where c.statut = 'livree'), 0),
        'du', private.du_par_client(p_boutique_id, v_cl.id),
        'rembourse', coalesce(sum(c.rembourse_millimes) filter (where c.statut = 'livree'), 0))
      from public.commandes c where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and private.a_ma_portee(c.boutique_id, c.lieu_id)),
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at, 'total_millimes', c.total_millimes,
               'refus_origine', c.refus_origine, 'ville', c.livraison_ville,
               'articles', (select coalesce(sum(l.quantite), 0) from public.commande_lignes l
                             where l.boutique_id = c.boutique_id and l.commande_id = c.id))
             order by c.created_at desc)
        from (select * from public.commandes c
               where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and private.a_ma_portee(c.boutique_id, c.lieu_id)
               order by c.created_at desc limit 50) c), '[]'::jsonb),
    'adresses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'nom', a.nom_destinataire, 'telephone', a.telephone, 'ligne1', a.ligne1, 'ligne2', a.ligne2,
               'ville', a.ville, 'gouvernorat', coalesce(g.nom_fr, a.gouvernorat_code), 'code_postal', a.code_postal,
               'par_defaut', a.par_defaut)
             order by a.par_defaut desc, a.updated_at desc)
        from public.adresses a
        left join public.gouvernorats g on g.code = a.gouvernorat_code
       where a.boutique_id = p_boutique_id and a.client_id = v_cl.id), '[]'::jsonb),
    -- Les adresses de livraison des commandes (un client en invité n'a pas de carnet).
    'livraisons', coalesce((
      select jsonb_agg(x order by x ->> 'derniere' desc) from (
        select jsonb_build_object('ligne1', c.livraison_ligne1, 'ville', c.livraison_ville,
                                  'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat),
                                  'fois', count(*), 'derniere', max(c.created_at)) as x
          from public.commandes c
          left join public.gouvernorats g on g.code = c.livraison_gouvernorat
         where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and c.livraison_ligne1 is not null and private.a_ma_portee(c.boutique_id, c.lieu_id)
         group by c.livraison_ligne1, c.livraison_ville, coalesce(g.nom_fr, c.livraison_gouvernorat)
         order by max(c.created_at) desc limit 5) l), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'avant', ja.avant, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action = 'clients.confiance' and ja.cible = v_cl.id::text), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_liste_clients(p_boutique_id uuid, p_filtre text DEFAULT 'tous'::text, p_recherche text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_q      text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_chiffres text := nullif(regexp_replace(coalesce(p_recherche, ''), '\D', '', 'g'), '');
  v_res    jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  if p_filtre is null or p_filtre not in ('tous', 'fideles', 'refus', 'surveilles', 'bloques') then
    raise exception 'Filtre inconnu : %', p_filtre using errcode = 'check_violation', hint = 'filtre';
  end if;

  with base as (
    select cl.*, private.nom_du_client(cl) as nom_dit, private.raison_du_client(cl) as raison_dite,
           (select count(*) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.echange_de is null and c.statut = 'livree') as livrees,
           (select coalesce(sum(private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes)), 0) from public.commandes c
             where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.statut = 'livree') as encaisse,
           (select max(c.created_at) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id) as derniere
      from public.clients cl
     where cl.boutique_id = p_boutique_id
       and (v_q is null
            or public.sans_accents(cl.nom) ilike '%' || public.sans_accents(v_q) || '%'
            or public.sans_accents(private.raison_du_client(cl)) ilike '%' || public.sans_accents(v_q) || '%'
            or cl.email ilike '%' || v_q || '%'
            or (v_chiffres is not null and length(v_chiffres) >= 3
                and regexp_replace(cl.telephone, '\D', '', 'g') like '%' || v_chiffres || '%'))
  ),
  filtre as (
    select * from base b
     where case p_filtre
             when 'fideles'    then b.livrees >= 2
             when 'refus'      then b.nb_refus > 0
             when 'surveilles' then b.niveau_risque = 'surveille'
             when 'bloques'    then b.niveau_risque = 'bloque'
             else true end
  )
  select jsonb_build_object(
    'filtre', p_filtre,
    'total', (select count(*) from filtre),
    'compteurs', (select jsonb_build_object(
        'tous', count(*),
        'fideles', count(*) filter (where b.livrees >= 2),
        'refus', count(*) filter (where b.nb_refus > 0),
        'surveilles', count(*) filter (where b.niveau_risque = 'surveille'),
        'bloques', count(*) filter (where b.niveau_risque = 'bloque'))
      from base b),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', f.id, 'nom', f.nom_dit, 'raison_sociale', f.raison_dite, 'telephone', f.telephone, 'email', f.email, 'compte', f.user_id is not null,
               'nb_commandes', f.nb_commandes, 'nb_refus', f.nb_refus, 'livrees', f.livrees, 'encaisse', f.encaisse,
               'niveau_risque', f.niveau_risque, 'derniere_commande', f.derniere, 'depuis', f.created_at)
             order by f.derniere desc nulls last, f.created_at desc)
        from (select * from filtre order by derniere desc nulls last, created_at desc
              limit greatest(1, least(coalesce(p_limite, 50), 200)) offset greatest(0, coalesce(p_decalage, 0))) f), '[]'::jsonb)
  ) into v_res;
  return v_res;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_marges(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_debut  date := (date_trunc('month', now() at time zone 'Africa/Tunis') - interval '11 months')::date;
  v_defaut smallint := private.tva_defaut(p_boutique_id);
begin
  perform private.achats_exige(p_boutique_id);
  return jsonb_build_object(
    'tva_defaut', v_defaut,
    'mois', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mois', to_char(m.mois, 'YYYY-MM'),
               'ventes', coalesce(x.ventes, 0), 'ventes_couvertes', coalesce(x.couvertes, 0), 'base', coalesce(x.base, 0),
               'sans_tva', coalesce(x.sans_tva, 0), 'cout', coalesce(x.cout, 0), 'commandes', coalesce(x.commandes, 0)) order by m.mois)
        from generate_series(v_debut, (now() at time zone 'Africa/Tunis')::date, interval '1 month') m(mois)
        left join lateral (
          -- Commande par commande : ce qui a été remboursé au client sort des ventes (au prorata de la
          -- part dont le coût est connu), et une pièce revenue en stock ne coûte plus rien (…_argent_vrai).
          -- La base de la marge : le hors taxe de chaque ligne au taux connu, son TTC sinon.
          select sum(o.ventes - o.rembourse) as ventes,
                 sum(o.couvertes - case when o.ventes > 0 then round(o.rembourse * o.couvertes::numeric / o.ventes) else 0 end) as couvertes,
                 sum(o.base - case when o.ventes > 0 then round(o.rembourse * o.base::numeric / o.ventes) else 0 end) as base,
                 sum(o.sans_tva) as sans_tva,
                 sum(o.cout - o.cout_revenu) as cout,
                 count(*) filter (where not o.echange) as commandes
            from (select l.id, l.rembourse, l.echange,
                         sum(l.total) as ventes,
                         coalesce(sum(l.total) filter (where l.cout is not null), 0) as couvertes,
                         coalesce(sum(private.ht_de(l.total, l.tva)) filter (where l.cout is not null), 0) as base,
                         count(*) filter (where l.cout is not null and l.tva is null) as sans_tva,
                         sum(l.cout) as cout,
                         coalesce(sum(l.cout_revenu), 0) as cout_revenu
                    -- Un échange : la valeur des pièces rendues a déjà été vendue avec la commande d'origine.
                    from (select c.id, c.echange_de is not null as echange,
                                 c.rembourse_millimes + case when c.echange_de is not null then c.remise_millimes else 0 end as rembourse, cl.total_ligne_millimes as total,
                                 private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva,
                                 k.cout_unitaire_millimes * cl.quantite as cout,
                                 k.cout_unitaire_millimes * (
                                   select coalesce(sum(r.quantite), 0) from public.commande_retours r
                                    where r.boutique_id = cl.boutique_id and r.ligne_id = cl.id and r.remis_en_stock) as cout_revenu
                            from public.commandes c
                            join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                            left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                           where c.boutique_id = p_boutique_id and c.statut = 'livree'
                             and date_trunc('month', c.livree_at at time zone 'Africa/Tunis') = m.mois) l
                   group by l.id, l.rembourse, l.echange) o) x on true), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(t order by (t ->> 'marge')::bigint desc)
        from (select jsonb_build_object('produit_id', l.produit_id, 'produit', max(l.produit),
                       'pieces', sum(l.quantite), 'ventes', sum(l.total), 'base', sum(l.base),
                       'sans_tva', count(*) filter (where l.tva is null),
                       'marge', sum(l.base - l.cout)) as t
                -- Une pièce rapportée n'est plus vendue ; revenue au stock, elle ne coûte plus rien (échange compris).
                from (select v.produit_id, cl.produit_nom as produit, cl.quantite - r.rendues as quantite, n.total,
                             k.cout_unitaire_millimes * (cl.quantite - r.remises) as cout, t.tva, private.ht_de(n.total, t.tva) as base
                        from public.commandes c
                        join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                        join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                        join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
                       cross join lateral (select private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva) t
                       cross join lateral (select coalesce(sum(x.quantite), 0)::integer as rendues, coalesce(sum(x.quantite) filter (where x.remis_en_stock), 0)::integer as remises
                                             from public.commande_retours x where x.boutique_id = cl.boutique_id and x.ligne_id = cl.id) r
                       cross join lateral (select round(cl.total_ligne_millimes::numeric * (cl.quantite - r.rendues) / cl.quantite)::bigint as total) n
                       where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.livree_at > now() - interval '90 days') l
               group by l.produit_id
               order by sum(l.base - l.cout) desc
               limit 10) s), '[]'::jsonb),
    'stock', (
      select jsonb_build_object(
               'valeur_achat', coalesce(sum(greatest(v.stock, 0) * c.prix_achat_millimes) filter (where c.variante_id is not null), 0),
               'valeur_vente', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes), 0),
               'valeur_vente_couverte', coalesce(sum(greatest(v.stock, 0) * v.prix_millimes) filter (where c.variante_id is not null), 0),
               'pieces', coalesce(sum(greatest(v.stock, 0)), 0),
               'declinaisons_sans_cout', count(*) filter (where c.variante_id is null and v.stock > 0))
        from public.variantes v
        left join public.couts_variantes c on c.boutique_id = v.boutique_id and c.variante_id = v.id
       where v.boutique_id = p_boutique_id and v.actif));
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_marge_commande(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_defaut smallint := private.tva_defaut(p_boutique_id);
  v_r      jsonb;
begin
  perform private.achats_exige(p_boutique_id);
  -- base : ce que rapportent les lignes au coût connu, hors taxe quand leur taux l'est (sinon TTC).
  select jsonb_build_object(
           'ventes', coalesce(sum(l.total), 0),
           'ventes_couvertes', coalesce(sum(l.total) filter (where l.cout is not null), 0),
           'base', coalesce(sum(private.ht_de(l.total, l.tva)) filter (where l.cout is not null), 0),
           'cout', coalesce(sum(l.cout), 0),
           'lignes', count(*), 'lignes_sans_cout', count(*) filter (where l.cout is null),
           'lignes_sans_tva', count(*) filter (where l.cout is not null and l.tva is null))
    into v_r
    -- Les pièces rapportées ne sont plus vendues ; revenues au stock, elles ne coûtent plus rien (…_echange_contre).
    from (select round(cl.total_ligne_millimes::numeric * (cl.quantite - r.rendues) / cl.quantite)::bigint as total, k.cout_unitaire_millimes * (cl.quantite - r.remises) as cout,
                 private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva
            from public.commandes c
            join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
            left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
            cross join lateral (select coalesce(sum(x.quantite), 0)::integer as rendues, coalesce(sum(x.quantite) filter (where x.remis_en_stock), 0)::integer as remises
                                  from public.commande_retours x where x.boutique_id = cl.boutique_id and x.ligne_id = cl.id) r
           where c.boutique_id = p_boutique_id and c.numero = p_numero) l;
  return v_r || jsonb_build_object('marge', (v_r ->> 'base')::bigint - (v_r ->> 'cout')::bigint);
end;
$function$;
