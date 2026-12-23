-- =====================================================================
-- CE QUE PAIE UNE BOUTIQUE, ET CE QUI PARTIRA LE 1ER DU MOIS
-- (alpha, console N050, N059, N060, N015 ; nadia N058 ; mourad N043)
-- =====================================================================
-- « 49 tout compris, première facture le 1er janvier » : promis à la main,
-- impossible à écrire. Le prix d'une boutique n'était que hors taxe, et 49 TTC
-- n'a pas de hors taxe juste au millime (41,176 donne 48,999 ; 41,177 donne
-- 49,001). La date promise n'avait pas de place non plus : l'écran du
-- commerçant disait « aucune facture programmée ». Et rien ne montrait à
-- l'exploitant qui serait facturé, ni qui ne le serait pas.
--
--   * le prix propre d'une boutique se fixe hors taxe OU tout compris
--     (prix_ttc_millimes). Tout compris, la base en tire le plus grand hors
--     taxe qui ne le dépasse pas ; le millime qui reste, s'il y en a un, est
--     la ligne d'arrondi de la facture, sans TVA, comme SkanFact le fait déjà
--     pour une commande de boutique ;
--   * premiere_facture_le : la date convenue, dite partout tant que le contrat
--     n'existe pas ; dès qu'il existe, c'est la sienne qui vaut ;
--   * private.offre_de dit les deux montants et la date : l'invitation,
--     l'abonnement, les conditions et leur acceptation lisent la même chose ;
--   * console_echeances : pour chaque boutique cliente, fermée comprise, ce
--     qu'elle doit payer et le contrat suivi. L'écran « Factures du mois » et
--     « À surveiller » en tirent ce qui cloche.
-- =====================================================================

alter table plateforme.boutiques
  add column prix_ttc_millimes  integer check (prix_ttc_millimes between 0 and 100000000),
  add column premiere_facture_le date,
  add constraint boutiques_prix_ttc_avec_ht check (prix_ttc_millimes is null or prix_mensuel_millimes is not null);
comment on column plateforme.boutiques.prix_ttc_millimes is
  'Le prix mensuel fixé tout compris (TVA incluse) ; null : le prix propre est fixé hors taxe, ou c''est celui de la formule. prix_mensuel_millimes en garde alors le hors taxe.';
comment on column plateforme.boutiques.premiere_facture_le is
  'La date convenue de la première facture, tant qu''aucun contrat SkanFact n''est suivi.';
alter table plateforme.conditions_acceptations add column prix_ttc_millimes integer;
comment on column plateforme.conditions_acceptations.prix_ttc_millimes is 'Le prix tout compris au moment de l''accord (null : accord d''avant cette colonne).';

-- La TVA de l'abonnement, en pour cent (lib/console/formules.ts la dit aussi).
create function private.tva_abonnement() returns integer language sql immutable set search_path = '' as $$ select 19 $$;
create function private.abonnement_ttc(p_ht integer) returns integer language sql immutable set search_path = '' as $$
  select p_ht + round(p_ht * private.tva_abonnement() / 100.0)::integer
$$;
-- Le plus grand hors taxe dont le tout compris ne dépasse pas le prix convenu.
create function private.abonnement_ht(p_ttc integer) returns integer language sql immutable set search_path = '' as $$
  select max(h) from generate_series(greatest(0, floor(p_ttc * 100.0 / (100 + private.tva_abonnement()))::integer - 1),
                                     floor(p_ttc * 100.0 / (100 + private.tva_abonnement()))::integer + 1) h
   where private.abonnement_ttc(h) <= p_ttc
$$;
revoke execute on function private.tva_abonnement() from public, anon, authenticated;
revoke execute on function private.abonnement_ttc(integer) from public, anon, authenticated;
revoke execute on function private.abonnement_ht(integer) from public, anon, authenticated;

