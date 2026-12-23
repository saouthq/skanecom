-- =====================================================================
-- SkanEcom — L'ÉCRAN DU DEVIS (alpha, Mourad, N038)
-- =====================================================================
--
-- « 60 pièces demandées, 10 en stock : c'est écrit en petit, rien n'arrête. Une
-- société raisonne en HT. » public.gestion_devis rend de quoi répondre au
-- téléphone, ligne par ligne :
--
--   · le stock, lieu par lieu quand la boutique en a plusieurs, et ce qui est
--     attendu (les arrivages annoncés, leur date, leur quantité) ;
--   · le prix d'achat, à qui le voit déjà (la direction, si la boutique suit
--     ses achats) : la marge se lit hors taxe, comme sur une commande ;
--   · le règlement convenu, celui du client d'office, et si la boutique fait
--     des échéances ;
--   · qui l'a fait, l'accord noté, et le lien du client (à la direction).
--
-- La liste montre le total transport compris ; « Acceptés » réunit les
-- commandes nées d'un devis et les accords qui attendent leurs pièces, qu'
-- « Aujourd'hui » rappelle.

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
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- Où sont les pièces d'une version, et ce qui en est attendu. null : un seul lieu.
create function private.stock_par_lieu(p_boutique_id uuid, p_variante_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.choix_lieux(p_boutique_id) is not null then coalesce((
    select jsonb_agg(jsonb_build_object('nom', x.nom, 'quantite', s.quantite) order by x.position, x.created_at)
      from public.stock_lieux s join public.lieux_stock x on x.boutique_id = s.boutique_id and x.id = s.lieu_id
     where s.boutique_id = p_boutique_id and s.variante_id = p_variante_id and s.quantite > 0), '[]'::jsonb) end;
$$;
create function private.pieces_attendues(p_boutique_id uuid, p_variante_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('nom', a.nom, 'date_prevue', a.date_prevue, 'quantite', al.quantite) order by a.date_prevue, a.created_at), '[]'::jsonb)
    from public.arrivage_lignes al
    join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id and a.statut = 'attendu'
   where al.boutique_id = p_boutique_id and al.variante_id = p_variante_id;
