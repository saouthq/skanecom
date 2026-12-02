-- =====================================================================
-- SkanEcom — SUPPRIMER UN PRODUIT
-- 02/12/2026
-- =====================================================================
--
-- Le backoffice savait créer, dupliquer et retirer de la vitrine, pas
-- supprimer : un produit créé par erreur, une ancienne gamme, restaient au
-- catalogue pour toujours (en brouillon).
--
-- public.gestion_supprimer_produit retire le produit, ses déclinaisons, ses
-- photos, son stock et son journal. Ce qui a été VENDU ne bouge pas : une
-- ligne de commande garde son nom, sa référence et son prix (elle perd
-- seulement le lien vers la fiche, commande_lignes … on delete set null) ; les
-- chiffres des ventes restent donc justes.
--
-- La suppression est REFUSÉE, avec la raison, tant que le produit est engagé :
--   · dans une commande en cours (à arbitrer, reçue, confirmée, expédiée) :
--     son annulation ou son refus doit pouvoir rendre les pièces au stock ;
--   · dans un devis en cours (demandé, ou envoyé et encore valable) ;
--   · dans un lot : le lot vend plusieurs produits à un prix, il ne peut pas
--     en perdre un sans qu'on le décide.
-- Dans ces cas, « retirer de la vitrine » suffit à ne plus le vendre.
--
-- public.gestion_suppression_produit dit, avant de confirmer, ce qui partira
-- et ce qui retient le produit.
--
-- Les lignes d'un devis CLOS survivent comme celles d'une commande : la
-- colonne devis_lignes.variante_id devient facultative (elle porte déjà le
-- nom, le libellé, la référence et les prix du devis).

alter table public.devis_lignes alter column variante_id drop not null;
alter table public.devis_lignes drop constraint devis_lignes_boutique_id_variante_id_fkey;
alter table public.devis_lignes add constraint devis_lignes_boutique_id_variante_id_fkey
  foreign key (boutique_id, variante_id) references public.variantes (boutique_id, id) on delete set null (variante_id);