create or replace function private.offre_de(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when b.demonstration then null else jsonb_build_object(
           'formule', f.nom,
           'prix', coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes),
           -- Tout compris, et si c'est lui qui a été convenu.
           'ttc', coalesce(b.prix_ttc_millimes, private.abonnement_ttc(coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes))),
           'ttc_fixe', b.prix_ttc_millimes is not null,
           -- Le contrat suivi dit la vraie date ; sans lui, celle qu'on a convenue.
           'prochaine_le', case when l.contrat is not null then l.prochaine_le
                                when b.premiere_facture_le >= (now() at time zone 'Africa/Tunis')::date then b.premiere_facture_le end,
           'convenue', l.contrat is null and b.premiere_facture_le is not null,
           'periode', case when l.contrat is not null then l.periode end) end
    from plateforme.boutiques b
    left join plateforme.formules f on f.code = b.formule
    left join plateforme.facturation_liens l on l.boutique_id = b.id
   where b.id = p_boutique_id;
$$;

drop function public.console_personnaliser_formule(uuid, uuid, text[], integer);
create function public.console_personnaliser_formule(p_acteur uuid, p_boutique_id uuid, p_droits text[], p_prix_millimes integer, p_ttc boolean default false, p_premiere_le date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b          plateforme.boutiques;
  v_avant    jsonb;
  v_apres    jsonb;
  v_coupes   text[];
  v_eteintes jsonb;
  v_ajoutes  jsonb;
  v_retires  jsonb;
  v_inconnu  text;
  v_ht       integer;
  v_ttc      integer;
begin
  perform private.console_exige_super_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id for update;
  if not found then
    raise exception 'Boutique introuvable' using errcode = 'P0002';
  end if;
  select u into v_inconnu from unnest(coalesce(p_droits, '{}')) u where not exists (select 1 from plateforme.droits d where d.code = u) limit 1;
  if v_inconnu is not null then
    raise exception 'Droit inconnu « % »', v_inconnu using errcode = '22023';
  end if;
  if p_prix_millimes is not null and p_prix_millimes not between 0 and 100000000 then
    raise exception 'Un prix va de 0 à 100 000 TND par mois' using errcode = '22023';
  end if;
  -- (une date déjà passée ne se convient pas ; celle qui l'était déjà reste)
  if p_premiere_le < (now() at time zone 'Africa/Tunis')::date and p_premiere_le is distinct from b.premiere_facture_le then
    raise exception 'La première facture se convient pour aujourd''hui ou plus tard' using errcode = '22023';
  end if;
  v_ttc := case when p_ttc then p_prix_millimes end;
  v_ht  := case when p_ttc then private.abonnement_ht(p_prix_millimes) else p_prix_millimes end;

  v_avant := jsonb_build_object(
    'exceptions', coalesce((select jsonb_object_agg(x.droit, x.accorde) from plateforme.droits_boutique x where x.boutique_id = b.id), '{}'::jsonb),
    'prix', b.prix_mensuel_millimes, 'ttc', b.prix_ttc_millimes, 'premiere_le', b.premiere_facture_le);

  -- Ce qui change, par rapport à ce qui est ouvert aujourd'hui (pour le dire).
  select coalesce(jsonb_agg(d.libelle_fr order by d.libelle_fr) filter (where d.code = any (coalesce(p_droits, '{}')) and not private.droit(b.id, d.code)), '[]'::jsonb),
         coalesce(jsonb_agg(d.libelle_fr order by d.libelle_fr) filter (where not (d.code = any (coalesce(p_droits, '{}'))) and private.droit(b.id, d.code)), '[]'::jsonb)
    into v_ajoutes, v_retires
    from plateforme.droits d;

  -- Les exceptions : seulement ce qui diffère de la formule.
  delete from plateforme.droits_boutique x where x.boutique_id = b.id;
  insert into plateforme.droits_boutique (boutique_id, droit, accorde, modifie_par)
  select b.id, d.code, d.code = any (coalesce(p_droits, '{}')), p_acteur
    from plateforme.droits d
   where (d.code = any (coalesce(p_droits, '{}')))
         <> (b.formule is null or exists (select 1 from plateforme.formule_droits fd where fd.formule = b.formule and fd.droit = d.code));
  update plateforme.boutiques set prix_mensuel_millimes = v_ht, prix_ttc_millimes = v_ttc, premiere_facture_le = p_premiere_le where id = b.id;

  v_apres := jsonb_build_object(
    'exceptions', coalesce((select jsonb_object_agg(x.droit, x.accorde) from plateforme.droits_boutique x where x.boutique_id = b.id), '{}'::jsonb),
    'prix', v_ht, 'ttc', v_ttc, 'premiere_le', p_premiere_le);
  if v_avant = v_apres then
    return jsonb_build_object('change', false, 'ajoutes', '[]'::jsonb, 'retires', '[]'::jsonb, 'modules_coupes', '[]'::jsonb, 'fonctions_eteintes', '[]'::jsonb);
  end if;

  v_coupes := private.couper_modules_hors_formule(p_acteur, b.id);
  select coalesce(jsonb_agg(c.libelle_fr order by c.libelle_fr), '[]'::jsonb) into v_eteintes
    from public.reglages r join plateforme.reglages_catalogue c on c.cle = r.cle
   where r.boutique_id = b.id and r.valeur <> c.defaut and not private.droit(b.id, r.cle);

  perform private.console_trace(p_acteur, b.id, 'boutique.droits', null, v_avant,
    v_apres || jsonb_build_object('modules_coupes', to_jsonb(v_coupes)));
  return jsonb_build_object('change', true, 'ajoutes', v_ajoutes, 'retires', v_retires,
                            'modules_coupes', to_jsonb(v_coupes), 'fonctions_eteintes', v_eteintes,
                            'prix_change', (b.prix_mensuel_millimes, b.prix_ttc_millimes) is distinct from (v_ht, v_ttc), 'prix', v_ht, 'ttc', v_ttc,
                            'date_change', b.premiere_facture_le is distinct from p_premiere_le, 'premiere_le', p_premiere_le);
end;
$$;
comment on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date) is
  'Ce qu''une boutique a de différent de sa formule : ses droits, son prix (hors taxe, ou tout compris si p_ttc), la date convenue de sa première facture. Super-administrateur, tracé.';
revoke execute on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date) from public, anon, authenticated;
grant  execute on function public.console_personnaliser_formule(uuid, uuid, text[], integer, boolean, date) to service_role;

