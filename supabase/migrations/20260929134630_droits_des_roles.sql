-- =====================================================================
-- SkanEcom — DEUX RÔLES DE PLUS : COMPTABILITÉ ET MAGASIN (2/2, leurs droits)
-- =====================================================================
--
-- COMPTABILITÉ (comptable) : lit les commandes, enregistre les encaissements et
-- les règlements, sort les factures, les reçus et les exports. Ni prix d'achat,
-- ni marges, ni réglages, ni vitrine, ni catalogue.
-- MAGASIN (vendeur) : saisit une vente au comptoir, prépare, remet les retraits,
-- bouge le stock. Ni confirmation, ni fichier clients, ni réglages, ni vitrine.
--
-- FERMÉ PAR DÉFAUT. Jusqu'ici, une fonction sans liste de rôles (« un membre de la
-- boutique ») s'ouvrait à tous les rôles présents et à venir : 104 fonctions, et 52
-- politiques de lecture. Ajouter un rôle lui aurait ouvert les clients, les devis, les
-- avis, les réglages, sans que personne ne le décide. Désormais « un membre », ce
-- sont les CINQ rôles d'origine ; un rôle venu ensuite n'entre que là où il est nommé.
-- Rien ne change donc pour les cinq premiers (le relevé rôle par rôle de toutes les
-- fonctions gestion_* est joué par supabase/tests/266, avant comme après).
--
-- Ce qui s'ouvre est écrit ci-dessous, fonction par fonction, par trois « volets » :
-- ce que toute l'équipe lit, les commandes, le catalogue et le stock.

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

-- Ouvre une lecture « à tout membre » aux rôles d'un volet (même garde, liste en plus).
create or replace function pg_temp.ouvre(p_volet text, variadic p_fonctions text[])
returns void
language plpgsql
as $$
declare
  v_nom   text;
  v_corps text;
begin
  foreach v_nom in array p_fonctions loop
    v_corps := pg_get_functiondef(v_nom::regproc);
    if (length(v_corps) - length(replace(v_corps, '(p_boutique_id)', ''))) / length('(p_boutique_id)') < 1
       or (select count(*) from regexp_matches(v_corps, 'private\.(catalogue_exige|est_membre)\(p_boutique_id\)', 'g')) <> 1 then
      raise exception '% n''a pas une garde « tout membre », et une seule', v_nom;
    end if;
    execute regexp_replace(v_corps, 'private\.(catalogue_exige|est_membre)\(p_boutique_id\)',
                           format('private.\1(p_boutique_id, private.roles_du_volet(%L))', p_volet));
  end loop;
end;
$$;

-- Ajoute des rôles à la liste qu'une fonction porte déjà (la première, sa garde).
create or replace function pg_temp.ajoute(p_roles text, p_liste text, variadic p_fonctions text[])
returns void
language plpgsql
as $$
declare
  v_nom text;
begin
  foreach v_nom in array p_fonctions loop
    perform pg_temp.retouche((v_nom::regproc)::regprocedure::text, '{' || p_liste || '}''', '{' || p_liste || ',' || p_roles || '}''');
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- « Un membre » : les cinq rôles d'origine, pas un de plus
-- ---------------------------------------------------------------------
create function private.roles_de_base()
returns text[]
language sql
immutable
set search_path = ''
as $$ select '{proprietaire,admin,confirmateur,preparateur,lecture}'::text[] $$;

