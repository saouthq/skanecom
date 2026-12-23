-- =====================================================================
-- LE PRIX DIT AVANT, PAS APRÈS (alpha, nadia N014 et N021) — une
-- commerçante a découvert « 49 TND par mois » dans ses Réglages, après
-- avoir créé son mot de passe, et devait accepter des conditions « au prix
-- convenu » que personne ne lui avait dit.
--  · les conditions montrent la formule, le prix et la prochaine facture à
--    côté de la case à cocher, et l'accord les garde ;
--  · l'Abonnement dit quand part la prochaine facture, et ce qu'ajoutent
--    les autres formules, à quel prix.
-- La prochaine facture vient du contrat suivi dans SkanFact : la console la
-- note quand elle le lit (console_noter_echeance).
-- =====================================================================
alter table plateforme.facturation_liens
  add column prochaine_le date,
  add column periode text check (periode in ('mois', 'trimestre', 'annee'));
comment on column plateforme.facturation_liens.prochaine_le is 'La prochaine facture du contrat suivi, lue dans SkanFact (nulle : pas de contrat, ou suspendu).';

alter table plateforme.conditions_acceptations
  add column formule_nom text,
  add column prix_millimes integer;
comment on column plateforme.conditions_acceptations.prix_millimes is 'Le prix mensuel HT affiché au moment de l''accord (nul : aucun prix fixé alors).';

-- L'offre d'une boutique : sa formule, son prix (le sien, sinon celui de sa formule), sa prochaine facture.
create function private.offre_de(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when b.demonstration then null else jsonb_build_object(
           'formule', f.nom,
           'prix', coalesce(b.prix_mensuel_millimes, f.prix_mensuel_millimes),
           'prochaine_le', case when l.contrat is not null then l.prochaine_le end,
           'periode', case when l.contrat is not null then l.periode end) end
    from plateforme.boutiques b
    left join plateforme.formules f on f.code = b.formule
    left join plateforme.facturation_liens l on l.boutique_id = b.id
   where b.id = p_boutique_id;
$$;
revoke execute on function private.offre_de(uuid) from public, anon, authenticated;

-- La même, pour l'e-mail d'invitation du propriétaire (la console l'écrit).
create function public.console_offre(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.offre_de(p_boutique_id);
end;
$$;
revoke execute on function public.console_offre(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.console_offre(uuid, uuid) to service_role;

-- La console vient de lire le contrat suivi : sa prochaine facture (nulle s'il est suspendu).
create function public.console_noter_echeance(p_boutique_id uuid, p_contrat uuid, p_prochaine date, p_periode text)
returns void
language sql
security definer
set search_path = ''
as $$
  update plateforme.facturation_liens l set prochaine_le = p_prochaine, periode = p_periode
   where l.boutique_id = p_boutique_id and l.contrat = p_contrat
     and (l.prochaine_le, l.periode) is distinct from (p_prochaine, p_periode);
$$;
revoke execute on function public.console_noter_echeance(uuid, uuid, date, text) from public, anon, authenticated;
grant  execute on function public.console_noter_echeance(uuid, uuid, date, text) to service_role;

-- Un autre contrat, ou plus de contrat : l'échéance d'avant ne vaut plus.
create or replace function public.console_garder_contrat(p_acteur uuid, p_boutique_id uuid, p_contrat uuid, p_objet text)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_avant uuid;
begin
  perform private.console_exige_super_admin(p_acteur);
  select l.contrat into v_avant from plateforme.facturation_liens l where l.boutique_id = p_boutique_id for update;
  if not found then
    raise exception 'La boutique n''est reliée à aucun client SkanFact' using errcode = 'check_violation', hint = 'lien';
  end if;
  if v_avant is not distinct from p_contrat then
    return;
  end if;
  update plateforme.facturation_liens l set contrat = p_contrat, prochaine_le = null, periode = null where l.boutique_id = p_boutique_id;
  perform private.console_trace(p_acteur, p_boutique_id,
    case when p_contrat is null then 'facturation.abonnement_oublie' else 'facturation.abonnement' end,
    nullif(btrim(coalesce(p_objet, '')), ''),
    case when v_avant is null then null else jsonb_build_object('contrat', v_avant) end,
    case when p_contrat is null then null else jsonb_build_object('contrat', p_contrat) end);
end;
$$;

create or replace function public.gestion_conditions(p_boutique_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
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
                                                             'formule', a.formule_nom, 'prix', case when private.est_membre(p_boutique_id, '{proprietaire,admin,lecture}') then a.prix_millimes end)
                                          order by a.version desc)
                           from plateforme.conditions_acceptations a where a.boutique_id = p_boutique_id), '[]'::jsonb));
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
  insert into plateforme.conditions_acceptations (boutique_id, version, user_id, qui, au_nom_de, ip, formule_nom, prix_millimes)
  values (p_boutique_id, v_version, auth.uid(), v_qui, private.conditions_au_nom_de(p_boutique_id), v_ip, v_offre ->> 'formule', (v_offre ->> 'prix')::integer)
  on conflict (boutique_id, version) do nothing;
  if found then
    perform private.console_trace(auth.uid(), p_boutique_id, 'boutique.conditions_acceptees', 'version ' || v_version,
      null, jsonb_build_object('version', v_version, 'au_nom_de', private.conditions_au_nom_de(p_boutique_id), 'offre', v_offre));
  end if;
  return public.gestion_conditions_etat(p_boutique_id);
end;
$$;

create or replace function public.gestion_abonnement(p_boutique_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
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
      select jsonb_agg(jsonb_build_object('nom', x.nom, 'description', x.description, 'prix', x.prix, 'en_plus', x.en_plus) order by x.position)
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