create or replace function public.console_droits_boutique(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b plateforme.boutiques;
begin
  perform private.console_exige_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id;
  if not found then
    raise exception 'Boutique introuvable' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'formule', (select jsonb_build_object('code', f.code, 'nom', f.nom, 'prix', f.prix_mensuel_millimes)
                  from plateforme.formules f where f.code = b.formule),
    'prix_boutique', b.prix_mensuel_millimes, 'prix_ttc', b.prix_ttc_millimes, 'premiere_le', b.premiere_facture_le,
    'offre', private.offre_de(b.id),
    'droits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', d.code, 'genre', d.genre, 'groupe', d.groupe, 'libelle', d.libelle_fr, 'description', d.description_fr,
               'disponible', d.module is null or (select m.disponible from plateforme.modules m where m.code = d.module),
               'dans_formule', b.formule is null or exists (select 1 from plateforme.formule_droits fd where fd.formule = b.formule and fd.droit = d.code),
               'exception', (select x.accorde from plateforme.droits_boutique x where x.boutique_id = b.id and x.droit = d.code),
               'effectif', private.droit(b.id, d.code))
             order by d.groupe, d.position, d.code)
        from plateforme.droits d), '[]'::jsonb)
  );
end;
$$;

create or replace function public.gestion_accepter_conditions(p_boutique_id uuid, p_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer := private.conditions_en_vigueur();
  v_qui text;
  v_ip inet;
  v_offre jsonb := private.offre_de(p_boutique_id);
begin
  if not exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid()
                                                     and m.actif and m.role = 'proprietaire') then
    raise exception 'Seul le propriétaire de la boutique accepte les conditions, au nom de son entreprise'
      using errcode = 'insufficient_privilege', hint = 'proprietaire';
  end if;
  if v_version is null or p_version is distinct from v_version then
    raise exception 'Ces conditions ne sont plus celles en vigueur : rechargez la page pour lire la dernière version'
      using errcode = 'check_violation', hint = 'version';
  end if;
  select coalesce(u.email, 'propriétaire') into v_qui from auth.users u where u.id = auth.uid();
  v_ip := private.ip_console();
  insert into plateforme.conditions_acceptations (boutique_id, version, user_id, qui, au_nom_de, ip, formule_nom, prix_millimes, prix_ttc_millimes)
  values (p_boutique_id, v_version, auth.uid(), v_qui, private.conditions_au_nom_de(p_boutique_id), v_ip, v_offre ->> 'formule', (v_offre ->> 'prix')::integer, (v_offre ->> 'ttc')::integer)
  on conflict (boutique_id, version) do nothing;
  if found then
    perform private.console_trace(auth.uid(), p_boutique_id, 'boutique.conditions_acceptees', 'version ' || v_version,
      null, jsonb_build_object('version', v_version, 'au_nom_de', private.conditions_au_nom_de(p_boutique_id), 'offre', v_offre));
  end if;
  return public.gestion_conditions_etat(p_boutique_id);
