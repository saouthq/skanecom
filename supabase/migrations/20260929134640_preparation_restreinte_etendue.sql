-- =====================================================================
-- SkanEcom — LA PRÉPARATION RESTREINTE TIENT SA PROMESSE (alpha, Mourad, N023)
-- =====================================================================
--
-- « J'ai choisi "Les commandes, le catalogue et le stock seulement" pour mes
-- magasiniers. Bilel ouvre toujours les paniers abandonnés avec les numéros des
-- clients, les demandes de contact, les avis, les promotions, les réglages. »
--
-- Le réglage (equipe.preparation_restreinte) ne fermait que Clients et Devis, chaque
-- fonction devant y penser. Il s'appuie maintenant sur la règle de la migration
-- …_droits_des_roles : une lecture ouverte à « un membre », sans liste de rôles, est
-- fermée à la préparation restreinte. Elle garde ce qui est nommé : la coquille et
-- l'assistance, les commandes, le catalogue, le stock, et le SAV (c'est elle qui
-- reçoit les pièces qui reviennent). Un écran ajouté demain lui sera donc fermé
-- d'office, tant que personne ne décide de l'ouvrir.
--
-- Réglage éteint (le défaut) : la préparation voit tout, comme avant.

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


-- ---------------------------------------------------------------------
-- La règle
-- ---------------------------------------------------------------------
create function private.preparation_restreinte(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.reglage(p_boutique_id, 'equipe.preparation_restreinte') #>> '{}')::boolean, false);
$$;
revoke execute on function private.preparation_restreinte(uuid) from public, anon, authenticated;

create or replace function private.est_membre(p_boutique_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Sans liste : les cinq rôles d'origine (un rôle venu ensuite doit être nommé),
  -- moins la préparation si la boutique l'a restreinte (…_preparation_restreinte_etendue).
  select (exists (
    select 1 from plateforme.membres m
    where m.boutique_id = p_boutique_id
      and m.user_id = auth.uid()
      and m.actif
      and m.role::text = any (coalesce(p_roles, private.roles_de_base()))
      and (p_roles is not null or m.role <> 'preparateur' or not private.preparation_restreinte(p_boutique_id))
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
    and (p_roles is not null or m.role <> 'preparateur' or not private.preparation_restreinte(m.boutique_id))
    and private.session_membre_suffisante()
  union
  select s.boutique_id
  from private.supports_ouverts() s
  where p_roles is null or s.role = any (p_roles);
$$;

create or replace function private.fichier_clients_ferme(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Vrai si l'appelant n'est, dans cette boutique, que préparateur, et qu'elle a restreint ce rôle.
  select private.est_membre(p_boutique_id, array['preparateur']) and not private.est_membre(p_boutique_id);
$$;

create or replace function private.exige_fichier_clients(p_boutique_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.fichier_clients_ferme(p_boutique_id) then
    raise exception 'Dans cette boutique, seuls les commandes, le catalogue, le stock et le SAV s''ouvrent à la préparation : les autres écrans ne sont pas ouverts au rôle Préparation'
      using errcode = 'insufficient_privilege', hint = 'role';
  end if;
end;
$$;

-- Le refus dit pourquoi : un réglage de la boutique, pas une panne.
select pg_temp.retouche('private.catalogue_exige(uuid, text[])',
  E'then\n    raise exception', E'then\n    if auth.uid() is not null and p_roles is null then perform private.exige_fichier_clients(p_boutique_id); end if;\n    raise exception');


-- ---------------------------------------------------------------------
-- Ce qu'elle garde, nommé
-- ---------------------------------------------------------------------
create or replace function private.roles_du_volet(p_volet text)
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
    -- l'organisation du catalogue et le SAV : la préparation, même restreinte
    when 'atelier'   then private.roles_de_base()
  end
$$;

select pg_temp.ouvre('atelier',
  'public.gestion_attributs', 'public.gestion_attributs_couverture', 'public.gestion_a_completer', 'public.gestion_rayons', 'public.gestion_favoris',
  'public.gestion_referencement', 'public.gestion_referencement_produit', 'public.gestion_referencement_rayons',
  'public.gestion_studio_etat', 'public.gestion_redaction_etat',
  'public.gestion_sav', 'public.gestion_liste_sav', 'public.gestion_sav_etat');

-- Aujourd'hui : le compte du SAV lui reste ; devis, avis et comptes pro partent avec leurs écrans.
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  'case when v_base and private.sav_actif(p_boutique_id)',
  'case when private.est_membre(p_boutique_id, private.roles_du_volet(''atelier'')) and private.sav_actif(p_boutique_id)');

-- Prendre ou clore une demande de contact nomme le rôle Préparation : fermé avec la liste des demandes.
select pg_temp.retouche('public.gestion_avancer_demande(uuid, text, text, text, text)',
  E'''{proprietaire,admin,confirmateur,preparateur}'');', E'''{proprietaire,admin,confirmateur,preparateur}'');\n  perform private.exige_fichier_clients(p_boutique_id);');

-- Le menu et les écrans : ce que « un membre » ouvre.
select pg_temp.retouche('public.gestion_acces_etat(uuid)',
  'not private.fichier_clients_ferme(p_boutique_id)', 'private.est_membre(p_boutique_id)');


-- ---------------------------------------------------------------------
-- Les lectures directes (politiques)
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.tablename, p.policyname from pg_policies p
     where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'private\.mes_boutiques\(\)'
       and p.tablename in ('sav_demandes', 'sav_evenements', 'catalogue_lots', 'catalogue_lot_lignes')
  loop
    execute format('alter policy %I on public.%I using (boutique_id in (select private.mes_boutiques(%L::text[])))',
                   r.policyname, r.tablename, private.roles_du_volet('atelier'));
  end loop;
end;
$$;
alter policy "reglages: ce que lisent les écrans de travail" on public.reglages
  using (cle in ('legal.raison_sociale', 'legal.adresse', 'legal.matricule_fiscal', 'legal.email', 'contact.telephone',
                 'livraison.transporteur', 'stock.retour_au_colis_revenu', 'backoffice.accueil')
         and boutique_id in (select private.mes_boutiques('{preparateur,vendeur,comptable}')));


-- ---------------------------------------------------------------------
-- Ce que l'écran en sait (public.mes_acces), et ce que dit le réglage
-- ---------------------------------------------------------------------
drop function public.mes_acces();
create function public.mes_acces()
returns table(boutique_id uuid, slug text, nom text, statut text, role text, support_jusqu_a timestamptz, support_motif text, demonstration boolean, restreint boolean, plusieurs_lieux boolean)
language sql
stable
security definer
set search_path = ''
as $$
  -- restreint : la préparation d'une boutique qui l'a limitée aux commandes, au catalogue et au stock.
  -- plusieurs_lieux : son stock est rangé en deux lieux au moins (les rôles de magasin s'y proposent).
  select b.id, b.slug, b.nom, b.statut::text, m.role::text, null::timestamptz, null::text, b.demonstration,
         m.role = 'preparateur' and private.preparation_restreinte(b.id), private.choix_lieux(b.id) is not null
  from plateforme.membres m
  join plateforme.boutiques b on b.id = m.boutique_id
  where m.user_id = auth.uid() and m.actif
  union all
  select b.id, b.slug, b.nom, b.statut::text, s.role::text, s.expire_le, s.motif, b.demonstration, false, private.choix_lieux(b.id) is not null
  from plateforme.acces_support s
  join plateforme.boutiques b on b.id = s.boutique_id
  where s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()
    and exists (select 1 from plateforme.administrateurs a where a.user_id = s.user_id)
    and not exists (select 1 from plateforme.membres m
                     where m.boutique_id = s.boutique_id and m.user_id = s.user_id and m.actif)
  order by 3;
$$;
revoke execute on function public.mes_acces() from public, anon;
grant execute on function public.mes_acces() to authenticated, service_role;

update plateforme.reglages_catalogue
   set libelle_fr = 'La préparation limitée à son travail',
       description_fr = 'Oui = le rôle Préparation n''ouvre que les commandes (avec les coordonnées du client de chaque commande), le catalogue, le stock et le SAV : ni clients, ni devis, ni paniers abandonnés, ni demandes de contact, ni avis, ni promotions, ni réglages. Non = il voit tout cela, comme le reste de l''équipe.'
 where cle = 'equipe.preparation_restreinte';