-- Ce qu'un écran lit, par volet. Un volet inconnu ne rend rien : les cinq d'origine, seulement.
create function private.roles_du_volet(p_volet text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_volet
    -- la coquille du backoffice, l'assistance, le nom des lieux et des collègues
    when 'commun'    then private.roles_de_base() || '{vendeur,comptable}'::text[]
    -- lire une commande, son argent, ses messages, sa facture
    when 'commandes' then private.roles_de_base() || '{vendeur,comptable}'::text[]
    -- lire les articles, leur stock, les arrivages
    when 'catalogue' then private.roles_de_base() || '{vendeur}'::text[]
  end
$$;
revoke execute on function private.roles_de_base(), private.roles_du_volet(text) from public, anon, authenticated;

create or replace function private.est_membre(p_boutique_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Sans liste : les cinq rôles d'origine (un rôle venu ensuite doit être nommé).
  select (exists (
    select 1 from plateforme.membres m
    where m.boutique_id = p_boutique_id
      and m.user_id = auth.uid()
      and m.actif
      and m.role::text = any (coalesce(p_roles, private.roles_de_base()))
  ) and private.session_membre_suffisante())
  or exists (
    select 1 from private.supports_ouverts() s
    where s.boutique_id = p_boutique_id
      and (p_roles is null or s.role = any (p_roles))
  );
$$;

create or replace function private.mes_boutiques(p_roles text[] default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.boutique_id
  from plateforme.membres m
  where m.user_id = auth.uid()
    and m.actif
    and m.role::text = any (coalesce(p_roles, private.roles_de_base()))
    and private.session_membre_suffisante()
  union
  select s.boutique_id
  from private.supports_ouverts() s
  where p_roles is null or s.role = any (p_roles);
$$;


-- ---------------------------------------------------------------------
-- Ce que les deux rôles lisent
-- ---------------------------------------------------------------------
select pg_temp.ouvre('commun',
  'public.gestion_acces_etat', 'public.gestion_annonces', 'public.gestion_fermer_annonce', 'public.gestion_noms_equipe',
  'public.gestion_ticket', 'public.gestion_tickets', 'public.gestion_tickets_etat', 'private.ticket_exige_membre',
  'public.gestion_veille', 'public.gestion_aujourdhui', 'public.gestion_lieux', 'public.gestion_achats_etat',
  -- voir la vitrine derrière sa page d'attente, comme toute l'équipe (…_regard_de_chacun)
  'public.gestion_regard');
-- (le ticket d'un collègue : réservé, et dit tel, à eux aussi)
select pg_temp.retouche('private.ticket_de(uuid, integer)',
  'private.est_membre(p_boutique_id)', 'private.est_membre(p_boutique_id, private.roles_du_volet(''commun''))');
select pg_temp.retouche('public.gestion_suspension(uuid)',
  'private.est_membre(b.id)', 'private.est_membre(b.id, private.roles_du_volet(''commun''))');

select pg_temp.ouvre('commandes',
  'public.gestion_commande', 'public.gestion_liste_commandes', 'public.gestion_echeance_commande', 'public.gestion_facturation',
  'public.gestion_messages_commande', 'public.gestion_numeros_verifies', 'public.gestion_prise_en_charge', 'public.gestion_retours_commande',
  'public.gestion_skanfact_commande', 'public.gestion_skanfact_etat', 'public.gestion_transporteur_branche');

select pg_temp.ouvre('catalogue',
  'public.gestion_bordereaux', 'public.gestion_liste_produits', 'public.gestion_produit', 'public.gestion_fiche_technique',
  'public.gestion_codes_barres', 'public.gestion_trouver_code', 'public.gestion_paliers', 'public.gestion_soldes_du_produit',
  'public.gestion_etat_stock', 'public.gestion_stock_tableau', 'public.gestion_journal_stock', 'public.gestion_inventaire_liste',
  'public.gestion_inventaire_liste_lieu', 'public.gestion_stock_lieux_produit', 'public.gestion_arrivages',
  'public.gestion_origine_variantes', 'public.gestion_cadre', 'public.gestion_stock_a_corriger');

-- La comptabilité ne prend pas une commande en charge : elle n'est pas proposée quand on la confie.
select pg_temp.retouche('public.gestion_prise_en_charge(uuid, text)',
  'm.role <> ''lecture''', 'm.role::text not in (''lecture'', ''comptable'')');

-- Aujourd'hui : les montants pour la comptabilité ; le compte des modules (devis, avis, SAV, comptes pro) et
-- des ruptures seulement à qui ouvre ces écrans.
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  'v_direction boolean;', E'v_direction boolean;\n  v_base      boolean := private.est_membre(p_boutique_id);\n  v_catalogue boolean := private.est_membre(p_boutique_id, private.roles_du_volet(''catalogue''));',
  '''{proprietaire,admin,lecture}''', '''{proprietaire,admin,lecture,comptable}''',
  'case when private.sav_actif(p_boutique_id)', 'case when v_base and private.sav_actif(p_boutique_id)',
  'case when private.devis_actif(p_boutique_id)', 'case when v_base and private.devis_actif(p_boutique_id)',
  'case when private.avis_actif(p_boutique_id)', 'case when v_base and private.avis_actif(p_boutique_id)',
  'case when private.comptes_pro_actif(p_boutique_id)', 'case when v_base and private.comptes_pro_actif(p_boutique_id)',
  'where v.boutique_id = p_boutique_id and v.actif and v.stock <= v.seuil_alerte_stock',
  'where v_catalogue and v.boutique_id = p_boutique_id and v.actif and v.stock <= v.seuil_alerte_stock');


-- ---------------------------------------------------------------------
-- Ce que fait le magasin : vendre au comptoir, préparer, remettre, bouger le stock
-- ---------------------------------------------------------------------
select pg_temp.ajoute('vendeur', 'proprietaire,admin,preparateur',
  'public.gestion_annuler_arrivage', 'public.gestion_enregistrer_arrivage', 'public.gestion_recevoir_arrivage',
  'public.gestion_reception', 'public.gestion_reception_catalogue', 'public.gestion_enregistrer_code_barres',
  'public.gestion_inventaire', 'public.gestion_inventaire_lieu', 'public.gestion_mouvement_stock', 'public.gestion_mouvement_stock_lieu',
  'public.gestion_transferer_lot', 'public.gestion_transferer_stock', 'public.mouvement_stock',
  'public.gestion_expedier', 'public.gestion_expedier_lot', 'public.gestion_colis_a_creer', 'public.gestion_noter_colis');
select pg_temp.ajoute('vendeur', 'proprietaire,admin,confirmateur,preparateur',
  'public.gestion_livrer', 'public.gestion_livrer_lot', 'public.gestion_refuser', 'public.gestion_colis_revenu', 'public.gestion_note',
  'public.gestion_prendre_commande', 'public.gestion_retour_client', 'public.gestion_retour_annulable', 'public.gestion_annuler_retour',
  'public.gestion_defaire_geste', 'public.gestion_geste_defaisable', 'public.gestion_changer_lieu_commande');

-- La saisie d'une vente ; le fichier clients, lui, reste à la direction et à la confirmation.
create or replace function private.saisie_roles()
returns text[]
language sql
immutable
set search_path = ''
as $$ select '{proprietaire,admin,confirmateur,vendeur}'::text[] $$;
select pg_temp.retouche('public.gestion_enregistrer_client(uuid, uuid, text, text, text)',
  'private.saisie_roles()', '''{proprietaire,admin,confirmateur}''');


-- ---------------------------------------------------------------------
-- Ce que fait la comptabilité : encaisser, régler, facturer, exporter
-- ---------------------------------------------------------------------
select pg_temp.ajoute('comptable', 'proprietaire,admin,lecture',
  'public.gestion_encaissements', 'public.gestion_tableau_de_bord', 'public.gestion_objectif', 'public.gestion_chiffres_periode',
  'public.gestion_skanfact', 'public.gestion_skanfact_coupures');
select pg_temp.ajoute('comptable', 'proprietaire,admin',
  'public.gestion_enregistrer_versement', 'public.gestion_annuler_versement', 'public.gestion_paiement_rembourse');
-- (l'écran SkanFact dit le taux de TVA de la boutique, sans le changer)
select pg_temp.retouche('public.gestion_tva_etat(uuid)',
  'private.catalogue_exige(p_boutique_id)', 'private.catalogue_exige(p_boutique_id, private.roles_de_base() || ''{comptable}''::text[])');
-- La facture d'une commande : au nom de qui, et son envoi à SkanFact.
select pg_temp.ajoute('vendeur,comptable', 'proprietaire,admin,confirmateur', 'public.gestion_regler_facturation');
select pg_temp.ajoute('vendeur,comptable', 'proprietaire,admin,confirmateur,preparateur',
  'public.gestion_skanfact_avancer', 'public.gestion_skanfact_facturer', 'public.gestion_skanfact_reessayer');
-- Les exports : les commandes, leurs articles, les versements. Ni clients, ni catalogue, ni stock.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  'private.catalogue_exige(p_boutique_id, ''{proprietaire,admin}'')',
  'private.catalogue_exige(p_boutique_id, case when p_quoi in (''commandes'', ''articles'', ''versements'') then ''{proprietaire,admin,comptable}'' else ''{proprietaire,admin}'' end::text[])');


-- ---------------------------------------------------------------------
-- Les lectures directes (politiques) : les mêmes volets, leurs rôles écrits en toutes lettres
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.tablename, p.policyname, v.volet
      from (values
        ('commandes', array['commandes', 'commande_lignes', 'commande_evenements', 'confirmations', 'commande_remboursements', 'commande_retours', 'skanfact_envois']),
        ('commun',    array['lieux_stock', 'themes']),
        ('catalogue', array['arrivages', 'arrivage_lignes', 'attributs', 'attribut_sans_objet', 'categories', 'produits', 'produit_images', 'produit_options',
                            'prix_historique', 'prix_quantite', 'rayon_attributs', 'variantes', 'stock_lieux', 'stock_mouvements', 'stock_mouvement_lieux'])
      ) as v(volet, tables)
      join pg_policies p on p.schemaname = 'public' and p.tablename = any (v.tables) and p.cmd = 'SELECT'
       and p.qual ~ 'private\.mes_boutiques\(\)'
  loop
    execute format('alter policy %I on public.%I using (boutique_id in (select private.mes_boutiques(%L::text[])))',
                   r.policyname, r.tablename, private.roles_du_volet(r.volet));
  end loop;
end;
$$;

-- Les réglages ne sont pas ouverts aux deux rôles ; quatre écrans qu'ils ont en lisent
-- quelques-uns (l'identité du reçu, le transporteur habituel, la page d'arrivée).
create policy "reglages: ce que lisent les écrans de travail" on public.reglages
  for select to authenticated
  using (cle in ('legal.raison_sociale', 'legal.adresse', 'legal.matricule_fiscal', 'legal.email', 'contact.telephone',
                 'livraison.transporteur', 'stock.retour_au_colis_revenu', 'backoffice.accueil')
         and boutique_id in (select private.mes_boutiques('{vendeur,comptable}')));


-- ---------------------------------------------------------------------
-- Les donner : la boutique et la console invitent aussi ces rôles
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.equipe_ajouter(uuid, uuid, uuid, text)',
  '''preparateur'', ''lecture'')', '''preparateur'', ''vendeur'', ''comptable'', ''lecture'')');
select pg_temp.retouche('private.equipe_modifier(uuid, uuid, uuid, text, boolean)',
  '''preparateur'', ''lecture'')', '''preparateur'', ''vendeur'', ''comptable'', ''lecture'')');