end;
$$;

create or replace function public.gestion_conditions(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c plateforme.conditions_service;
begin
  if not private.est_membre(p_boutique_id) then
    raise exception 'Accès refusé' using errcode = 'insufficient_privilege';
  end if;
  select * into c from plateforme.conditions_service x where x.version = private.conditions_en_vigueur();
  return public.gestion_conditions_etat(p_boutique_id) || jsonb_build_object(
    'conditions', case when c.version is null then null else jsonb_build_object(
      'version', c.version, 'titre', c.titre, 'texte', c.texte, 'changements', c.changements, 'publie_le', c.publie_le) end,
    'au_nom_de', private.conditions_au_nom_de(p_boutique_id),
    -- Ce qu'on accepte : la formule, son prix, la première échéance (la direction seule les lit).
    'offre', case when private.est_membre(p_boutique_id, '{proprietaire,admin,lecture}') then private.offre_de(p_boutique_id) end,
    'accords', coalesce((select jsonb_agg(jsonb_build_object('version', a.version, 'qui', a.qui, 'au_nom_de', a.au_nom_de, 'le', a.accepte_le,
                                                             'formule', a.formule_nom, 'prix', case when private.est_membre(p_boutique_id, '{proprietaire,admin,lecture}') then a.prix_millimes end,
                                                             'ttc', case when private.est_membre(p_boutique_id, '{proprietaire,admin,lecture}') then a.prix_ttc_millimes end)
                                          order by a.version desc)
                           from plateforme.conditions_acceptations a where a.boutique_id = p_boutique_id), '[]'::jsonb));
end;
$$;

create or replace function public.gestion_abonnement(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b      plateforme.boutiques;
  v_mois date := private.mois_tunis(now());
begin
  perform private.catalogue_exige(p_boutique_id, array['proprietaire', 'admin', 'lecture']);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id;
  return jsonb_build_object(
    'formule', (select jsonb_build_object('code', f.code, 'nom', f.nom, 'description', f.description)
                  from plateforme.formules f where f.code = b.formule),
    'prix', coalesce(b.prix_mensuel_millimes, (select f.prix_mensuel_millimes from plateforme.formules f where f.code = b.formule)),
    'personnalisee', exists (select 1 from plateforme.droits_boutique x where x.boutique_id = b.id),
    'demonstration', b.demonstration,
    -- Quand part la prochaine facture (le contrat suivi par la console), si on le sait.
    'offre', private.offre_de(b.id),
    -- Les formules qui ajoutent quelque chose à la sienne : leur prix, et ce qu'elles ouvrent de plus.
    'formules', case when b.demonstration then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('nom', x.nom, 'description', x.description, 'prix', x.prix, 'ttc', private.abonnement_ttc(x.prix), 'en_plus', x.en_plus) order by x.position)
        from (select f.nom, f.description, f.prix_mensuel_millimes as prix, f.position,
                     (select coalesce(jsonb_agg(d.libelle_fr order by d.groupe, d.position), '[]'::jsonb)
                        from plateforme.formule_droits fd join plateforme.droits d on d.code = fd.droit
                       where fd.formule = f.code and not private.droit(b.id, d.code)
                         and (d.module is null or (select m.disponible from plateforme.modules m where m.code = d.module))) as en_plus
                from plateforme.formules f
               where b.formule is not null and f.code <> b.formule) x
       where jsonb_array_length(x.en_plus) > 0), '[]'::jsonb) end,
    -- Où écrire à SkanEcom : l'adresse de réponse de ses e-mails, réglée dans la console (vide : rien).
    'contact', (select nullif(btrim(r.valeur #>> '{}'), '') from plateforme.reglages_plateforme r where r.cle = 'courriels.reponse_a'),
    'droits', coalesce((
      select jsonb_agg(jsonb_build_object(
               'code', d.code, 'groupe', d.groupe, 'libelle', d.libelle_fr, 'description', d.description_fr,
               'ouvert', private.droit(b.id, d.code),
               'requise', case when private.droit(b.id, d.code) then null else private.formule_requise(d.code) ->> 'nom' end)
             order by d.groupe, d.position, d.code)
        from plateforme.droits d
       where d.module is null or (select m.disponible from plateforme.modules m where m.code = d.module)), '[]'::jsonb),
    'facturation', (
      select jsonb_build_object(
               'raison_sociale', l.raison_sociale,
               'lue_le', s.lue_le,
               'soldes', coalesce(s.situation -> 'soldes', '[]'::jsonb),
               'retard', case when s.situation -> 'retard' is null or jsonb_typeof(s.situation -> 'retard') = 'null' then null
                              else (s.situation -> 'retard') - 'ecran' end,
               'dernier_reglement', case when jsonb_typeof(s.situation -> 'dernierReglement') = 'object' then s.situation -> 'dernierReglement' end,
               'factures', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'numero', x ->> 'numero', 'date', x ->> 'datePiece', 'echeance', x ->> 'echeance',
                          'devise', x ->> 'devise', 'symbole', x ->> 'symbole', 'net', x ->> 'netAPayer',
                          'reste', x ->> 'reste', 'objet', x ->> 'objet')
                        order by x ->> 'echeance' nulls last, x ->> 'datePiece')
                   from jsonb_array_elements(s.factures) x), '[]'::jsonb))
        from plateforme.facturation_liens l
        left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
       where l.boutique_id = b.id),
    'envois', jsonb_build_object(
      'mois', v_mois,
      'email', jsonb_build_object(
        'envoyes', coalesce((select sum(c.envoyes) from plateforme.consommations c
                              where c.boutique_id = b.id and c.canal = 'email' and c.mois = v_mois), 0),
        'quota', private.quota_envois(b.id, 'email', v_mois)),
      'sms', jsonb_build_object(
        'envoyes', coalesce((select sum(c.envoyes) from plateforme.consommations c
                              where c.boutique_id = b.id and c.canal = 'sms' and c.mois = v_mois), 0),
        'quota', private.quota_envois(b.id, 'sms', v_mois)))
  );
