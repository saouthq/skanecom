-- ============================================================================
-- LA TVA PAR ARTICLE, ET LA MARGE CALCULÉE SUR LE HORS TAXE
--
-- Vécu le 23/12 par un patron de quincaillerie (Sfax, 54 articles, du 19 % et
-- du 7 %) : aucun taux sur ses articles, un prix qui ne dit pas « TTC », et une
-- marge fausse partout. ART1077, vendu 412,750 TTC à 7 %, acheté 307,926 HT :
-- l'écran disait 25,4 % (412,750 − 307,926) ; la vraie marge est de 20,2 %
-- (385,748 HT − 307,926). Sa première commande affichait 125,400 de marge pour
-- 48,362 gagnés.
--
-- Les prix de vente de la plateforme sont TTC, les prix d'achat HT : c'est dit.
--   · produits.tva : le taux de l'article (19, 13, 7, 0), facultatif ;
--   · catalogue.tva_defaut : celui des articles qui n'en ont pas (vide : la
--     boutique ne s'en occupe pas, et rien ne change) ;
--   · commande_lignes.tva : le taux connu au moment de la vente, figé avec le
--     prix (déclencheur) ; une vente d'avant le taux prend celui d'aujourd'hui ;
--   · la marge (commande, mois, produits) se calcule sur le HT des ventes dont
--     le taux est connu ; pour les autres, sur le TTC comme avant, et chaque
--     réponse dit combien (l'écran écrit « indiquez votre TVA ») ;
--   · SkanFact reçoit le taux de chaque ligne ; celui choisi dans la connexion
--     ne sert plus qu'aux articles sans taux ;
--   · le devis d'un compte professionnel peut montrer HT, TVA et TTC.
-- ============================================================================

alter table public.produits
  add column tva smallint,
  add constraint produits_tva check (tva in (0, 7, 13, 19));
comment on column public.produits.tva is
  'Le taux de TVA de l''article, en % (0, 7, 13, 19) ; null : celui de la boutique (réglage catalogue.tva_defaut), s''il y en a un.';

alter table public.commande_lignes
  add column tva smallint,
  add constraint commande_lignes_tva check (tva in (0, 7, 13, 19));
comment on column public.commande_lignes.tva is
  'Le taux de TVA connu au moment de la vente (déclencheur) ; null : la boutique n''en donnait pas.';

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('catalogue.tva_defaut', 'choix', '["", "19", "13", "7", "0"]', '""', 'catalogue', null, false,
     'Taux de TVA par défaut',
     'Le taux des articles qui n''ont pas le leur, en %. Les prix de vente sont TTC : le taux donne le HT, la marge et la facture. Vide = la boutique ne s''occupe pas de TVA, la marge se calcule sur le prix TTC.', 36);

-- Le prix d'achat est hors taxe : le réglage qui l'allume le dit.
update plateforme.reglages_catalogue
   set description_fr = 'Oui = un prix d''achat HT par déclinaison, la marge des commandes et du mois (calculée hors taxe quand la TVA des articles est connue), la valeur du stock, des fournisseurs ; un arrivage reçu en partie laisse un reliquat attendu. Non = le backoffice ne parle que de prix de vente.'
 where cle = 'achats.suivi';

-- ---------------------------------------------------------------------
-- 1. Le taux d'un article, le hors taxe d'un prix
-- ---------------------------------------------------------------------
create function private.tva_defaut(p_boutique_id uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(private.reglage(p_boutique_id, 'catalogue.tva_defaut') #>> '{}', '')::smallint;
$$;

-- La livraison : le taux donné à SkanFact s'il y en a un, sinon celui de la boutique.
create function private.tva_livraison(p_boutique_id uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.tva_livraison::smallint from plateforme.skanfact_connexions c where c.boutique_id = p_boutique_id),
                  private.tva_defaut(p_boutique_id));
$$;

-- Un prix TTC en millimes → son hors taxe. Taux inconnu : le TTC tel quel (à l'appelant de le dire).
create function private.ht_de(p_ttc bigint, p_tva smallint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when p_tva is null then p_ttc else round(p_ttc * 100.0 / (100 + p_tva))::bigint end;
$$;
revoke execute on function private.tva_defaut(uuid), private.tva_livraison(uuid), private.ht_de(bigint, smallint) from public, anon, authenticated;

-- Figé à la vente, comme le prix et le coût : un taux corrigé ensuite ne réécrit pas les ventes passées.
create function private.fige_tva_ligne()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tva is null then
    new.tva := coalesce(
      (select p.tva from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        where v.boutique_id = new.boutique_id and v.id = new.variante_id),
      private.tva_defaut(new.boutique_id));
  end if;
  return new;
end;
$$;
revoke execute on function private.fige_tva_ligne() from public, anon, authenticated;
create trigger commande_lignes_fige_tva before insert on public.commande_lignes
  for each row execute function private.fige_tva_ligne();

-- Le taux d'un article, depuis sa fiche ('' : celui de la boutique).
create function public.gestion_enregistrer_tva(p_boutique_id uuid, p_produit_id uuid, p_tva text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_avant smallint;
  v_apres smallint;
  v_nom   text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if coalesce(p_tva, '') not in ('', '19', '13', '7', '0') then
    raise exception 'Le taux de TVA est 19, 13, 7 ou 0 %%' using errcode = 'check_violation', hint = 'tva';
  end if;
  v_apres := nullif(p_tva, '')::smallint;
  select p.tva, coalesce(p.nom_fr, p.nom_ar) into v_avant, v_nom
    from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id for update;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;
  if v_avant is not distinct from v_apres then
    return;
  end if;
  update public.produits set tva = v_apres where boutique_id = p_boutique_id and id = p_produit_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'produit.tva', v_nom,
    jsonb_build_object('tva', v_avant), jsonb_build_object('tva', v_apres));
end;
$$;
revoke execute on function public.gestion_enregistrer_tva(uuid, uuid, text) from public, anon;
grant execute on function public.gestion_enregistrer_tva(uuid, uuid, text) to authenticated;

-- Ce que les écrans ont besoin de savoir : le taux par défaut, combien d'articles restent sans taux.
create function public.gestion_tva_etat(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'defaut', private.tva_defaut(p_boutique_id),
    'livraison', private.tva_livraison(p_boutique_id),
    'articles', (select count(*) from public.produits p where p.boutique_id = p_boutique_id),
    'avec_taux', (select count(*) from public.produits p where p.boutique_id = p_boutique_id and p.tva is not null));
end;
$$;
revoke execute on function public.gestion_tva_etat(uuid) from public, anon;
grant execute on function public.gestion_tva_etat(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Les marges, sur le hors taxe quand le taux est connu
-- ---------------------------------------------------------------------
-- Le taux d'une ligne vendue : celui de la vente, sinon celui de l'article aujourd'hui, sinon celui de la
-- boutique (une commande passée avant que les taux soient posés n'attend pas la suivante pour être juste).
create function private.tva_ligne(p_boutique_id uuid, p_tva smallint, p_variante_id uuid, p_defaut smallint)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_tva,
                  (select p.tva from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
                    where v.boutique_id = p_boutique_id and v.id = p_variante_id),
                  p_defaut);
$$;
revoke execute on function private.tva_ligne(uuid, smallint, uuid, smallint) from public, anon, authenticated;

create or replace function public.gestion_marge_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    from (select cl.total_ligne_millimes as total, k.cout_unitaire_millimes * cl.quantite as cout,
                 private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva
            from public.commandes c
            join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
            left join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
           where c.boutique_id = p_boutique_id and c.numero = p_numero) l;
  return v_r || jsonb_build_object('marge', (v_r ->> 'base')::bigint - (v_r ->> 'cout')::bigint);
end;
$$;

create or replace function public.gestion_marges(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
                 count(*) as commandes
            from (select l.id, l.rembourse,
                         sum(l.total) as ventes,
                         coalesce(sum(l.total) filter (where l.cout is not null), 0) as couvertes,
                         coalesce(sum(private.ht_de(l.total, l.tva)) filter (where l.cout is not null), 0) as base,
                         count(*) filter (where l.cout is not null and l.tva is null) as sans_tva,
                         sum(l.cout) as cout,
                         coalesce(sum(l.cout_revenu), 0) as cout_revenu
                    from (select c.id, c.rembourse_millimes as rembourse, cl.total_ligne_millimes as total,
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
                   group by l.id, l.rembourse) o) x on true), '[]'::jsonb),
    'produits', coalesce((
      select jsonb_agg(t order by (t ->> 'marge')::bigint desc)
        from (select jsonb_build_object('produit_id', l.produit_id, 'produit', max(l.produit),
                       'pieces', sum(l.quantite), 'ventes', sum(l.total), 'base', sum(l.base),
                       'sans_tva', count(*) filter (where l.tva is null),
                       'marge', sum(l.base - l.cout)) as t
                from (select v.produit_id, cl.produit_nom as produit, cl.quantite, cl.total_ligne_millimes as total,
                             k.cout_unitaire_millimes * cl.quantite as cout, t.tva, private.ht_de(cl.total_ligne_millimes, t.tva) as base
                        from public.commandes c
                        join public.commande_lignes cl on cl.boutique_id = c.boutique_id and cl.commande_id = c.id
                        join public.couts_lignes k on k.boutique_id = cl.boutique_id and k.ligne_id = cl.id
                        join public.variantes v on v.boutique_id = cl.boutique_id and v.id = cl.variante_id
                       cross join lateral (select private.tva_ligne(cl.boutique_id, cl.tva, cl.variante_id, v_defaut) as tva) t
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
$$;

-- ---------------------------------------------------------------------
-- 3. La fiche d'un produit : son taux, celui de la boutique (reprise : deux clés de plus)
-- ---------------------------------------------------------------------
create or replace function public.gestion_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p      public.produits;
  v_sortie jsonb;
begin
  perform private.catalogue_exige(p_boutique_id);
  select * into v_p from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id;
  if not found then
    return null;
  end if;

  select jsonb_build_object(
    'id', v_p.id, 'slug', v_p.slug, 'nom', coalesce(v_p.nom_fr, v_p.nom_ar), 'description', v_p.description_fr,
    'marque', v_p.marque, 'categorie_id', v_p.categorie_id, 'publie', v_p.publie, 'mis_en_avant', v_p.mis_en_avant,
    'version', v_p.updated_at, 'cree_le', v_p.created_at, 'tva', v_p.tva, 'tva_defaut', private.tva_defaut(p_boutique_id),
    'axes', coalesce((select jsonb_agg(jsonb_build_object('cle', o.cle, 'label', coalesce(o.label_fr, o.label_ar),
                                         'valeurs', (select coalesce(jsonb_agg(distinct v.options ->> o.cle), '[]'::jsonb)
                                                       from public.variantes v
                                                      where v.boutique_id = p_boutique_id and v.produit_id = v_p.id and v.options ? o.cle))
                                       order by o.position, o.cle)
                        from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = v_p.id), '[]'::jsonb),
    'variantes', coalesce((select jsonb_agg(jsonb_build_object(
                             'id', v.id, 'sku', v.sku, 'options', v.options,
                             'libelle', private.libelle_variante(p_boutique_id, v_p.id, v.options),
                             'prix', v.prix_millimes, 'prix_barre', v.prix_barre_millimes, 'stock', v.stock,
                             'seuil', v.seuil_alerte_stock, 'actif', v.actif, 'poids', v.poids_grammes,
                             'minimum', v.quantite_min,
                             'prix_pro', (select pp.prix_millimes from public.prix_pro pp
                                           where pp.boutique_id = v.boutique_id and pp.variante_id = v.id))
                           order by v.position, v.sku)
                           from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = v_p.id), '[]'::jsonb),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'chemin', i.chemin, 'variante_id', i.variante_id, 'alt', i.alt_fr)
                        order by i.position, i.created_at)
                        from public.produit_images i where i.boutique_id = p_boutique_id and i.produit_id = v_p.id), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id,
                              'nom', case when par.id is null then coalesce(c.nom_fr, c.nom_ar)
                                          else coalesce(par.nom_fr, par.nom_ar) || ' › ' || coalesce(c.nom_fr, c.nom_ar) end)
                            order by coalesce(par.position, c.position), coalesce(par.nom_fr, c.nom_fr), par.id nulls first, c.position, c.nom_fr)
                            from public.categories c
                            left join public.categories par on par.boutique_id = c.boutique_id and par.id = c.parent_id
                           where c.boutique_id = p_boutique_id), '[]'::jsonb),
    'mouvements', coalesce((select jsonb_agg(m order by m ->> 'le' desc)
                            from (select jsonb_build_object(
                                           'le', s.created_at, 'sku', v.sku,
                                           'libelle', private.libelle_variante(p_boutique_id, v_p.id, v.options),
                                           'delta', s.delta, 'stock_apres', s.stock_apres, 'motif', s.motif, 'commentaire', s.commentaire,
                                           'commande', (select c.numero from public.commandes c where c.boutique_id = s.boutique_id and c.id = s.commande_id),
                                           'auteur', (select u.email from auth.users u where u.id = s.auteur_id)) as m
                                    from public.stock_mouvements s
                                    join public.variantes v on v.boutique_id = s.boutique_id and v.id = s.variante_id
                                   where s.boutique_id = p_boutique_id and v.produit_id = v_p.id
                                   order by s.created_at desc
                                   limit 30) derniers), '[]'::jsonb)
  ) into v_sortie;
  return v_sortie;
end;
$$;

-- La copie d'un produit garde son taux.
create or replace function public.gestion_dupliquer_produit(p_boutique_id uuid, p_produit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p    public.produits;
  v_id   uuid;
  v_nom  text;
  v_slug text;
  v_n    integer := 1;
  v_var  public.variantes;
  v_sku  text;
  v_k    integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_p from public.produits p where p.boutique_id = p_boutique_id and p.id = p_produit_id;
  if not found then
    raise exception 'Produit introuvable' using errcode = 'no_data_found', hint = 'produit';
  end if;

  v_nom := left(v_p.nom_fr, 192) || ' (copie)';
  v_slug := left(v_p.slug, 70) || '-copie';
  while exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := left(v_p.slug, 70) || '-copie-' || v_n;
  end loop;

  insert into public.produits (boutique_id, slug, nom_fr, nom_ar, description_fr, description_ar, marque,
                               categorie_id, prix_min_millimes, publie, mis_en_avant, caracteristiques, tva)
  values (p_boutique_id, v_slug, v_nom, v_p.nom_ar, v_p.description_fr, v_p.description_ar, v_p.marque,
          v_p.categorie_id, v_p.prix_min_millimes, false, false, v_p.caracteristiques, v_p.tva)
  returning id into v_id;

  insert into public.produit_options (boutique_id, produit_id, cle, label_fr, label_ar, position)
  select p_boutique_id, v_id, o.cle, o.label_fr, o.label_ar, o.position
  from public.produit_options o where o.boutique_id = p_boutique_id and o.produit_id = p_produit_id;

  for v_var in select * from public.variantes v where v.boutique_id = p_boutique_id and v.produit_id = p_produit_id order by v.position, v.created_at loop
    v_k := 2;
    v_sku := left(v_var.sku, 57) || '-' || v_k;
    while exists (select 1 from public.variantes v where v.boutique_id = p_boutique_id and v.sku = v_sku) loop
      v_k := v_k + 1;
      v_sku := left(v_var.sku, 57) || '-' || v_k;
    end loop;
    insert into public.variantes (boutique_id, produit_id, sku, options, prix_millimes, stock, seuil_alerte_stock,
                                  poids_grammes, actif, position, quantite_min)
    values (p_boutique_id, v_id, v_sku, v_var.options, v_var.prix_millimes, 0, v_var.seuil_alerte_stock,
            v_var.poids_grammes, v_var.actif, v_var.position, v_var.quantite_min);
  end loop;

  insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes)
  select p_boutique_id, v_id, q.quantite, q.prix_millimes
  from public.prix_quantite q where q.boutique_id = p_boutique_id and q.produit_id = p_produit_id;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'nom', v_nom);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. SkanFact : le taux de chaque ligne (null : celui choisi dans la connexion)