$$;
revoke execute on function private.stock_par_lieu(uuid, uuid), private.pieces_attendues(uuid, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_devis(uuid, text)',
  $a$declare
  v_d public.devis;
begin$a$, $b$declare
  v_d         public.devis;
  v_direction boolean := private.est_membre(p_boutique_id, '{proprietaire,admin}');
  v_achats    boolean := private.est_membre(p_boutique_id, '{proprietaire,admin}') and private.achats_actif(p_boutique_id);
begin$b$,
  $a$    'message', v_d.message, 'note', v_d.note_boutique,$a$,
  $b$    'origine', v_d.origine, 'cree_par', (select u.email from auth.users u where u.id = v_d.cree_par), 'a_moi', v_d.cree_par = auth.uid(),
    'marge', v_achats,
    'reglement', case when v_d.reglement_moyen is not null then jsonb_build_object('moyen', v_d.reglement_moyen, 'delai', v_d.reglement_delai, 'date', v_d.reglement_date) end,
    'accord', case when v_d.accord_le is not null then jsonb_build_object('le', v_d.accord_le, 'par', v_d.accord_par) || coalesce(v_d.accord, '{}'::jsonb) end,
    -- Le lien du client : à qui peut l'envoyer.
    'jeton', case when v_direction and v_d.statut in ('envoye', 'accorde') then (select l.jeton from private.devis_liens l where l.devis_id = v_d.id) end,
    'vitrine_ouverte', (select b.statut = 'active' from plateforme.boutiques b where b.id = p_boutique_id),
    -- Comment la commande peut partir, si l'équipe note l'accord au téléphone : les choix de la saisie.
    'remise', case when v_d.statut in ('demande', 'envoye', 'accorde') then jsonb_build_object(
      'retrait', private.retrait_propose(p_boutique_id),
      'magasins', case when private.retrait_propose(p_boutique_id) is not null then private.a_moi_seul(p_boutique_id, private.magasins_ouverts(p_boutique_id)) end,
      'lieux', private.a_moi_seul(p_boutique_id, private.lieux_du_panier(p_boutique_id, '[]'))) end,
    'message', v_d.message, 'note', v_d.note_boutique,$b$,
  $a$                 'niveau_risque', cl.niveau_risque,$a$,
  $b$                 'niveau_risque', cl.niveau_risque, 'compte', cl.user_id is not null, 'note', nullif(btrim(coalesce(cl.note_interne, '')), ''),
                 'echeance', private.echeance_active(p_boutique_id), 'reglement', private.reglement_du_client(p_boutique_id, cl.id), 'du', private.du_par_client(p_boutique_id, cl.id),
                 'adresse', (select jsonb_build_object('ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville, 'gouvernorat', c.livraison_gouvernorat, 'code_postal', c.livraison_code_postal)
                               from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id and c.mode_livraison = 'domicile' order by c.created_at desc limit 1),$b$,
  $a$'produit_id', v.produit_id,$a$,
  $b$'produit_id', v.produit_id, 'variante_id', v.id, 'quantite_min', coalesce(v.quantite_min, 1),
               'lieux', private.stock_par_lieu(p_boutique_id, v.id), 'attendu', private.pieces_attendues(p_boutique_id, v.id),
               'achat_millimes', case when v_achats then (select k.prix_achat_millimes from public.couts_variantes k where k.boutique_id = v.boutique_id and k.variante_id = v.id) end,$b$);

-- Le catalogue d'un devis : celui de la saisie, avec la TVA, le prix pro et (à la direction) le prix d'achat de
-- chaque article, son stock par lieu et ce qui est attendu : ce qui manque se voit en composant la liste.
create function public.gestion_devis_catalogue(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_achats boolean := private.est_membre(p_boutique_id, '{proprietaire,admin}') and private.achats_actif(p_boutique_id);
  v_defaut smallint := private.tva_defaut(p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  if not private.devis_actif(p_boutique_id) then
    raise exception 'Le module des devis n''est pas actif' using errcode = 'check_violation', hint = 'module';
  end if;
  return jsonb_build_object(
    'direction', private.est_membre(p_boutique_id, '{proprietaire,admin}'), 'marge', v_achats,
    'pro', private.comptes_pro_actif(p_boutique_id), 'echeance', private.echeance_active(p_boutique_id),
    'tva_livraison', private.tva_livraison(p_boutique_id), 'verification', private.reglage(p_boutique_id, 'compte.verification') #>> '{}',
    'statut', (select b.statut from plateforme.boutiques b where b.id = p_boutique_id),
    'produits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'nom', coalesce(p.nom_fr, p.nom_ar), 'marque', p.marque, 'tva', coalesce(p.tva, v_defaut),
               'image', (select i.chemin from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id order by i.position, i.created_at limit 1),
               'variantes', (select jsonb_agg(jsonb_build_object(
                                      'id', v.id, 'sku', v.sku, 'stock', v.stock, 'prix_millimes', v.prix_millimes, 'quantite_min', coalesce(v.quantite_min, 1),
                                      'image', v.image_chemin, 'libelle', private.libelle_variante(p.boutique_id, p.id, v.options),
                                      'prix_pro_millimes', (select pp.prix_millimes from public.prix_pro pp where pp.boutique_id = v.boutique_id and pp.variante_id = v.id),
                                      'achat_millimes', case when v_achats then (select k.prix_achat_millimes from public.couts_variantes k where k.boutique_id = v.boutique_id and k.variante_id = v.id) end)
                                    order by v.position, v.sku)
                               from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif))
             order by coalesce(p.nom_fr, p.nom_ar) collate pg_catalog."fr-x-icu", p.id)
        from public.produits p
       where p.boutique_id = p_boutique_id and p.publie
         and exists (select 1 from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif)), '[]'::jsonb));
end;
$$;

