-- =====================================================================
-- SkanEcom — LES GESTES DE BASE QUI MANQUAIENT (revue du backoffice, 02/12/2026)
-- =====================================================================
--
-- Une revue du backoffice « vue par un commerçant » a relevé des gestes
-- simples qu'on ne pouvait pas faire :
--   · retirer une déclinaison créée par erreur (« XXL » au lieu de « XL ») ;
--   · retirer un fournisseur créé en double ;
--   · enregistrer un client avant sa première commande, corriger son nom,
--     son numéro, son e-mail ;
--   · revenir sur un panier « ignoré » par erreur.
--
-- Même règle que pour un produit : ce qui a été VENDU ne bouge pas (les
-- lignes de commande gardent nom, référence et prix), et un geste est
-- REFUSÉ, avec sa raison, tant que la chose est engagée ailleurs.


-- ---------------------------------------------------------------------
-- 1. Supprimer une déclinaison
-- ---------------------------------------------------------------------
create function public.gestion_supprimer_declinaison(p_boutique_id uuid, p_variante_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_v       public.variantes;
  v_nom     text;
  v_libelle text;
  v_n       integer;
  v_liste   text;
  v_fichier text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_v from public.variantes x where x.boutique_id = p_boutique_id and x.id = p_variante_id for update;
  if not found then
    raise exception 'Déclinaison introuvable' using errcode = 'no_data_found', hint = 'variante';
  end if;
  if (select count(*) from public.variantes x where x.boutique_id = p_boutique_id and x.produit_id = v_v.produit_id) <= 1 then
    raise exception 'C''est la seule déclinaison de ce produit : un produit en garde toujours une. Pour tout retirer, supprimez le produit'
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  v_libelle := coalesce(nullif(private.libelle_variante(p_boutique_id, v_v.produit_id, v_v.options), ''), v_v.sku, 'la déclinaison');
  select coalesce(p.nom_fr, p.nom_ar, p.slug) into v_nom from public.produits p where p.boutique_id = p_boutique_id and p.id = v_v.produit_id;

  -- Une commande en cours : son annulation ou son refus doit pouvoir rendre la pièce au stock.
  select count(*), string_agg(x.numero, ', ') into v_n, v_liste
    from (select distinct c.numero
            from public.commandes c
            join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id
           where c.boutique_id = p_boutique_id and l.variante_id = p_variante_id
             and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')
           order by c.numero desc limit 3) x;
  if v_n > 0 then
    raise exception '« % » est dans % en cours (%) : attendez qu''elle soit livrée ou annulée, ou décochez seulement « En vente »',
      v_libelle, case when v_n > 1 then 'des commandes' else 'une commande' end, v_liste
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  select count(*), string_agg(x.numero, ', ') into v_n, v_liste
    from (select distinct d.numero
            from public.devis d
            join public.devis_lignes l on l.boutique_id = d.boutique_id and l.devis_id = d.id
           where d.boutique_id = p_boutique_id and l.variante_id = p_variante_id
             and private.statut_devis(d.statut, d.valide_jusqu_au) in ('demande', 'envoye')
           order by d.numero desc limit 3) x;
  if v_n > 0 then
    raise exception '« % » est dans un devis en cours (%) : répondez-y ou annulez-le d''abord', v_libelle, v_liste
      using errcode = 'check_violation', hint = 'retenu';
  end if;

  delete from public.variantes x where x.boutique_id = p_boutique_id and x.id = p_variante_id;

  -- Sa photo quitte le dépôt si plus rien ne la montre.
  if v_v.image_chemin is not null
     and not exists (select 1 from public.produit_images i where i.chemin = v_v.image_chemin)
     and not exists (select 1 from public.variantes x where x.image_chemin = v_v.image_chemin)
     and not exists (select 1 from public.categories k where k.image_chemin = v_v.image_chemin)
     and not exists (select 1 from public.themes t where position(v_v.image_chemin in t.sections::text) > 0)
     and not exists (select 1 from public.themes_brouillons b where position(v_v.image_chemin in b.contenu::text) > 0) then
    v_fichier := v_v.image_chemin;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'declinaison.supprimer', v_nom || ' · ' || v_libelle,
    jsonb_build_object('produit', v_v.produit_id, 'sku', v_v.sku, 'stock', v_v.stock, 'prix', v_v.prix_millimes), null);
  return jsonb_build_object('produit', v_nom, 'libelle', v_libelle, 'stock', v_v.stock,
    'fichiers', case when v_fichier is null then '[]'::jsonb else jsonb_build_array(v_fichier) end);