end;
$$;

create or replace function public.console_contacts(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'nom', c.nom, 'telephone', c.telephone, 'whatsapp', c.whatsapp, 'email', c.email,
             'matricule', coalesce(c.matricule, nullif(btrim(private.reglage(b.id, 'legal.matricule_fiscal') #>> '{}'), '')),
             'prix', coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes),
             'ttc', coalesce(b.prix_ttc_millimes, private.abonnement_ttc(coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes))),
             'reste', (select sum((x ->> 'reste')::numeric)::text from jsonb_array_elements(
                         case when jsonb_typeof(s.situation -> 'soldes') = 'array' then s.situation -> 'soldes' else '[]'::jsonb end) x
                        where x ->> 'devise' = 'TND')) order by b.nom)
      from plateforme.boutiques b
      left join plateforme.contacts_boutiques c on c.boutique_id = b.id
      left join plateforme.formules f on f.code = b.formule
      left join plateforme.facturation_situations s on s.boutique_id = b.id), '[]'::jsonb);
end;
$$;

create or replace function public.console_facturation(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with declare_legal as (
    select nullif(btrim(r.valeur #>> '{}'), '') as matricule from public.reglages r
     where r.boutique_id = p_boutique_id and r.cle = 'legal.matricule_fiscal'
  ), fiche as (
    select nullif(btrim(c.matricule), '') as matricule from plateforme.contacts_boutiques c where c.boutique_id = p_boutique_id
  )
  select jsonb_build_object(
    'lien', (select jsonb_build_object('client', l.client, 'raison_sociale', l.raison_sociale, 'identifiant', l.identifiant,
                                       'lie_le', l.lie_le, 'lie_par', private.nom_affiche(l.lie_par), 'contrat', l.contrat)
               from plateforme.facturation_liens l
              where l.boutique_id = p_boutique_id),
    'situation', (select s.situation from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'factures', (select s.factures from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'lue_le', (select s.lue_le from plateforme.facturation_situations s where s.boutique_id = p_boutique_id),
    'matricule', coalesce((select d.matricule from declare_legal d), (select f.matricule from fiche f)),
    'matricule_de', case when (select d.matricule from declare_legal d) is not null then 'mentions'
                         when (select f.matricule from fiche f) is not null then 'fiche' end,
    -- À qui sont déjà les autres clients SkanFact : deux boutiques reliées au même, c'est une facture qui se trompe.
    'autres', coalesce((select jsonb_agg(jsonb_build_object('client', l.client, 'slug', b.slug, 'nom', b.nom) order by b.nom)
                          from plateforme.facturation_liens l join plateforme.boutiques b on b.id = l.boutique_id
                         where l.boutique_id <> p_boutique_id), '[]'::jsonb),
    'dernier_avis', (select jsonb_build_object('evenement', a.evenement, 'recu_le', a.recu_le)
                       from plateforme.facturation_avis a order by a.recu_le desc limit 1));
$$;

-- Ce que chaque boutique cliente doit payer, et le contrat qui la facture. Les fermées aussi : un contrat oublié
-- continue de facturer une boutique partie.
create function public.console_echeances(p_acteur uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'offre', private.offre_de(b.id),
             -- (ouverte pour son équipe seulement : le mot de sa page d'attente le dit, lib/maintenance.ts)
             'attente', (select coalesce(m.message, '') from plateforme.maintenances m where m.boutique_id = b.id),
             'premiere_le', b.premiere_facture_le,
             'client', l.client, 'raison_sociale', l.raison_sociale, 'contrat', l.contrat, 'prochaine_le', l.prochaine_le, 'periode', l.periode)
           order by b.nom)
      from plateforme.boutiques b
      left join plateforme.facturation_liens l on l.boutique_id = b.id
     where not b.demonstration and (b.statut <> 'fermee' or l.contrat is not null)), '[]'::jsonb);
end;
$$;
comment on function public.console_echeances(uuid) is
  'Par boutique cliente : son offre (HT, TTC, date), son client et son contrat SkanFact. L''écran « Factures du mois » les confronte aux contrats de SkanFact.';
revoke execute on function public.console_echeances(uuid) from public, anon, authenticated;
grant  execute on function public.console_echeances(uuid) to service_role;