-- Où trouver ce qui manque : demandé pour les seules lignes qui manquent (la liste entière serait lourde).
create function public.gestion_devis_stock(p_boutique_id uuid, p_variantes uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  return coalesce((
    select jsonb_object_agg(v.id, jsonb_build_object('stock', v.stock, 'lieux', private.stock_par_lieu(p_boutique_id, v.id), 'attendu', private.pieces_attendues(p_boutique_id, v.id)))
      from public.variantes v where v.boutique_id = p_boutique_id and v.id = any (p_variantes[1:60])), '{}'::jsonb);
end;
$$;

-- Le client d'un devis ou d'un compte professionnel, cherché par son nom, sa société, son numéro ou son e-mail.
create function public.gestion_chercher_client(p_boutique_id uuid, p_recherche text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q        text := nullif(btrim(coalesce(p_recherche, '')), '');
  v_chiffres text := nullif(regexp_replace(coalesce(p_recherche, ''), '\D', '', 'g'), '');
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  if v_q is null or char_length(v_q) < 2 then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', x.id, 'nom', private.nom_du_client(x.cl), 'raison_sociale', private.raison_du_client(x.cl), 'telephone', x.telephone, 'email', x.email,
             'compte', x.user_id is not null, 'nb_commandes', x.nb_commandes, 'nb_refus', x.nb_refus, 'niveau_risque', x.niveau_risque,
             'pro', (select cp.raison_sociale from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.client_id = x.id and cp.statut = 'valide' and private.comptes_pro_actif(p_boutique_id)),
             'reglement', private.reglement_du_client(p_boutique_id, x.id), 'du', private.du_par_client(p_boutique_id, x.id))
           order by x.rang, x.nb_commandes desc, x.created_at)
      from (select c.*, c as cl,
                   case when public.sans_accents(private.nom_du_client(c)) ilike public.sans_accents(v_q) || '%' then 0 else 1 end as rang
              from public.clients c
             where c.boutique_id = p_boutique_id
               and (public.sans_accents(c.nom) ilike '%' || public.sans_accents(v_q) || '%'
                    or public.sans_accents(private.raison_du_client(c)) ilike '%' || public.sans_accents(v_q) || '%'
                    or c.email ilike '%' || v_q || '%'
                    or (char_length(v_chiffres) >= 3 and c.telephone like '%' || v_chiffres || '%'))
             order by rang, c.nb_commandes desc, c.created_at limit 8) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_devis_catalogue(uuid), public.gestion_devis_stock(uuid, uuid[]), public.gestion_chercher_client(uuid, text) from public, anon;
grant execute on function public.gestion_devis_catalogue(uuid), public.gestion_devis_stock(uuid, uuid[]), public.gestion_chercher_client(uuid, text) to authenticated, service_role;

-- La liste : le total du client (transport compris), qui a fait le devis, les accords qui attendent leurs pièces.
select pg_temp.retouche('public.gestion_liste_devis(uuid, text, integer, integer)',
  $a$when 'acceptes'   then b.lu = 'accepte'$a$, $b$when 'acceptes'   then b.lu in ('accepte', 'accorde')$b$,
  $a$count(*) filter (where b.lu = 'accepte'),$a$, $b$count(*) filter (where b.lu in ('accepte', 'accorde')),$b$,
  -- Un accord qui attend passe devant les commandes déjà nées.
  $a$order by case when p_filtre = 'a_chiffrer' then c.created_at end,$a$, $b$order by case when p_filtre = 'a_chiffrer' then c.created_at end, c.statut <> 'accorde',$b$,
  $a$'message', b.message,$a$, $b$'message', b.message, 'origine', b.origine, 'frais_livraison_millimes', b.frais_livraison_millimes,$b$);
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$      'avis',        case when v_base and private.avis_actif(p_boutique_id) then$a$,
  $b$      -- Le client a dit oui, des pièces manquaient : la commande reste à créer.
      'devis_accordes', case when v_base and private.devis_actif(p_boutique_id) then
                       (select count(*) from public.devis d where d.boutique_id = p_boutique_id and d.statut = 'accorde') end,
      'avis',        case when v_base and private.avis_actif(p_boutique_id) then$b$);