-- ---------------------------------------------------------------------
create or replace function public.skanfact_file(p_boutique_id uuid, p_numero text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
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
        'commande', jsonb_build_object(
          'id', k.id, 'numero', k.numero, 'statut', k.statut, 'mode_paiement', k.mode_paiement, 'statut_paiement', k.statut_paiement,
          'client_id', k.client_id, 'nom', k.contact_nom, 'telephone', k.contact_telephone, 'email', k.contact_email,
          'adresse', case when k.facturation -> 'adresse' is not null and jsonb_typeof(k.facturation -> 'adresse') = 'object'
                       then concat_ws(', ', k.facturation #>> '{adresse,ligne1}', k.facturation #>> '{adresse,code_postal}', k.facturation #>> '{adresse,ville}')
                       else concat_ws(', ', k.livraison_ligne1, k.livraison_ligne2, k.livraison_code_postal, k.livraison_ville, k.livraison_gouvernorat) end,
          'matricule', coalesce(k.facturation ->> 'matricule_fiscal',
                                (select cp.matricule_fiscal from public.comptes_pro cp
                                  where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'raison_sociale', coalesce(k.facturation ->> 'raison_sociale',
                                     (select cp.raison_sociale from public.comptes_pro cp
                                       where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'frais', k.frais_livraison_millimes, 'remise', k.remise_millimes, 'total', k.total_millimes),
        'lignes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'designation', concat_ws(' — ', l.produit_nom, nullif(btrim(l.variante_libelle), '')),
                                                                'code', nullif(btrim(l.sku), ''), 'quantite', l.quantite,
                                                                'prix', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes,
                                                                'tva', private.tva_ligne(l.boutique_id, l.tva, l.variante_id, private.tva_defaut(p_boutique_id))::text)
                                              order by l.created_at, l.produit_nom, l.variante_libelle, l.id)
                              from public.commande_lignes l where l.boutique_id = k.boutique_id and l.commande_id = k.id), '[]'::jsonb),
        'sav_ligne', (select s.ligne_id from public.sav_demandes s where s.id = e.sav_id),
        -- Un retour du client après la livraison : ce qui a été rendu, et les pièces.
        'retour_client', (select jsonb_build_object('montant', r.montant_millimes, 'mode', r.mode,
                                   'lignes', coalesce((select jsonb_agg(jsonb_build_object('ligne_id', rt.ligne_id, 'quantite', rt.quantite) order by rt.created_at, rt.id)
                                                         from public.commande_retours rt
                                                        where rt.boutique_id = r.boutique_id and rt.remboursement_id = r.id), '[]'::jsonb))
                            from public.commande_remboursements r
                           where r.boutique_id = e.boutique_id and r.id = e.remboursement_id))
      order by e.cree_le, case e.genre when 'facture' then 0 when 'paiement' then 1 else 2 end, e.id)
      from public.skanfact_envois e join public.commandes k on k.boutique_id = e.boutique_id and k.id = e.commande_id
     where e.boutique_id = p_boutique_id and e.etat = 'a_envoyer' and e.entreprise = c.entreprise
       and e.prochain_essai <= now() and (p_numero is null or k.numero = p_numero)), '[]'::jsonb))
  from plateforme.skanfact_connexions c
  where c.boutique_id = p_boutique_id and c.etat = 'connectee' and c.tva_produits is not null and c.tva_livraison is not null
    and private.skanfact_actif(p_boutique_id);
