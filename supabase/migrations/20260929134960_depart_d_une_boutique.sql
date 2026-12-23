-- =====================================================================
-- LE DÉPART D'UNE BOUTIQUE : fermer, rendre les données, effacer
-- (alpha, console N065, N066, N067)
-- =====================================================================
-- Les conditions promettent d'effacer les données d'une boutique partie dans un
-- délai (90 jours), et rien ne le permettait : pas de bouton, pas de date, pas de
-- rappel. Fermer une boutique ne disait pas non plus ce qui y restait en cours.
--
-- Un départ se passe maintenant en trois temps :
--   1. FERMER. La base note le jour, et la date promise : au plus tard ce jour-là,
--      les données seront effacées (plateforme.departs). Rouvrir annule tout.
--   2. RENDRE. Le commerçant (ou SkanEcom, par un accès support) télécharge tout :
--      les tableaux, puis les photos. La base note quand.
--   3. EFFACER. Un geste, jamais une tâche : console_effacer_boutique. Un
--      super-administrateur tape le nom de la boutique ; la base revérifie tout.
--      RIEN dans ce dépôt n'appelle cette fonction sans ce geste : la date
--      passée, la console insiste, elle n'efface pas.
--
-- Ce que l'effacement garantit :
--   * une seule boutique : chaque ordre est « where boutique_id = celle-ci », son
--     identifiant, son adresse et son nom doivent désigner la même ; avant de
--     commencer, les liens entre tables qui ne portent pas la boutique sont
--     relus, et une ligne d'une autre boutique qui en dépendrait arrête tout ;
--   * tout ou rien : une seule transaction, et un dernier passage qui refuse
--     s'il reste une ligne ;
--   * une table ajoutée demain est effacée sans y penser : la liste écrite ici
--     est celle de ce qu'on GARDE (private.effacement_garde), pas l'inverse ;
--   * les comptes des personnes ne partent que s'ils n'ont plus de trace ailleurs.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Le départ, et ce qu'on garde des ventes.
-- ---------------------------------------------------------------------
create table plateforme.departs (
  boutique_id      uuid primary key references plateforme.boutiques (id) on delete cascade,
  fermee_le        timestamptz not null default now(),
  fermee_par       uuid references auth.users (id) on delete set null,
  -- Lu par l'équipe de la boutique, en tête de son backoffice et dans l'e-mail.
  message          text check (message is null or char_length(message) between 1 and 600),
  effacer_avant    date not null,
  export_le        timestamptz,
  -- « boutique » : un membre l'a téléchargé ; « skanecom » : nous, pour le lui remettre.
  export_par       text check (export_par in ('boutique', 'skanecom')),
  photos_le        timestamptz,
  rappels          jsonb not null default '{}'::jsonb,
  efface_le        timestamptz,
  efface_par       uuid references auth.users (id) on delete set null,
  bilan            jsonb,
  -- Les membres de son équipe qui ont signé le journal, par leur adresse : leur compte parti, le journal dit encore qui.
  equipe           jsonb,
  -- Les photos sont dans le dépôt de fichiers, hors de la base : elles partent après, par paquets.
  fichiers         integer not null default 0,
  fichiers_le      timestamptz
);
comment on table plateforme.departs is
  'Une boutique fermée : depuis quand, la date promise pour effacer ses données, ce qui a été rendu, puis ce qui a été effacé.';
alter table plateforme.departs enable row level security;
revoke all on plateforme.departs from public, anon, authenticated;
grant all on plateforme.departs to service_role;

create table plateforme.pieces_conservees (
  id                bigint generated always as identity primary key,
  -- (la ligne de la boutique reste après l'effacement : on n'efface jamais ces pièces en cascade)
  boutique_id       uuid not null references plateforme.boutiques (id) on delete restrict,
  numero            text not null,
  commandee_le      timestamptz not null,
  livree_le         timestamptz,
  statut            text not null,
  paiement          text not null,
  statut_paiement   text not null,
  sous_total_millimes bigint not null,
  livraison_millimes  bigint not null,
  remise_millimes     bigint not null,
  total_millimes      bigint not null,
  rembourse_millimes  bigint not null,
  -- Les articles vendus, tout compris, par taux de TVA : {"19": 189000, "7": 12000} (« ? » : taux non réglé).
  par_taux          jsonb,
  -- Une société qui a demandé une facture : sa raison sociale et son matricule. Jamais un particulier.
  societe           text,
  matricule         text,
  facture           text,
  garder_jusqu_au   date not null,
  unique (boutique_id, numero)
);
comment on table plateforme.pieces_conservees is
  'Les ventes d''une boutique effacée, sans aucune donnée d''acheteur : numéro, dates, montants, TVA, facture. Gardées dix ans.';
alter table plateforme.pieces_conservees enable row level security;
revoke all on plateforme.pieces_conservees from public, anon, authenticated;
grant all on plateforme.pieces_conservees to service_role;

-- ---------------------------------------------------------------------
-- 2. Le délai promis (réglage de la plateforme) et la date qui en découle.
-- ---------------------------------------------------------------------
create function private.jour_tunis(p timestamptz default now())
returns date language sql stable set search_path = '' as $$ select (p at time zone 'Africa/Tunis')::date $$;
revoke execute on function private.jour_tunis(timestamptz) from public, anon;