end;
$$;
comment on function public.gestion_supprimer_declinaison(uuid, uuid) is
  'Supprime une déclinaison (propriétaire, administrateur) : son stock, son journal et son code-barres partent ; les lignes des commandes closes restent. Refusé pour la dernière déclinaison d''un produit, ou tant qu''elle est dans une commande ou un devis en cours.';

revoke execute on function public.gestion_supprimer_declinaison(uuid, uuid) from public, anon;
grant  execute on function public.gestion_supprimer_declinaison(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 2. Supprimer un fournisseur
-- ---------------------------------------------------------------------
create function public.gestion_supprimer_fournisseur(p_boutique_id uuid, p_fournisseur_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_f public.fournisseurs;
  v_n integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_f from public.fournisseurs f where f.boutique_id = p_boutique_id and f.id = p_fournisseur_id for update;
  if not found then
    raise exception 'Fournisseur introuvable' using errcode = 'no_data_found', hint = 'fournisseur';
  end if;
  -- Ses arrivages gardent son nom : on ne retire qu'un fournisseur qui n'a rien livré ni rien en route.
  select count(*) into v_n from public.arrivages a where a.boutique_id = p_boutique_id and a.fournisseur_id = p_fournisseur_id;
  if v_n > 0 then
    raise exception '« % » a % à son nom : l''historique des achats le garde. Vous pouvez le renommer', v_f.nom,
      case when v_n > 1 then v_n || ' arrivages' else 'un arrivage' end
      using errcode = 'check_violation', hint = 'retenu';
  end if;
  delete from public.fournisseurs f where f.boutique_id = p_boutique_id and f.id = p_fournisseur_id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'fournisseur.supprimer', v_f.nom, null, null);
  return jsonb_build_object('nom', v_f.nom);
end;
$$;
comment on function public.gestion_supprimer_fournisseur(uuid, uuid) is
  'Retire un fournisseur (propriétaire, administrateur) qui n''a aucun arrivage à son nom (créé en double, par erreur).';

revoke execute on function public.gestion_supprimer_fournisseur(uuid, uuid) from public, anon;
grant  execute on function public.gestion_supprimer_fournisseur(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 3. Créer un client, corriger ses coordonnées
-- ---------------------------------------------------------------------
-- p_client_id nul : un nouveau client (rencontré au magasin, au téléphone), avant sa première commande.
-- Sinon : corriger son nom, son numéro, son e-mail. Un client qui a un COMPTE sur la vitrine se
-- connecte avec son numéro et gère lui-même numéro et e-mail (« Mon compte ») : l'équipe ne corrige
-- que son nom. Les commandes passées gardent les coordonnées de leur jour.
create function public.gestion_enregistrer_client(p_boutique_id uuid, p_client_id uuid, p_nom text, p_telephone text, p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c     public.clients;
  v_nom   text := nullif(btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')), '');
  v_tel   text := private.telephone_tunisien(p_telephone);
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_autre text;
  v_id    uuid;
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  if v_nom is null or length(v_nom) < 2 or length(v_nom) > 80 then
    raise exception 'Le nom du client : de 2 à 80 caractères' using errcode = 'check_violation', hint = 'nom';
  end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Adresse e-mail illisible' using errcode = 'check_violation', hint = 'email';
  end if;

  if p_client_id is null then
    if v_tel is null then
      raise exception 'Numéro illisible : huit chiffres, par exemple 20 123 456' using errcode = 'check_violation', hint = 'telephone';
    end if;
    select c.nom into v_autre from public.clients c where c.boutique_id = p_boutique_id and c.telephone = v_tel order by c.created_at limit 1;
    if found then
      raise exception 'Ce numéro est déjà celui d''un client de la boutique%', coalesce(' : ' || v_autre, '')
        using errcode = 'unique_violation', hint = 'double';
    end if;
    insert into public.clients (boutique_id, nom, telephone, email) values (p_boutique_id, v_nom, v_tel, v_email) returning id into v_id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'client.creer', v_nom, null, jsonb_build_object('telephone', v_tel));
    return jsonb_build_object('id', v_id, 'cree', true, 'nom', v_nom);
  end if;

  select * into v_c from public.clients c where c.boutique_id = p_boutique_id and c.id = p_client_id for update;
  if not found then
    raise exception 'Client introuvable' using errcode = 'no_data_found', hint = 'client';
  end if;
  if v_c.user_id is not null then
    -- Son compte : il se connecte avec ce numéro, et change lui-même numéro et e-mail.
    if (v_tel is not null and v_tel <> v_c.telephone) or (p_email is not null and v_email is distinct from nullif(lower(btrim(coalesce(v_c.email, ''))), '')) then
      raise exception 'Ce client a un compte sur votre vitrine : il change lui-même son numéro et son e-mail, dans « Mon compte ». Vous pouvez corriger son nom'
        using errcode = 'check_violation', hint = 'compte';
    end if;
    v_tel := v_c.telephone;
    v_email := v_c.email;
  else
    if v_tel is null then
      raise exception 'Numéro illisible : huit chiffres, par exemple 20 123 456' using errcode = 'check_violation', hint = 'telephone';
    end if;
    if v_tel <> v_c.telephone then
      select c.nom into v_autre from public.clients c
       where c.boutique_id = p_boutique_id and c.telephone = v_tel and c.id <> v_c.id order by c.created_at limit 1;
      if found then
        raise exception 'Ce numéro est déjà celui d''un autre client de la boutique%', coalesce(' : ' || v_autre, '')
          using errcode = 'unique_violation', hint = 'double';
      end if;
    end if;
  end if;
  if v_nom is not distinct from v_c.nom and v_tel = v_c.telephone and v_email is not distinct from v_c.email then
    return jsonb_build_object('id', v_c.id, 'cree', false, 'nom', v_nom, 'inchange', true);
  end if;
  update public.clients set nom = v_nom, telephone = v_tel, email = v_email where boutique_id = p_boutique_id and id = v_c.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'client.modifier', v_nom,
    jsonb_build_object('nom', v_c.nom, 'telephone', v_c.telephone, 'email', v_c.email),
    jsonb_build_object('nom', v_nom, 'telephone', v_tel, 'email', v_email));
  return jsonb_build_object('id', v_c.id, 'cree', false, 'nom', v_nom);
end;
$$;
comment on function public.gestion_enregistrer_client(uuid, uuid, text, text, text) is
  'Crée un client (identifiant nul) ou corrige son nom, son numéro, son e-mail (propriétaire, administrateur, confirmation). Un numéro ne sert qu''à un client ; un client qui a un compte garde son numéro et son e-mail. Les commandes passées ne changent pas.';

revoke execute on function public.gestion_enregistrer_client(uuid, uuid, text, text, text) from public, anon;
grant  execute on function public.gestion_enregistrer_client(uuid, uuid, text, text, text) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Revenir sur un panier ignoré
-- ---------------------------------------------------------------------
create function public.gestion_reprendre_panier(p_boutique_id uuid, p_panier_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.paniers_suivis;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select p.* into v_p from public.paniers_suivis p where p.boutique_id = p_boutique_id and p.id = p_panier_id for update;
  if not found then
    raise exception 'Ce panier n''est plus gardé' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  if v_p.ignore_le is null then
    return;
  end if;
  update public.paniers_suivis set ignore_le = null where id = v_p.id;
  perform private.console_trace(auth.uid(), p_boutique_id, 'panier.reprendre', v_p.id::text, null, null);
end;
$$;
comment on function public.gestion_reprendre_panier(uuid, uuid) is
  'Annule « Ignorer » sur un panier abandonné (propriétaire, administrateur, confirmation) : il revient parmi ceux à relancer.';

revoke execute on function public.gestion_reprendre_panier(uuid, uuid) from public, anon;
grant  execute on function public.gestion_reprendre_panier(uuid, uuid) to authenticated;