$$;

-- ---------------------------------------------------------------------
-- 5. Le devis : le taux de chaque ligne, celui de la livraison, et si le client est un professionnel
-- ---------------------------------------------------------------------
create or replace function public.gestion_devis(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_d public.devis;
begin
  perform private.catalogue_exige(p_boutique_id);
  perform private.exige_fichier_clients(p_boutique_id);
  select * into v_d from public.devis d where d.boutique_id = p_boutique_id and d.numero = p_numero;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'numero', v_d.numero, 'statut', private.statut_devis(v_d.statut, v_d.valide_jusqu_au), 'version', v_d.updated_at,
    'cree_le', v_d.created_at, 'envoye_le', v_d.envoye_le, 'valide_jusqu_au', v_d.valide_jusqu_au, 'clos_le', v_d.clos_le,
    'envoye_par', (select u.email from auth.users u where u.id = v_d.envoye_par),
    'message', v_d.message, 'note', v_d.note_boutique, 'motif', v_d.motif,
    'frais_livraison_millimes', v_d.frais_livraison_millimes, 'tva_livraison', private.tva_livraison(p_boutique_id),
    'total_millimes', private.total_devis(p_boutique_id, v_d.id),
    'commande', (select c.numero from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id),
    'client', (select jsonb_build_object(
                 'id', cl.id, 'nom', cl.nom, 'telephone', cl.telephone, 'commandes', cl.nb_commandes, 'refus', cl.nb_refus,
                 'niveau_risque', cl.niveau_risque,
                 'pro', (select cp.raison_sociale from public.comptes_pro cp
                          where cp.boutique_id = cl.boutique_id and cp.client_id = cl.id and cp.statut = 'valide'))
                 from public.clients cl where cl.boutique_id = p_boutique_id and cl.id = v_d.client_id),
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'sku', l.sku,
               'quantite', l.quantite, 'prix_catalogue_millimes', l.prix_catalogue_millimes,
               'prix_actuel_millimes', v.prix_millimes, 'prix_pro_millimes', pp.prix_millimes,
               'prix_devis_millimes', l.prix_devis_millimes, 'stock', v.stock, 'en_vente', v.actif and p.publie,
               'produit_id', v.produit_id,
               'tva', coalesce(p.tva, private.tva_defaut(p_boutique_id)))
             order by l.position)
        from public.devis_lignes l
        join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
        join public.produits  p on p.boutique_id = v.boutique_id and p.id = v.produit_id
        left join public.prix_pro pp on pp.boutique_id = v.boutique_id and pp.variante_id = v.id
       where l.boutique_id = p_boutique_id and l.devis_id = v_d.id), '[]'::jsonb),
    'journal', coalesce((
      select jsonb_agg(jsonb_build_object('le', ja.at, 'action', ja.action, 'apres', ja.apres,
                                          'auteur', (select u.email from auth.users u where u.id = ja.acteur))
             order by ja.at desc)
        from plateforme.journal_audit ja
       where ja.boutique_id = p_boutique_id and ja.action like 'devis.%' and ja.cible = v_d.numero), '[]'::jsonb));