create function private.depart_delai()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select (r.valeur #>> '{}')::integer from plateforme.reglages_plateforme r where r.cle = 'depart.delai_jours'), 90)
$$;
revoke execute on function private.depart_delai() from public, anon, authenticated;

create function public.console_delai_effacement()
returns integer language sql stable security definer set search_path = '' as $$ select private.depart_delai() $$;
revoke execute on function public.console_delai_effacement() from public, anon, authenticated;
grant  execute on function public.console_delai_effacement() to service_role;

-- Le temps de se raviser : rien ne s'efface dans la semaine qui suit la fermeture.
create function private.depart_attente()
returns integer language sql immutable set search_path = '' as $$ select 7 $$;
revoke execute on function private.depart_attente() from public, anon, authenticated;

create function public.console_regler_delai_effacement(p_acteur uuid, p_jours integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avant integer := private.depart_delai();
begin
  perform private.console_exige_super_admin(p_acteur);
  if p_jours is null or p_jours not between 30 and 365 then
    raise exception 'Le délai va de 30 à 365 jours' using errcode = 'check_violation', hint = 'delai';
  end if;
  if p_jours = v_avant then
    return false;
  end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par) values ('depart.delai_jours', to_jsonb(p_jours), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  -- Les départs en cours gardent la date qu'on leur a dite.
  perform private.console_trace(p_acteur, null, 'plateforme.delai_effacement', null,
    jsonb_build_object('jours', v_avant), jsonb_build_object('jours', p_jours));
  return true;
end;
$$;
revoke execute on function public.console_regler_delai_effacement(uuid, integer) from public, anon, authenticated;
grant  execute on function public.console_regler_delai_effacement(uuid, integer) to service_role;

-- La boutique ferme : son départ s'ouvre, quel que soit le geste qui l'a fermée. Elle rouvre : il s'efface.
-- Une boutique dont les données sont parties ne rouvre plus : il n'y a rien à rouvrir.
create function private.depart_suit_le_statut()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.statut = 'fermee' then
    insert into plateforme.departs (boutique_id, fermee_le, effacer_avant)
    values (new.id, now(), private.jour_tunis() + private.depart_delai())
    on conflict (boutique_id) do nothing;
    return null;
  end if;
  if exists (select 1 from plateforme.departs d where d.boutique_id = new.id and d.efface_le is not null) then
    raise exception 'Les données de cette boutique ont été effacées : elle ne rouvre plus. Créez-en une nouvelle'
      using errcode = 'check_violation', hint = 'effacee';
  end if;
  delete from plateforme.departs d where d.boutique_id = new.id;
  return null;
end;
$$;
revoke execute on function private.depart_suit_le_statut() from public, anon, authenticated;
create trigger boutiques_depart
  after update of statut on plateforme.boutiques
  for each row when (old.statut is distinct from new.statut and (old.statut = 'fermee' or new.statut = 'fermee'))
  execute function private.depart_suit_le_statut();

-- Celles qui sont déjà fermées : leur jour vient du journal. Personne ne leur a dit de date : au moins
-- trente jours devant elles, le temps de les prévenir et de leur rendre leurs données.
insert into plateforme.departs (boutique_id, fermee_le, effacer_avant)
select b.id, x.le, greatest(private.jour_tunis(x.le) + private.depart_delai(), private.jour_tunis() + 30)
  from plateforme.boutiques b
 cross join lateral (select coalesce((select max(j.at) from plateforme.journal_audit j
                                       where j.boutique_id = b.id and j.action = 'boutique.statut' and j.cible = 'fermee'), b.updated_at) as le) x
 where b.statut = 'fermee';

-- ---------------------------------------------------------------------
-- 3. Ce qui est en cours : dit avant de suspendre ou de fermer.
-- ---------------------------------------------------------------------
create function private.boutique_en_cours(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'a_confirmer',   count(*) filter (where c.statut in ('a_arbitrer', 'recue')),
    'a_preparer',    count(*) filter (where c.statut = 'confirmee'),
    'en_route',      count(*) filter (where c.statut = 'expediee'),
    'total',         coalesce(sum(c.total_millimes), 0),
    'plus_ancienne', min(c.created_at),
    'sav',   (select count(*) from public.sav_demandes s where s.boutique_id = p_boutique_id and s.statut in ('nouvelle', 'en_cours')),
    'devis', (select count(*) from public.devis d where d.boutique_id = p_boutique_id and d.statut in ('demande', 'envoye')))
    from public.commandes c
   where c.boutique_id = p_boutique_id and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')
$$;
revoke execute on function private.boutique_en_cours(uuid) from public, anon, authenticated;

create function public.console_en_cours(p_boutique_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$ select private.boutique_en_cours(p_boutique_id) $$;
comment on function public.console_en_cours(uuid) is
  'Les commandes, demandes de SAV et devis en cours d''une boutique : la console les dit avant de la suspendre ou de la fermer.';
revoke execute on function public.console_en_cours(uuid) from public, anon, authenticated;
grant  execute on function public.console_en_cours(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4. Fermer : le geste, le message, et à qui l'écrire.
-- ---------------------------------------------------------------------
create function private.courriels_proprietaires(p_boutique_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(u.email::text order by m.created_at), '{}')
    from plateforme.membres m join auth.users u on u.id = m.user_id
   where m.boutique_id = p_boutique_id and m.actif and m.role = 'proprietaire' and u.email is not null
$$;
revoke execute on function private.courriels_proprietaires(uuid) from public, anon, authenticated;

create function public.console_fermer(p_acteur uuid, p_boutique_id uuid, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  perform private.console_exige_super_admin(p_acteur);
  if char_length(v_message) > 600 then
    raise exception 'Le message fait 600 caractères au plus' using errcode = 'check_violation', hint = 'message';
  end if;
  if exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'fermee') then
    raise exception 'Cette boutique est déjà fermée' using errcode = 'check_violation', hint = 'statut';
  end if;
  perform public.console_changer_statut(p_acteur, p_boutique_id, 'fermee');
  update plateforme.departs d set fermee_par = p_acteur, message = v_message where d.boutique_id = p_boutique_id;
  return (select jsonb_build_object('effacer_avant', d.effacer_avant, 'courriels', private.courriels_proprietaires(p_boutique_id),
                                    'en_cours', private.boutique_en_cours(p_boutique_id), 'demonstration', b.demonstration, 'message', v_message)
            from plateforme.departs d join plateforme.boutiques b on b.id = d.boutique_id where d.boutique_id = p_boutique_id);
end;
$$;
comment on function public.console_fermer(uuid, uuid, text) is
  'Ferme une boutique, avec un message à son équipe ; rend la date promise pour effacer, et à qui l''écrire.';
revoke execute on function public.console_fermer(uuid, uuid, text) from public, anon, authenticated;
grant  execute on function public.console_fermer(uuid, uuid, text) to service_role;

-- À qui écrire qu'une boutique est suspendue ou rouverte.
create function public.console_courriels_proprietaires(p_boutique_id uuid)
returns text[] language sql stable security definer set search_path = '' as $$ select private.courriels_proprietaires(p_boutique_id) $$;
revoke execute on function public.console_courriels_proprietaires(uuid) from public, anon, authenticated;
grant  execute on function public.console_courriels_proprietaires(uuid) to service_role;

-- Le bandeau du backoffice disait la suspension ; il dit aussi la fermeture, et jusqu'à quand reprendre ses données.
create or replace function public.gestion_suspension(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case b.statut::text
           when 'suspendue' then jsonb_build_object('motif', b.suspension_motif, 'message', b.suspension_message, 'le', b.suspendue_le)
           else jsonb_build_object('fermee', true, 'motif', null, 'message', d.message, 'le', d.fermee_le, 'effacer_avant', d.effacer_avant,
                                   'export_le', d.export_le, 'peut_exporter', private.est_membre(b.id, '{proprietaire,admin}'::text[])) end
    from plateforme.boutiques b
    left join plateforme.departs d on d.boutique_id = b.id
   where b.id = p_boutique_id and b.statut in ('suspendue', 'fermee')
     and (private.est_membre(b.id, private.roles_du_volet('commun'))
          or exists (select 1 from plateforme.acces_support s
                      where s.boutique_id = b.id and s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()))
$$;

-- ---------------------------------------------------------------------
-- 5. Rendre les données : tout, d'un geste.
-- ---------------------------------------------------------------------
-- Les tableaux faits pour être lus restent ceux de gestion_export (commandes, clients, catalogue…). Ceux-ci
-- les complètent : chaque table de la boutique telle quelle, pour qui reprendra sa vente ailleurs.
-- Rangés en dossiers : un appel par dossier.
create function private.export_tables()
returns table (dossier text, tableau text)
language sql
immutable
set search_path = ''
as $$
  select d.dossier, t.tableau from (values
    ('catalogue', '{categories,attributs,rayon_attributs,produits,produit_options,variantes,produit_images,lots,lot_produits,prix_pro,prix_quantite,soldes,soldes_lignes,codes_promo,fidelite_bons}'::text[]),
    ('prix',      '{prix_historique,prix_series,prix_serie_lignes}'),
    ('achats',    '{fournisseurs,arrivages,arrivage_lignes,arrivage_prix,couts_variantes,couts_lignes,lieux_stock,stock_lieux}'),
    ('stock',     '{stock_mouvements,stock_mouvement_lieux,commande_envois}'),
    ('clients',   '{clients,adresses,comptes_pro,favoris,alertes_retour,lettre_abonnes,demandes_contact}'),
    ('commandes', '{commandes,commande_lignes,commande_evenements,commande_retours,commande_remboursements,commande_demandes,commande_prevenances,confirmations,messages_commandes,versements,versement_commandes,reglements,reglement_commandes}'),
    ('service',   '{sav_demandes,sav_evenements,devis,devis_lignes,avis,avis_photos}'),
    ('vitrine',   '{pages_boutique,conseils,lettre_campagnes,themes,reglages,zones_livraison,zones_gouvernorats,tranches_poids,objectifs_mois}')
  ) d(dossier, tableaux) cross join lateral unnest(d.tableaux) t(tableau)
$$;
revoke execute on function private.export_tables() from public, anon, authenticated;

-- Ce que l'export laisse, et pourquoi : la file des envois, les brouillons, les compteurs de visites. Le test
-- 296 réclame qu'une table nouvelle soit rangée d'un côté ou de l'autre.
create function private.export_ecarte()
returns text[] language sql immutable set search_path = '' as $$
  select '{attribut_sans_objet,catalogue_lots,catalogue_lot_lignes,compteurs_commandes,courriels_commandes,courriels_equipe,lettre_envois,paniers_suivis,rayons_anciennes_adresses,search_console_etats,search_console_inspections,search_console_jours,search_console_plans,search_console_rapports,search_console_requetes,skanfact_envois,themes_brouillons,vitesse_pages,vitrine_pages,vitrine_visites}'::text[]
$$;
revoke execute on function private.export_ecarte() from public, anon, authenticated;

create function public.gestion_export_tables(p_boutique_id uuid, p_dossier text, p_page integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout to '60s'
as $$
declare
  c_page constant integer := 4000;
  t        record;
  v_lignes jsonb;
  v_r      jsonb := '{}'::jsonb;
  v_suite  boolean := false;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_page is null or p_page < 0 or p_page > 100000 then
    raise exception 'Page inconnue' using errcode = 'check_violation', hint = 'page';
  end if;
  if p_dossier = 'assistance' then
    -- Vos échanges avec SkanEcom ; jamais les notes que SkanEcom se laisse à elle-même.
    if p_page = 0 then
      select coalesce(jsonb_agg(jsonb_build_object('ticket', k.numero, 'sujet', k.sujet, 'le', m.cree_le, 'de', case when m.cote = 'skanecom' then 'SkanEcom' else 'Votre équipe' end, 'message', m.texte)
                                order by k.numero, m.cree_le, m.id), '[]'::jsonb) into v_lignes
        from plateforme.tickets k join plateforme.ticket_messages m on m.ticket_id = k.id
       where k.boutique_id = p_boutique_id and not m.interne and m.texte is not null;
      if jsonb_array_length(v_lignes) > 0 then v_r := jsonb_build_object('tickets', v_lignes); end if;
    end if;
    return jsonb_build_object('tables', v_r, 'suite', false);
  end if;
  if not exists (select 1 from private.export_tables() x where x.dossier = p_dossier) then
    raise exception 'Dossier inconnu : %', p_dossier using errcode = 'check_violation', hint = 'quoi';
  end if;
  for t in
    select x.tableau, c.oid,
           -- (rangées par leur clé : la page 2 suit vraiment la page 1)
           (select string_agg(format('x.%I', a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum))
              from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
             where i.indrelid = c.oid and i.indisprimary) as cle,
           -- (ni la boutique, qui est la même partout, ni les empreintes et les jetons, qui ouvrent des portes)
           (select coalesce(array_agg(a.attname::text), '{}') from pg_catalog.pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
               and (a.attname = 'boutique_id' or a.attname ~ '(hash|jeton|empreinte|idempotence|chiffre)')) as otees
      from private.export_tables() x
      join pg_catalog.pg_class c on c.relname = x.tableau and c.relnamespace = 'public'::regnamespace
     where x.dossier = p_dossier
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(y) - $2), ''[]''::jsonb) from (select x.* from public.%I x where x.boutique_id = $1 order by %s limit %s offset %s) y',
                   t.tableau, coalesce(t.cle, '1'), c_page, p_page * c_page)
      into v_lignes using p_boutique_id, t.otees;
    if jsonb_array_length(v_lignes) > 0 then
      v_r := v_r || jsonb_build_object(t.tableau, v_lignes);
    end if;
    v_suite := v_suite or jsonb_array_length(v_lignes) = c_page;
  end loop;
  return jsonb_build_object('tables', v_r, 'suite', v_suite);
end;
$$;
comment on function public.gestion_export_tables(uuid, text, integer) is
  'Les tables d''une boutique telles quelles, un dossier et 4 000 lignes à la fois : le complément « tout » de son export.';
revoke execute on function public.gestion_export_tables(uuid, text, integer) from public, anon;
grant  execute on function public.gestion_export_tables(uuid, text, integer) to authenticated, service_role;

-- Les photos : leur chemin, et un nom qui dit ce que c'est (l'adresse du produit, son rang).
create function private.photos_boutique(p_boutique_id uuid)
returns table (chemin text, nom text, rang integer)
language sql
stable
security definer
set search_path = ''
as $$
  with toutes as (
    select i.chemin, 'produits/' || p.slug || '/' || row_number() over (partition by i.produit_id order by i.position, i.created_at, i.id) as nom, 1 as famille, p.slug as tri
      from public.produit_images i join public.produits p on p.boutique_id = i.boutique_id and p.id = i.produit_id where i.boutique_id = p_boutique_id
    union all
    select v.image_chemin, 'produits/' || p.slug || '/' || lower(regexp_replace(v.sku, '[^A-Za-z0-9_-]+', '-', 'g')), 2, p.slug
      from public.variantes v join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id where v.boutique_id = p_boutique_id and v.image_chemin is not null
    union all
    select c.image_chemin, 'rayons/' || c.slug, 3, c.slug from public.categories c where c.boutique_id = p_boutique_id and c.image_chemin is not null
    union all
    select x.chemin, 'marque/' || x.nom, 4, x.nom from public.themes t
     cross join lateral (values (t.logo_chemin, 'logo'), (t.monogramme_chemin, 'monogramme'), (t.favicon_chemin, 'icone')) x(chemin, nom)
     where t.boutique_id = p_boutique_id and x.chemin is not null
    union all
    select a.chemin, 'avis/' || a.id, 5, a.id::text from public.avis_photos a where a.boutique_id = p_boutique_id
    union all
    -- Ce que les clients ont montré au service après-vente (…_sav_quantite_photos).
    select x.chemin, 'sav/' || s.numero || '-' || x.rang, 5, s.numero
      from public.sav_demandes s cross join lateral unnest(s.photos) with ordinality x(chemin, rang) where s.boutique_id = p_boutique_id
    union all
    -- Les images posées dans l'accueil, les pages et les conseils : leur adresse est dans le contenu.
    select m.x[1], 'vitrine/' || regexp_replace(split_part(m.x[1], '/', -1), '\.[a-z0-9]+$', ''), 6, m.x[1]
      from (select to_jsonb(t)::text as j from public.themes t where t.boutique_id = p_boutique_id
            union all select to_jsonb(t)::text from public.pages_boutique t where t.boutique_id = p_boutique_id
            union all select to_jsonb(t)::text from public.conseils t where t.boutique_id = p_boutique_id) s
     cross join lateral regexp_matches(s.j, '(' || (select b.slug from plateforme.boutiques b where b.id = p_boutique_id) || '/[a-z0-9/_.-]+\.(?:jpg|jpeg|png|webp|svg|gif|avif))', 'g') m(x)
  ), une as (
    select distinct on (t.chemin) t.chemin, t.nom, t.famille, t.tri from toutes t order by t.chemin, t.famille, t.nom
  )
  select u.chemin, u.nom || coalesce(substring(u.chemin from '\.[a-z0-9]+$'), ''), (row_number() over (order by u.famille, u.tri, u.nom, u.chemin))::integer from une u
$$;
revoke execute on function private.photos_boutique(uuid) from public, anon, authenticated;

create function public.gestion_export_photos(p_boutique_id uuid, p_partie integer default 1, p_par_partie integer default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return (with p as materialized (select * from private.photos_boutique(p_boutique_id))
          select jsonb_build_object('total', (select count(*) from p),
                   'photos', coalesce((select jsonb_agg(jsonb_build_object('chemin', p.chemin, 'nom', p.nom) order by p.rang) from p
                                        where p.rang > (greatest(p_partie, 1) - 1) * p_par_partie and p.rang <= greatest(p_partie, 1) * p_par_partie), '[]'::jsonb)));
end;
$$;
comment on function public.gestion_export_photos(uuid, integer, integer) is
  'Les photos d''une boutique, une partie à la fois : le chemin du fichier et son nom dans l''archive.';
revoke execute on function public.gestion_export_photos(uuid, integer, integer) from public, anon;
grant  execute on function public.gestion_export_photos(uuid, integer, integer) to authenticated, service_role;

-- Un export complet est allé au bout : le journal le dit, et le départ, s'il y en a un.
create function public.gestion_export_fini(p_boutique_id uuid, p_quoi text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membre boolean := exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_quoi not in ('tout', 'photos') then
    raise exception 'Export inconnu : %', p_quoi using errcode = 'check_violation', hint = 'quoi';
  end if;
  update plateforme.departs d
     set export_le  = case when p_quoi = 'tout' then now() else d.export_le end,
         export_par = case when p_quoi = 'tout' then case when v_membre then 'boutique' else 'skanecom' end else d.export_par end,
         photos_le  = case when p_quoi = 'photos' then now() else d.photos_le end
   where d.boutique_id = p_boutique_id and d.efface_le is null;
  perform private.console_trace(auth.uid(), p_boutique_id, 'export.' || case p_quoi when 'tout' then 'complet' else 'photos' end, null, null, null);
end;
$$;
revoke execute on function public.gestion_export_fini(uuid, text) from public, anon;
grant  execute on function public.gestion_export_fini(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Effacer : ce qu'on garde, les comptes qui partent, puis le geste.
-- ---------------------------------------------------------------------
-- La seule liste écrite à la main, et elle est courte : tout ce qui n'y est pas est effacé.
create function private.effacement_garde()
returns table (tableau text, pourquoi text)
language sql
immutable
set search_path = ''
as $$
  values
    ('plateforme.departs',                  'la preuve de l''effacement'),
    ('plateforme.pieces_conservees',        'les ventes, sans donnée d''acheteur : dix ans'),
    ('plateforme.journal_audit',            'le journal : qui a fait quoi, et quand'),
    ('plateforme.conditions_acceptations',  'la preuve du contrat'),
    ('plateforme.facturation_liens',        'le client et le contrat dans SkanFact'),
    ('plateforme.facturation_situations',   'ce que SkanEcom lui a facturé'),
    ('plateforme.credits_envoi',            'les forfaits d''envoi vendus'),
    ('plateforme.consommations',            'les envois comptés, sans destinataire'),
    ('plateforme.skanfact_coupures',        'la clé de sa connexion SkanFact, le temps de la couper'),
    ('plateforme.prospects',                'votre fichier de prospects')
$$;
revoke execute on function private.effacement_garde() from public, anon, authenticated;

-- Toutes les tables qui portent une boutique, moins celles qu'on garde. Lue dans le catalogue de Postgres :
-- une table ajoutée demain y est.
create function private.effacement_tables()
returns table (tableau text, oid oid)
language sql
stable
set search_path = ''
as $$
  select n.nspname || '.' || c.relname, c.oid
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition and n.nspname in ('public', 'plateforme', 'private')
     and exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attname = 'boutique_id' and not a.attisdropped)
     and n.nspname || '.' || c.relname not in (select g.tableau from private.effacement_garde() g)
$$;
revoke execute on function private.effacement_tables() from public, anon, authenticated;

-- Les comptes de cette boutique (clients, équipe, invités) qui n'ont AUCUNE trace ailleurs. On relit chaque lien
-- vers un compte : client ou membre d'une autre boutique, administrateur, auteur d'un geste quelque part.
create function private.effacement_comptes(p_boutique_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  r     record;
begin
  select coalesce(array_agg(distinct x.u), '{}') into v_ids from (
    select c.user_id as u from public.clients c where c.boutique_id = p_boutique_id
    union select m.user_id from plateforme.membres m where m.boutique_id = p_boutique_id
    union select i.user_id from plateforme.comptes_invites i where i.boutique_id = p_boutique_id
    union select f.user_id from public.favoris f where f.boutique_id = p_boutique_id
    union select p.user_id from public.paniers_suivis p where p.boutique_id = p_boutique_id) x
   where x.u is not null;
  for r in
    select n.nspname as schema, c.relname as nom, a.attname as colonne,
           exists (select 1 from pg_catalog.pg_attribute b where b.attrelid = c.oid and b.attname = 'boutique_id' and not b.attisdropped) as de_boutique
      from pg_catalog.pg_constraint k
      join pg_catalog.pg_class c on c.oid = k.conrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1]
     where k.contype = 'f' and k.confrelid = 'auth.users'::regclass and n.nspname in ('public', 'plateforme', 'private')
       -- Ce qui n'appartient qu'à la personne part avec elle : ses codes, son nom, ses essais, ses annonces fermées.
       and n.nspname || '.' || c.relname not in ('plateforme.profils', 'plateforme.codes_secours', 'plateforme.essais_codes_secours',
             'plateforme.essais_double_auth', 'plateforme.changements_adresse', 'plateforme.annonces_fermees')
  loop
    exit when cardinality(v_ids) = 0;
    if r.nom = 'ticket_messages' then
      select coalesce(array_agg(x), '{}') into v_ids from unnest(v_ids) x
       where not exists (select 1 from plateforme.ticket_messages m join plateforme.tickets k on k.id = m.ticket_id where m.auteur = x and k.boutique_id <> p_boutique_id);
    else
      execute format('select coalesce(array_agg(x), ''{}'') from unnest($1) x where not exists (select 1 from %I.%I t where t.%I = x%s)',
                     r.schema, r.nom, r.colonne, case when r.de_boutique then ' and t.boutique_id is distinct from $2' else '' end)
        into v_ids using v_ids, p_boutique_id;
    end if;
  end loop;
  return v_ids;
end;
$$;
revoke execute on function private.effacement_comptes(uuid) from public, anon, authenticated;

-- Les photos de cette boutique qu'une AUTRE montre (une démonstration remplie depuis une autre garde ses
-- photos) : elles ne s'effacent pas.
create function private.effacement_photos_montrees(p_boutique_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with b as (select x.slug from plateforme.boutiques x where x.id = p_boutique_id),
  textes as (
    select i.chemin as t from public.produit_images i, b where i.boutique_id <> p_boutique_id and i.chemin like b.slug || '/%'
    union all select v.image_chemin from public.variantes v, b where v.boutique_id <> p_boutique_id and v.image_chemin like b.slug || '/%'
    union all select c.image_chemin from public.categories c, b where c.boutique_id <> p_boutique_id and c.image_chemin like b.slug || '/%'
    union all select to_jsonb(x)::text from public.themes x where x.boutique_id <> p_boutique_id
    union all select to_jsonb(x)::text from public.themes_brouillons x where x.boutique_id <> p_boutique_id
    union all select to_jsonb(x)::text from public.pages_boutique x where x.boutique_id <> p_boutique_id
    union all select to_jsonb(x)::text from public.conseils x where x.boutique_id <> p_boutique_id
    union all select to_jsonb(x)::text from public.reglages x where x.boutique_id <> p_boutique_id
  )
  -- (le chemin commence au début, ou après un guillemet ou une barre : « maymar/ » n'est pas la fin de « chez-maymar/ »)
  select coalesce(array_agg(distinct m.x[1]), '{}')
    from textes, b cross join lateral regexp_matches(textes.t, '(?:^|[^a-z0-9-])(' || b.slug || '/[a-z0-9/_.-]+)', 'g') m(x)
$$;
revoke execute on function private.effacement_photos_montrees(uuid) from public, anon, authenticated;

-- Tout ce que l'écran « Départ » montre : ce qui est en cours, ce qui partira, ce qui restera.
create function public.console_depart(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b plateforme.boutiques;
  d plateforme.departs;
begin
  perform private.console_exige_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id;
  if b.id is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  select * into d from plateforme.departs x where x.boutique_id = p_boutique_id;
  return jsonb_build_object(
    'statut', b.statut::text, 'delai', private.depart_delai(), 'attente', private.depart_attente(),
    'en_cours', private.boutique_en_cours(b.id),
    'courriels', to_jsonb(private.courriels_proprietaires(b.id)),
    'depart', case when d.boutique_id is not null then jsonb_build_object(
      'fermee_le', d.fermee_le, 'fermee_par', private.nom_affiche(d.fermee_par), 'message', d.message, 'effacer_avant', d.effacer_avant,
      'jours', d.effacer_avant - private.jour_tunis(), 'effacable_le', private.jour_tunis(d.fermee_le) + private.depart_attente(),
      'effacable', private.jour_tunis() >= private.jour_tunis(d.fermee_le) + private.depart_attente(),
      'export_le', d.export_le, 'export_par', d.export_par, 'photos_le', d.photos_le, 'rappels', d.rappels,
      'efface_le', d.efface_le, 'efface_par', private.nom_affiche(d.efface_par), 'bilan', d.bilan, 'fichiers', d.fichiers, 'fichiers_le', d.fichiers_le) end,
    'contenu', case when d.efface_le is null then jsonb_build_object(
      'commandes', (select count(*) from public.commandes x where x.boutique_id = b.id),
      'clients',   (select count(*) from public.clients x where x.boutique_id = b.id),
      'produits',  (select count(*) from public.produits x where x.boutique_id = b.id),
      'photos',    (select count(*) from private.photos_boutique(b.id)),
      'equipe',    (select count(*) from plateforme.membres x where x.boutique_id = b.id),
      'tickets',   (select count(*) from plateforme.tickets x where x.boutique_id = b.id),
      'comptes',   cardinality(private.effacement_comptes(b.id)),
      'ventes',    (select count(*) from public.commandes x where x.boutique_id = b.id and private.vente_a_garder(x)),
      'domaines',  (select coalesce(jsonb_agg(x.hote order by x.principal desc, x.hote), '[]'::jsonb) from plateforme.domaines x where x.boutique_id = b.id)) end,
    'pieces', (select count(*) from plateforme.pieces_conservees x where x.boutique_id = b.id));
end;
$$;

-- Une vente à garder : livrée, remboursée, ou facturée dans SkanFact. Une commande annulée ou refusée n'a
-- laissé aucune pièce.
create function private.vente_a_garder(c public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select c.statut = 'livree' or c.rembourse_millimes > 0 or c.statut_paiement in ('paye', 'rembourse')
      or exists (select 1 from public.skanfact_envois e where e.boutique_id = c.boutique_id and e.commande_id = c.id and e.genre = 'facture' and e.etat = 'fait')
$$;
revoke execute on function private.vente_a_garder(public.commandes) from public, anon, authenticated;
comment on function public.console_depart(uuid, uuid) is
  'Le départ d''une boutique : ce qui est en cours, sa date promise, ce qui a été rendu, ce que l''effacement emporte et garde.';
revoke execute on function public.console_depart(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_depart(uuid, uuid) to service_role;

create function public.console_effacer_boutique(p_acteur uuid, p_boutique_id uuid, p_slug text, p_nom text, p_sans_export boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout to '180s'
as $$
declare
  b         plateforme.boutiques;
  d         plateforme.departs;
  v_comptes uuid[];
  v_equipe  uuid[];
  v_bilan   jsonb;
  v_par     jsonb := '{}'::jsonb;
  v_courriels text[];
  v_domaines  jsonb;
  v_reste   oid[];
  v_table   record;
  v_n       bigint;
  v_tour    integer;
  k         record;
begin
  -- Qui, et quoi. Chaque refus dit pourquoi.
  perform private.console_exige_super_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id for update;
  if b.id is null or b.slug is distinct from p_slug then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  select * into d from plateforme.departs x where x.boutique_id = b.id for update;
  if d.efface_le is not null then
    raise exception 'Les données de cette boutique sont déjà effacées' using errcode = 'check_violation', hint = 'effacee';
  end if;
  if b.statut <> 'fermee' or d.boutique_id is null then
    raise exception 'Une boutique ne s''efface qu''une fois fermée' using errcode = 'check_violation', hint = 'statut';
  end if;
  if private.jour_tunis() < private.jour_tunis(d.fermee_le) + private.depart_attente() then
    raise exception 'Fermée depuis moins de % jours : le temps de se raviser. Elle pourra être effacée à partir du %',
      private.depart_attente(), to_char(private.jour_tunis(d.fermee_le) + private.depart_attente(), 'DD/MM/YYYY')
      using errcode = 'check_violation', hint = 'attente';
  end if;
  if btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')) is distinct from btrim(regexp_replace(b.nom, '\s+', ' ', 'g')) then
    raise exception 'Le nom tapé n''est pas celui de la boutique : rien n''est effacé' using errcode = 'check_violation', hint = 'nom';
  end if;
  if d.export_le is null and not coalesce(p_sans_export, false) then
    raise exception 'Ses données n''ont pas été rendues : téléchargez l''export, ou cochez que le commerçant n''en veut pas'
      using errcode = 'check_violation', hint = 'export';
  end if;

  -- Le garde-fou des autres boutiques : un lien en cascade entre deux tables qui ne porte pas la boutique
  -- pourrait emporter une ligne d'à côté. On cherche s'il en existe une ; si oui, on n'efface rien.
  for k in
    select c.conrelid::regclass as enfant, c.confrelid::regclass as parent,
           (select string_agg(format('e.%I = p.%I', ae.attname, ap.attname), ' and ')
              from unnest(c.conkey, c.confkey) u(ce, cp)
              join pg_catalog.pg_attribute ae on ae.attrelid = c.conrelid and ae.attnum = u.ce
              join pg_catalog.pg_attribute ap on ap.attrelid = c.confrelid and ap.attnum = u.cp) as lien
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute e on e.attrelid = c.conrelid and e.attname = 'boutique_id' and not e.attisdropped
      join pg_catalog.pg_attribute p on p.attrelid = c.confrelid and p.attname = 'boutique_id' and not p.attisdropped
     where c.contype = 'f' and c.confrelid in (select x.oid from private.effacement_tables() x)
       and not (e.attnum = any (c.conkey) and p.attnum = any (c.confkey))
  loop
    execute format('select count(*) from %s e join %s p on %s where p.boutique_id = $1 and e.boutique_id is distinct from $1', k.enfant, k.parent, k.lien)
      into v_n using b.id;
    if v_n > 0 then
      raise exception 'Arrêté : % ligne(s) d''une autre boutique dépendent de celle-ci (%). Rien n''est effacé', v_n, k.enfant
        using errcode = 'raise_exception', hint = 'garde';
    end if;
  end loop;

  v_courriels := private.courriels_proprietaires(b.id);
  v_comptes   := private.effacement_comptes(b.id);
  select coalesce(array_agg(m.user_id), '{}') into v_equipe from plateforme.membres m where m.boutique_id = b.id;
  select coalesce(jsonb_agg(x.hote order by x.principal desc, x.hote), '[]'::jsonb) into v_domaines from plateforme.domaines x where x.boutique_id = b.id;
  v_bilan := public.console_depart(p_acteur, b.id) -> 'contenu';

  -- Les ventes, sans leurs acheteurs. (Une démonstration n'a rien vendu.)
  if not b.demonstration then
    insert into plateforme.pieces_conservees (boutique_id, numero, commandee_le, livree_le, statut, paiement, statut_paiement,
           sous_total_millimes, livraison_millimes, remise_millimes, total_millimes, rembourse_millimes, par_taux, societe, matricule, facture, garder_jusqu_au)
    select c.boutique_id, c.numero, c.created_at, c.livree_at, c.statut::text, c.mode_paiement::text, c.statut_paiement::text,
           c.sous_total_millimes, c.frais_livraison_millimes, c.remise_millimes, c.total_millimes, c.rembourse_millimes,
           (select jsonb_object_agg(t.taux, t.ttc) from (
              select coalesce(private.tva_ligne(l.boutique_id, l.tva, l.variante_id, private.tva_defaut(l.boutique_id))::text, '?') as taux, sum(l.total_ligne_millimes) as ttc
                from public.commande_lignes l where l.boutique_id = c.boutique_id and l.commande_id = c.id group by 1) t),
           nullif(c.facturation ->> 'raison_sociale', ''), nullif(c.facturation ->> 'matricule_fiscal', ''),
           (select e.reponse #>> '{facture,numero}' from public.skanfact_envois e
             where e.boutique_id = c.boutique_id and e.commande_id = c.id and e.genre = 'facture' and e.etat = 'fait' order by e.fait_le desc limit 1),
           -- Dix ans après la fin de l'exercice.
           make_date(extract(year from private.jour_tunis(coalesce(c.livree_at, c.created_at)))::integer + 10, 12, 31)
      from public.commandes c
     where c.boutique_id = b.id and private.vente_a_garder(c);
  end if;

  -- On efface d'abord ce dont rien d'autre ne dépend, puis on remonte : jamais un lien ne casse en route.
  -- Un deuxième tour : quelques déclencheurs écrivent encore (une page changée à annoncer aux moteurs).
  for v_tour in 1 .. 2 loop
    select array_agg(x.oid) into v_reste from private.effacement_tables() x;
    while cardinality(v_reste) > 0 loop
      select x.tableau, x.oid into v_table
        from private.effacement_tables() x
       where x.oid = any (v_reste)
       order by exists (select 1 from pg_catalog.pg_constraint c
                         where c.contype = 'f' and c.confrelid = x.oid and c.conrelid = any (v_reste) and c.conrelid <> x.oid), x.tableau
       limit 1;
      execute format('delete from %s where boutique_id = $1', v_table.oid::regclass) using b.id;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        v_par := v_par || jsonb_build_object(v_table.tableau, coalesce((v_par ->> v_table.tableau)::bigint, 0) + v_n);
      end if;
      v_reste := array_remove(v_reste, v_table.oid);
    end loop;
  end loop;
  -- Les rappels remis à plus tard, dont la clé commence par la boutique.
  delete from plateforme.vigilances_reportees v where v.cle like b.id::text || ':%';

  -- S'il restait une seule ligne, tout serait annulé : jamais un effacement à moitié.
  for v_table in select x.tableau, x.oid from private.effacement_tables() x loop
    execute format('select count(*) from %s where boutique_id = $1', v_table.oid::regclass) into v_n using b.id;
    if v_n > 0 then
      raise exception 'Arrêté : % ligne(s) restent dans %. Rien n''est effacé', v_n, v_table.tableau using errcode = 'raise_exception', hint = 'garde';
    end if;
  end loop;

  -- Qui a fait quoi doit rester lisible : l'adresse des membres de l'équipe qui ont signé une ligne du journal,
  -- jamais celle d'un client.
  update plateforme.departs x
     set equipe = (select jsonb_object_agg(u.id, u.email) from auth.users u
                    where u.id = any (v_equipe) and exists (select 1 from plateforme.journal_audit j where j.boutique_id = b.id and j.acteur = u.id))
   where x.boutique_id = b.id;

  -- Les comptes sans autre trace. (On les a choisis avant : on revérifie les trois portes d'entrée.)
  delete from auth.users u
   where u.id = any (v_comptes)
     and not exists (select 1 from public.clients c where c.user_id = u.id)
     and not exists (select 1 from plateforme.membres m where m.user_id = u.id)
     and not exists (select 1 from plateforme.administrateurs a where a.user_id = u.id);
  get diagnostics v_n = row_count;

  -- Le journal reste : qui, quoi, quand. Le détail ne reste que pour ce qui touche au contrat ; pour le reste
  -- (commandes, clients, réglages…), il portait des noms, des téléphones, des adresses.
  update plateforme.journal_audit j
     set cible = null, avant = null, apres = null, ip = null
   where j.boutique_id = b.id
     and split_part(j.action, '.', 1) not in ('boutique', 'module', 'domaine', 'equipe', 'support', 'facturation', 'export', 'compte', 'konnect', 'transporteur', 'administrateur', 'demonstration')
     and (j.cible is not null or j.avant is not null or j.apres is not null or j.ip is not null);

  update plateforme.boutiques x set sur_le_site = false, suspension_motif = null, suspension_message = null, suspendue_le = null where x.id = b.id;

  v_bilan := v_bilan || jsonb_build_object('comptes', v_n, 'domaines', v_domaines, 'sans_export', d.export_le is null, 'tables', v_par,
               'ventes', (select count(*) from plateforme.pieces_conservees p where p.boutique_id = b.id));
  update plateforme.departs x set efface_le = now(), efface_par = p_acteur, bilan = v_bilan, message = null, fichiers = 0, fichiers_le = null where x.boutique_id = b.id;
  perform private.console_trace(p_acteur, b.id, 'boutique.effacee', b.slug, null, v_bilan - 'tables');
  return jsonb_build_object('slug', b.slug, 'nom', b.nom, 'courriels', to_jsonb(v_courriels), 'bilan', v_bilan);
end;
$$;
comment on function public.console_effacer_boutique(uuid, uuid, text, text, boolean) is
  'Efface les données d''UNE boutique fermée, sur le geste d''un super-administrateur qui a tapé son nom. Jamais appelée par une tâche.';
revoke execute on function public.console_effacer_boutique(uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant  execute on function public.console_effacer_boutique(uuid, uuid, text, text, boolean) to service_role;

-- Les fichiers partent après la base, par paquets : cette lecture n'existe que pour une boutique DÉJÀ effacée.
create function public.console_fichiers_a_effacer(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform private.console_exige_super_admin(p_acteur);
  select jsonb_build_object('slug', b.slug, 'fini', d.fichiers_le is not null, 'gardes', to_jsonb(private.effacement_photos_montrees(b.id))) into v
    from plateforme.boutiques b join plateforme.departs d on d.boutique_id = b.id
   where b.id = p_boutique_id and b.statut = 'fermee' and d.efface_le is not null;
  if v is null then
    raise exception 'Les fichiers d''une boutique ne s''effacent qu''après ses données' using errcode = 'check_violation', hint = 'statut';
  end if;
  return v;
end;
$$;
revoke execute on function public.console_fichiers_a_effacer(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_fichiers_a_effacer(uuid, uuid) to service_role;

create function public.console_noter_fichiers_effaces(p_acteur uuid, p_boutique_id uuid, p_nombre integer, p_fini boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  perform private.console_exige_super_admin(p_acteur);
  update plateforme.departs d
     set fichiers = d.fichiers + greatest(coalesce(p_nombre, 0), 0), fichiers_le = case when p_fini then now() end
   where d.boutique_id = p_boutique_id and d.efface_le is not null and d.fichiers_le is null
  returning d.fichiers into v_total;
  if v_total is not null and p_fini then
    perform private.console_trace(p_acteur, p_boutique_id, 'boutique.fichiers_effaces', null, null, jsonb_build_object('fichiers', v_total));
  end if;
end;
$$;
revoke execute on function public.console_noter_fichiers_effaces(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant  execute on function public.console_noter_fichiers_effaces(uuid, uuid, integer, boolean) to service_role;

-- ---------------------------------------------------------------------
-- 7. Le rappel : à la console, toujours ; au commerçant, deux e-mails.
-- ---------------------------------------------------------------------
create function public.console_departs()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'slug', b.slug, 'nom', b.nom, 'demonstration', b.demonstration, 'fermee_le', d.fermee_le,
           'effacer_avant', d.effacer_avant, 'jours', d.effacer_avant - private.jour_tunis(),
           'effacable', private.jour_tunis() >= private.jour_tunis(d.fermee_le) + private.depart_attente(),
           'export_le', d.export_le, 'efface_le', d.efface_le, 'fichiers_restent', d.efface_le is not null and d.fichiers_le is null)
         order by d.effacer_avant), '[]'::jsonb)
    from plateforme.departs d join plateforme.boutiques b on b.id = d.boutique_id
$$;
comment on function public.console_departs() is 'Les boutiques fermées et leur date promise, et celles qui sont effacées : l''accueil de la console les rappelle.';
revoke execute on function public.console_departs() from public, anon, authenticated;
grant  execute on function public.console_departs() to service_role;

-- Le commerçant est prévenu trente jours, puis sept jours avant : une fois chacun. Rendue par la tâche de
-- l'heure, qui n'a que ce droit-là : écrire. Elle n'efface rien.
create function public.departs_a_rappeler(p_limite integer default 10)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.r), '[]'::jsonb) from (
    select jsonb_build_object('boutique_id', b.id, 'slug', b.slug, 'nom', b.nom, 'effacer_avant', d.effacer_avant,
             'jours', d.effacer_avant - private.jour_tunis(), 'export_le', d.export_le, 'courriels', to_jsonb(private.courriels_proprietaires(b.id)),
             'quand', case when d.effacer_avant - private.jour_tunis() <= 7 then '7' else '30' end) as r
      from plateforme.departs d join plateforme.boutiques b on b.id = d.boutique_id
     where b.statut = 'fermee' and not b.demonstration and d.efface_le is null
       and d.effacer_avant >= private.jour_tunis()
       -- (le jour où elle ferme, le commerçant a déjà lu la date dans l'e-mail de fermeture)
       and d.fermee_le < now() - interval '3 days'
       -- (un e-mail refusé se retente le lendemain, pas toutes les heures)
       and coalesce((d.rappels ->> 'essai')::timestamptz, '-infinity') < now() - interval '20 hours'
       and ((d.effacer_avant - private.jour_tunis() <= 7 and not d.rappels ? '7')
            or (d.effacer_avant - private.jour_tunis() between 8 and 30 and not d.rappels ? '30'))
     order by d.effacer_avant limit greatest(p_limite, 0)) x
$$;
revoke execute on function public.departs_a_rappeler(integer) from public, anon, authenticated;
grant  execute on function public.departs_a_rappeler(integer) to service_role;

create function public.depart_rappele(p_boutique_id uuid, p_quand text)
returns void
language sql
security definer
set search_path = ''
as $$
  update plateforme.departs d set rappels = d.rappels || jsonb_build_object(p_quand, now())
   where d.boutique_id = p_boutique_id and p_quand in ('7', '30', 'essai')
$$;
revoke execute on function public.depart_rappele(uuid, text) from public, anon, authenticated;
grant  execute on function public.depart_rappele(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 8. Le journal d'une boutique effacée dit encore qui a agi.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.console_journal(p_acteur uuid, p_boutique_id uuid DEFAULT NULL::uuid, p_genre text DEFAULT NULL::text, p_limite integer DEFAULT 50, p_decalage integer DEFAULT 0, p_du date DEFAULT NULL::date, p_au date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- 5 000 au plus : l'export ; l'écran en demande 50.
  v_limite   integer := least(greatest(coalesce(p_limite, 50), 1), 5000);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
  v_genre    text := nullif(btrim(coalesce(p_genre, '')), '');
  -- Les jours de Tunis.
  v_de       timestamptz := case when p_du is null then null else p_du::timestamp at time zone 'Africa/Tunis' end;
  v_a        timestamptz := case when p_au is null then null else (p_au + 1)::timestamp at time zone 'Africa/Tunis' end;
begin
  perform private.console_exige_admin(p_acteur);
  return jsonb_build_object(
    'total', (select count(*) from plateforme.journal_audit j
               where (p_boutique_id is null or j.boutique_id = p_boutique_id)
                 and (v_genre is null or split_part(j.action, '.', 1) = v_genre)
                 and (v_de is null or j.at >= v_de) and (v_a is null or j.at < v_a)),
    'lignes', coalesce((
      select jsonb_agg(x order by (x ->> 'id')::bigint desc) from (
        select jsonb_build_object(
                 'id', j.id, 'at', j.at, 'action', j.action, 'cible', j.cible, 'avant', j.avant, 'apres', j.apres,
                 'ip', host(j.ip),
                 'acteur', coalesce((select u.email::text from auth.users u where u.id = j.acteur),
                                    -- (une boutique effacée : le compte n'est plus, son adresse reste avec le départ)
                                    (select d.equipe ->> j.acteur::text from plateforme.departs d where d.boutique_id = j.boutique_id)),
                 -- Le nom qu'il s'est donné (Mon compte) ; l'adresse reste à côté.
                 'acteur_nom', (select p.nom from plateforme.profils p where p.user_id = j.acteur),
                 'boutique', (select jsonb_build_object('slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = j.boutique_id)) as x
          from plateforme.journal_audit j
         where (p_boutique_id is null or j.boutique_id = p_boutique_id)
           and (v_genre is null or split_part(j.action, '.', 1) = v_genre)
           and (v_de is null or j.at >= v_de) and (v_a is null or j.at < v_a)
         order by j.id desc
         limit v_limite offset v_decalage) t), '[]'::jsonb)
  );
end;
$function$;