-- Ce qui retient un produit : { commandes: [numéros], devis: [numéros], lots: [noms] }.
create function private.produit_retenu(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'commandes', coalesce((
      select jsonb_agg(x.numero order by x.created_at desc)
        from (select distinct c.numero, c.created_at
                from public.commandes c
                join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id
                join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
               where c.boutique_id = p_boutique_id and v.produit_id = p_produit_id
                 and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')) x), '[]'::jsonb),
    'devis', coalesce((
      select jsonb_agg(x.numero order by x.created_at desc)
        from (select distinct d.numero, d.created_at
                from public.devis d
                join public.devis_lignes l on l.boutique_id = d.boutique_id and l.devis_id = d.id
                join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
               where d.boutique_id = p_boutique_id and v.produit_id = p_produit_id
                 and private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye')) x), '[]'::jsonb),
    'lots', coalesce((
      select jsonb_agg(lo.nom order by lo.nom)
        from public.lots lo
       where lo.boutique_id = p_boutique_id
         and exists (select 1 from public.lot_produits lp
                      where lp.boutique_id = lo.boutique_id and lp.lot_id = lo.id and lp.produit_id = p_produit_id)), '[]'::jsonb))
$$;
revoke execute on function private.produit_retenu(uuid, uuid) from public, anon, authenticated;


create function public.gestion_suppression_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_retenu jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id) then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  v_retenu := private.produit_retenu(p_boutique_id, p_produit_id);
  return v_retenu || jsonb_build_object(
    'supprimable', v_retenu -> 'commandes' = '[]'::jsonb and v_retenu -> 'devis' = '[]'::jsonb and v_retenu -> 'lots' = '[]'::jsonb,
    'declinaisons', (select count(*) from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id),
    'stock',        (select coalesce(sum(v.stock), 0) from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id),
    'photos',       (select count(*) from public.produit_images i where i.boutique_id = p_boutique_id and i.produit_id = p_produit_id),
    'avis',         (select count(*) from public.avis a where a.boutique_id = p_boutique_id and a.produit_id = p_produit_id),
    -- Les pièces déjà vendues (commandes closes comprises) : leurs lignes restent.
    'vendues',      (select coalesce(sum(l.quantite), 0)
                       from public.commande_lignes l
                       join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
                       join public.commandes c on c.boutique_id = l.boutique_id and c.id = l.commande_id
                      where l.boutique_id = p_boutique_id and v.produit_id = p_produit_id and c.statut not in ('annulee', 'refusee')));
end;
$$;
comment on function public.gestion_suppression_produit(uuid, uuid) is
  'Avant de supprimer un produit (propriétaire, administrateur) : ce qui partira (déclinaisons, stock, photos, avis), ce qui a été vendu, et ce qui le retient (commandes ou devis en cours, lots).';


create function public.gestion_supprimer_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p       public.produits;
  v_retenu  jsonb;
  v_n       integer;
  v_chemins text[];
  v_restes  jsonb;
  v_liste   text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_p from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id for update;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;

  v_retenu := private.produit_retenu(p_boutique_id, p_produit_id);
  v_n := jsonb_array_length(v_retenu -> 'commandes');
  v_liste := (select string_agg(x, ', ') from (select jsonb_array_elements_text(v_retenu -> 'commandes') x limit 3) t) || case when v_n > 3 then '…' else '' end;
  if v_n = 1 then
    raise exception 'Ce produit est dans une commande en cours (%) : attendez qu''elle soit livrée ou annulée, ou retirez-le seulement de la vitrine', v_liste
      using errcode = 'check_violation', hint = 'retenu';
  elsif v_n > 1 then
    raise exception 'Ce produit est dans % commandes en cours (%) : attendez qu''elles soient livrées ou annulées, ou retirez-le seulement de la vitrine', v_n, v_liste
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  v_n := jsonb_array_length(v_retenu -> 'devis');
  v_liste := (select string_agg(x, ', ') from (select jsonb_array_elements_text(v_retenu -> 'devis') x limit 3) t) || case when v_n > 3 then '…' else '' end;
  if v_n > 0 then
    raise exception 'Ce produit est dans % devis en cours (%) : répondez-y ou annulez-le% d''abord', case when v_n > 1 then v_n::text else 'un' end, v_liste, case when v_n > 1 then 's' else '' end
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  v_n := jsonb_array_length(v_retenu -> 'lots');
  if v_n > 0 then
    raise exception 'Ce produit fait partie du lot « % » : retirez-le du lot d''abord (Promotions, Lots)', v_retenu -> 'lots' ->> 0
      using errcode = 'check_violation', hint = 'retenu';
  end if;

  -- Ses fichiers : ses photos et celles de ses déclinaisons.
  select array(
    select i.chemin from public.produit_images i where i.boutique_id = p_boutique_id and i.produit_id = p_produit_id
    union
    select v.image_chemin from public.variantes v
     where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id and v.image_chemin is not null)
  into v_chemins;

  delete from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id;

  -- Ne quittent le dépôt que les fichiers que plus rien n'emploie : une copie du produit, un rayon,
  -- l'accueil d'une vitrine (publié ou en brouillon) ou une autre boutique de démonstration peuvent
  -- montrer la même photo.
  select coalesce(jsonb_agg(c order by c), '[]'::jsonb) into v_restes
    from unnest(v_chemins) c
   where not exists (select 1 from public.produit_images i where i.chemin = c)
     and not exists (select 1 from public.variantes v where v.image_chemin = c)
     and not exists (select 1 from public.categories k where k.image_chemin = c)
     and not exists (select 1 from public.themes t where position(c in t.sections::text) > 0)
     and not exists (select 1 from public.themes_brouillons b where position(c in b.contenu::text) > 0);

  perform private.console_trace(auth.uid(), p_boutique_id, 'produit.supprimer', coalesce(v_p.nom_fr, v_p.nom_ar, v_p.slug),
    jsonb_build_object('produit', p_produit_id, 'slug', v_p.slug, 'publie', v_p.publie), null);
  return jsonb_build_object('nom', coalesce(v_p.nom_fr, v_p.nom_ar, v_p.slug), 'fichiers', v_restes);
end;
$$;
comment on function public.gestion_supprimer_produit(uuid, uuid) is
  'Supprime un produit (propriétaire, administrateur) : ses déclinaisons, photos, stock et journal partent ; les lignes des commandes et des devis clos restent. Refusé tant qu''il est dans une commande ou un devis en cours, ou dans un lot. Rend les fichiers que plus rien n''emploie.';

revoke execute on function public.gestion_suppression_produit(uuid, uuid) from public, anon;
revoke execute on function public.gestion_supprimer_produit(uuid, uuid)   from public, anon;
grant  execute on function public.gestion_suppression_produit(uuid, uuid) to authenticated;
grant  execute on function public.gestion_supprimer_produit(uuid, uuid)   to authenticated;