end;
$$;

create or replace function public.mes_devis(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x ->> 'cree_le' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
             'numero', d.numero, 'statut', private.statut_devis(d.statut, d.valide_jusqu_au),
             'cree_le', d.created_at, 'envoye_le', d.envoye_le, 'valide_jusqu_au', d.valide_jusqu_au,
             'message', d.message, 'motif', case when d.statut in ('refuse', 'annule') then d.motif end,
             'note', case when d.statut <> 'demande' then d.note_boutique end,
             'frais_livraison_millimes', case when d.statut <> 'demande' then d.frais_livraison_millimes end,
             'total_millimes', case when d.statut <> 'demande' then private.total_devis(d.boutique_id, d.id) end,
             -- Une société raisonne en hors taxe : son devis dit HT, TVA et TTC quand les taux sont connus.
             'pro', exists (select 1 from public.comptes_pro cp
                             where cp.boutique_id = d.boutique_id and cp.client_id = d.client_id and cp.statut = 'valide'),
             'tva_livraison', private.tva_livraison(d.boutique_id),
             'commande', (select c.numero from public.commandes c where c.boutique_id = d.boutique_id and c.id = d.commande_id),
             'lignes', (select jsonb_agg(jsonb_build_object(
                                 'variante_id', l.variante_id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle,
                                 'sku', l.sku, 'quantite', l.quantite,
                                 'prix_millimes', case when d.statut <> 'demande' then l.prix_devis_millimes end,
                                 'prix_catalogue_millimes', l.prix_catalogue_millimes,
                                 'tva', private.tva_ligne(l.boutique_id, null, l.variante_id, private.tva_defaut(l.boutique_id)),
                                 'image', (select coalesce(v.image_chemin,
                                                  (select i.chemin from public.produit_images i
                                                    where i.boutique_id = v.boutique_id and i.produit_id = v.produit_id
                                                    order by (i.variante_id is not distinct from v.id) desc, i.position, i.created_at limit 1))
                                             from public.variantes v where v.boutique_id = l.boutique_id and v.id = l.variante_id),
                                 'produit_slug', (select p.slug from public.variantes v
                                                    join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
                                                   where v.boutique_id = l.boutique_id and v.id = l.variante_id))
                               order by l.position)
                          from public.devis_lignes l where l.boutique_id = d.boutique_id and l.devis_id = d.id)) as x
      from public.devis d
      join public.clients cl on cl.boutique_id = d.boutique_id and cl.id = d.client_id
     where d.boutique_id = p_boutique_id and cl.user_id = auth.uid() and auth.uid() is not null
       and private.devis_actif(p_boutique_id)
     order by d.created_at desc
     limit 20
  ) q
$$;
