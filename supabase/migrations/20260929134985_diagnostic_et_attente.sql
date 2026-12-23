-- =====================================================================
-- UN DIAGNOSTIC QUI NE CRIE PAS À TORT, ET LES COMMANDES QU'ON NE TRAITE PLUS
-- (alpha, console N054 ; clients N041)
-- =====================================================================
-- Le Diagnostic disait « Bloque la vente : aucune zone de livraison active » à
-- une boutique au tarif unique, dont la commande venait de passer. Sans zone, la
-- base compte le tarif unique : rien ne bloque jamais de ce côté. Il lit
-- maintenant ce qu'il faut pour juger : le mode de frais, le tarif, le paiement
-- à la livraison ouvert ou non, Konnect en essai, la précommande, une panne de la
-- vitrine distincte d'une file d'e-mails.
--
-- À l'inverse, une boutique a laissé cinq commandes sans réponse pendant cinq
-- jours, et la console n'en disait que « 5 commandes à confirmer ». Une commande
-- qui attend l'équipe depuis trois jours est un arrêt : l'accueil le dit en
-- urgent, avec le dernier geste de l'équipe, et la surveillance de l'heure
-- l'écrit aux adresses d'alerte, une fois, puis quand c'est reparti.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ce qui attend l'équipe, et depuis quand.
-- ---------------------------------------------------------------------
-- Une commande attend un geste de l'équipe quand elle est à confirmer, ou confirmée et pas encore partie.
-- Celle qui attend un arrivage n'attend pas l'équipe.
create function private.commandes_en_attente(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'a_preparer', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'confirmee' and not c.en_attente_arrivage),
    'preparer_depuis', (select min(coalesce(c.confirmee_at, c.created_at)) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'confirmee' and not c.en_attente_arrivage),
    -- Le dernier geste de quelqu'un sur une commande (la vitrine et les annulations d'office n'en sont pas).
    'dernier_geste', (select e.created_at from public.commande_evenements e where e.boutique_id = p_boutique_id and e.auteur_id is not null
                         and not exists (select 1 from public.clients k where k.boutique_id = e.boutique_id and k.user_id = e.auteur_id)
                       order by e.created_at desc limit 1))
$$;
-- (l'accueil de la console le lit pour chaque boutique, à chaque page)
create index commande_evenements_gestes on public.commande_evenements (boutique_id, created_at desc) where auteur_id is not null;
revoke execute on function private.commandes_en_attente(uuid) from public, anon, authenticated;

create or replace function public.console_pilotage()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bornes as (
    select (now() at time zone 'Africa/Tunis')::date as aujourdhui,
           (((now() at time zone 'Africa/Tunis')::date - 6)::timestamp at time zone 'Africa/Tunis') as debut
  ),
  jours as (
    select (b.aujourdhui - k) as jour from bornes b, generate_series(6, 0, -1) k
  )
  select coalesce(jsonb_agg(ligne order by cree_le, nom), '[]'::jsonb)
  from (
    select b.created_at as cree_le, b.nom,
      jsonb_build_object(
        'id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'creee_le', b.created_at,
        'demonstration', b.demonstration,
        'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal),

        -- La marque, telle que la vitrine la pose (les couleurs absentes
        -- sont celles du gabarit : l'application les complète).
        'marque', jsonb_build_object(
          'code', t.code,
          'couleurs', coalesce(t.couleurs, '{}'::jsonb),
          'logo_chemin', t.logo_chemin,
          'logo_mode', t.logo_mode,
          'logo_ratio', t.logo_ratio,
          'monogramme_chemin', t.monogramme_chemin,
          'image', (select s -> 'image' ->> 'chemin'
                      from jsonb_array_elements(coalesce(t.sections, '[]'::jsonb)) s
                     where s ->> 'type' = 'hero' and s -> 'image' ->> 'chemin' is not null
                     limit 1)),

        -- La mise en place (C6) : ce qui est fait, et la première étape qui
        -- ne l'est pas, dans l'ordre de la liste.
        'mise_en_place', (
          select jsonb_build_object(
            'faites', count(*) filter (where (e ->> 'fait')::boolean),
            'total', count(*),
            'prochaine', (array_agg(e ->> 'cle' order by n) filter (where not (e ->> 'fait')::boolean))[1])
            from jsonb_array_elements(public.console_mise_en_place(b.id) -> 'etapes') with ordinality as x(e, n)),

        -- Ce qui attend, et la semaine.
        'commandes', (
          select jsonb_build_object(
            'a_confirmer', count(*) filter (where c.statut in ('a_arbitrer', 'recue')),
            'attente_depuis', min(c.created_at) filter (where c.statut in ('a_arbitrer', 'recue')),
            'semaine', count(*) filter (where c.created_at >= bo.debut and c.statut not in ('a_arbitrer', 'annulee')),
            'encaisse_semaine', coalesce(sum(c.total_millimes - c.rembourse_millimes) filter (where c.statut = 'livree' and c.livree_at >= bo.debut), 0))
            from public.commandes c, bornes bo
           where c.boutique_id = b.id) || private.commandes_en_attente(b.id),

        -- Les commandes reçues chaque jour, du plus ancien à aujourd'hui.
        'jours', (
          select jsonb_agg(coalesce(k.n, 0) order by j.jour)
            from jours j
            left join (
              select (c.created_at at time zone 'Africa/Tunis')::date as jour, count(*) as n
                from public.commandes c, bornes bo
               where c.boutique_id = b.id and c.created_at >= bo.debut and c.statut not in ('a_arbitrer', 'annulee')
               group by 1) k on k.jour = j.jour),

        'produits', (select count(*) from public.produits p where p.boutique_id = b.id),
        'publies', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie),
        'equipe', (select count(*) from plateforme.membres m where m.boutique_id = b.id and m.actif),

        -- La facturation (cadrage 06) : le client SkanFact lié, et la dernière
        -- situation lue (le retard, ce qui reste à payer), sans appeler SkanFact ;
        -- avec la plus ancienne échéance des factures qui restaient à payer :
        -- une facture qui vient d'échoir se voit sans attendre une relecture.
        'facturation', (
          select jsonb_build_object('client', l.client, 'raison_sociale', l.raison_sociale,
                                    'situation', s.situation, 'lue_le', s.lue_le,
                                    'echeance', (select min(f ->> 'echeance') from jsonb_array_elements(s.factures) f
                                                  where f ->> 'echeance' is not null),
                                    'numero', (select f ->> 'numero' from jsonb_array_elements(s.factures) f
                                                where f ->> 'echeance' is not null order by f ->> 'echeance' limit 1))
            from plateforme.facturation_liens l
            left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
           where l.boutique_id = b.id),

        -- Un accès support ouvert (C7), le plus lointain s'il y en a deux.
        'support', (
          select jsonb_build_object('jusqua', a.expire_le, 'role', a.role)
            from plateforme.acces_support a
           where a.boutique_id = b.id and a.ferme_le is null and a.expire_le > now()
           order by a.expire_le desc
           limit 1)
      ) as ligne
    from plateforme.boutiques b
    left join public.themes t on t.boutique_id = b.id
  ) x;
$$;

-- ---------------------------------------------------------------------
-- 2. Le diagnostic lit de quoi juger.
-- ---------------------------------------------------------------------
create or replace function public.console_diagnostic(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b plateforme.boutiques;
  v_version_cg integer;
begin
  perform private.console_exige_admin(p_acteur);
  select * into b from plateforme.boutiques x where x.id = p_boutique_id;
  if b.id is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  select max(c.version) into v_version_cg from plateforme.conditions_service c where c.publie_le is not null;

  return jsonb_build_object(
    'boutique', jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'statut', b.statut, 'demonstration', b.demonstration,
                                   'suspension_motif', b.suspension_motif),
    'domaine', (select jsonb_build_object('hote', d.hote, 'type', d.type, 'statut', d.statut_certificat,
                                          'verifie_le', d.certificat_verifie_le, 'erreur', d.certificat_erreur)
                  from plateforme.domaines d where d.boutique_id = b.id order by d.principal desc, d.hote limit 1),
    'domaines', (select count(*) from plateforme.domaines d where d.boutique_id = b.id),
    'maintenance', (select jsonb_build_object('depuis', m.depuis, 'message', m.message) from plateforme.maintenances m where m.boutique_id = b.id),
    'maintenance_plateforme', exists (select 1 from plateforme.reglages_plateforme r where r.cle = 'maintenance' and r.valeur ? 'depuis'),
    'conditions', jsonb_build_object(
      'publiee', v_version_cg,
      'acceptee', (select max(a.version) from plateforme.conditions_acceptations a where a.boutique_id = b.id)),
    'erreurs_24h', (select coalesce(sum(e.nombre), 0) from plateforme.erreurs e
                     where e.boutique_id = b.id and e.reglee_le is null and e.derniere_le >= now() - interval '24 hours'),
    'derniere_erreur', (select jsonb_build_object('message', e.message, 'surface', e.surface, 'le', e.derniere_le)
                          from plateforme.erreurs e where e.boutique_id = b.id and e.reglee_le is null order by e.derniere_le desc limit 1),
    -- (les commandes qu'elle ne traite plus se disent avec ses commandes)
    'pannes', (select count(*) from plateforme.incidents i where i.boutique_id = b.id and i.clos_le is null and i.genre <> 'commandes'),
    -- (une file d'e-mails qui s'entasse n'empêche personne d'acheter : la vitrine seule bloque)
    'pannes_vitrine', (select count(*) from plateforme.incidents i where i.boutique_id = b.id and i.clos_le is null and i.genre = 'page'),
    'surveillance', (select jsonb_build_object('ok', r.ok, 'detail', r.detail, 'duree_ms', r.duree_ms, 'le', p.debut)
                       from plateforme.surveillance_releves r join plateforme.surveillance_passages p on p.id = r.passage_id
                      where r.boutique_id = b.id and r.genre = 'page' order by r.id desc limit 1),
    'courriels', jsonb_build_object(
      'dus', (select count(*) from public.courriels_commandes c where c.boutique_id = b.id and c.etat = 'a_envoyer'),
      'retentes', (select count(*) from public.courriels_commandes c where c.boutique_id = b.id and c.etat = 'a_envoyer' and c.essais > 0),
      'refuses_7j', (select count(*) from public.courriels_commandes c where c.boutique_id = b.id and c.etat = 'refuse' and c.fait_le >= now() - interval '7 days'),
      'sans_adresse_7j', (select count(*) from public.courriels_commandes c where c.boutique_id = b.id and c.etat = 'sans_adresse' and c.fait_le >= now() - interval '7 days'),
      'derniere_erreur', (select c.erreur from public.courriels_commandes c where c.boutique_id = b.id and c.erreur is not null order by c.id desc limit 1),
      -- Qui reçoit les e-mails de l'équipe (propriétaires et administrateurs actifs, avec une adresse).
      'destinataires', (select count(*) from plateforme.membres m join auth.users u on u.id = m.user_id
                         where m.boutique_id = b.id and m.actif and m.role in ('proprietaire', 'admin') and u.email is not null),
      'domaine_envoi', (select jsonb_build_object('domaine', cb.domaine, 'statut', cb.statut, 'actif', cb.domaine_actif)
                          from plateforme.courriels_boutique cb where cb.boutique_id = b.id and cb.domaine is not null)),
    'skanfact', jsonb_build_object(
      'etat', (select s.etat from plateforme.skanfact_connexions s where s.boutique_id = b.id),
      'dus', (select count(*) from public.skanfact_envois e where e.boutique_id = b.id and e.etat = 'a_envoyer'),
      'refuses', (select count(*) from public.skanfact_envois e where e.boutique_id = b.id and e.etat = 'refuse')),
    'catalogue', jsonb_build_object(
      'publies', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie),
      'en_stock', (select count(distinct p.id) from public.produits p join public.variantes v on v.produit_id = p.id
                    where p.boutique_id = b.id and p.publie and v.actif and v.stock > 0),
      -- Épuisés, mais un arrivage est annoncé : ils se commandent d'avance.
      'precommande', (select count(distinct p.id) from public.produits p join public.variantes v on v.boutique_id = p.boutique_id and v.produit_id = p.id
                       where private.precommandes_actif(b.id) and p.boutique_id = b.id and p.publie and v.actif and v.stock <= 0
                         and private.capacite_precommande(b.id, v.id) > 0)),
    'livraison', jsonb_build_object(
      'zones', (select count(*) from public.zones_livraison z where z.boutique_id = b.id and z.actif),
      -- « fixe » : le même tarif partout ; « zone » : celui de la zone, et le tarif unique hors de toute zone.
      'mode', private.reglage(b.id, 'livraison.mode_frais') #>> '{}',
      'tarif', (private.reglage(b.id, 'livraison.frais_fixes_millimes') #>> '{}')::bigint,
      'hors_zone', (select count(*) from public.gouvernorats g where not exists (
                      select 1 from public.zones_gouvernorats zg join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
                       where zg.boutique_id = b.id and zg.gouvernorat_code = g.code)),
      'site_vitrine', coalesce((private.reglage(b.id, 'vitrine.site_vitrine'))::boolean, false)),
    'paiement', jsonb_build_object(
      'module', exists (select 1 from plateforme.modules_actifs ma where ma.boutique_id = b.id and ma.module = 'paiement_en_ligne' and ma.actif),
      'actif', coalesce((private.reglage(b.id, 'paiement.konnect_actif'))::boolean, false),
      'compte', exists (select 1 from plateforme.konnect_comptes k where k.boutique_id = b.id),
      'mode', (select k.mode from plateforme.konnect_comptes k where k.boutique_id = b.id),
      'livraison', coalesce((private.reglage(b.id, 'paiement.cod_actif'))::boolean, true)),
    'commandes', private.commandes_en_attente(b.id) || jsonb_build_object(
      'a_confirmer', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut in ('a_arbitrer', 'recue')),
      'attente_depuis', (select min(c.created_at) from public.commandes c where c.boutique_id = b.id and c.statut in ('a_arbitrer', 'recue')),
      'derniere', (select max(c.created_at) from public.commandes c where c.boutique_id = b.id),
      'sept_jours', (select count(*) from public.commandes c where c.boutique_id = b.id and c.created_at >= now() - interval '7 days')),
    'le', now());
end;
$$;

-- ---------------------------------------------------------------------
-- 3. La surveillance de l'heure le voit, et l'écrit.
-- ---------------------------------------------------------------------
alter table plateforme.surveillance_releves drop constraint surveillance_releves_genre_check;
alter table plateforme.surveillance_releves add constraint surveillance_releves_genre_check
  check (genre in ('page', 'courriels', 'skanfact', 'domaine_envoi', 'erreurs', 'commandes'));
alter table plateforme.incidents drop constraint incidents_genre_check;
alter table plateforme.incidents add constraint incidents_genre_check
  check (genre in ('page', 'courriels', 'skanfact', 'domaine_envoi', 'erreurs', 'commandes'));

-- Trois jours : un vendredi soir se rattrape le lundi sans alerter personne. Une cliente seulement, ouverte,
-- suspendue ou fermée (ses clients attendent aussi) ; jamais une démonstration.
create function private.surveillance_commandes(p_passage bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into plateforme.surveillance_releves (passage_id, boutique_id, genre, cible, ok, detail)
  select p_passage, x.id, 'commandes', 'commandes à traiter', false,
         left(concat_ws(', ', case when x.n > 0 then format('%s à confirmer depuis le %s', x.n, to_char(x.depuis at time zone 'Africa/Tunis', 'DD/MM')) end,
                              case when x.p > 0 then format('%s à préparer depuis le %s', x.p, to_char(x.preparer_depuis at time zone 'Africa/Tunis', 'DD/MM')) end)
              || coalesce('. Dernier geste de son équipe le ' || to_char(x.geste at time zone 'Africa/Tunis', 'DD/MM'), '. Son équipe n''a encore traité aucune commande'), 300)
    from (select b.id, a.n, a.depuis, (w.j ->> 'a_preparer')::integer as p, (w.j ->> 'preparer_depuis')::timestamptz as preparer_depuis, (w.j ->> 'dernier_geste')::timestamptz as geste
            from plateforme.boutiques b
           cross join lateral (select count(*)::integer as n, min(c.created_at) as depuis from public.commandes c where c.boutique_id = b.id and c.statut in ('a_arbitrer', 'recue')) a
           cross join lateral (select private.commandes_en_attente(b.id) as j) w
           where not b.demonstration and b.statut <> 'en_preparation') x
   where x.depuis < now() - interval '3 days' or (x.preparer_depuis < now() - interval '3 days' and coalesce(x.geste, '-infinity') < now() - interval '3 days')
$$;
revoke execute on function private.surveillance_commandes(bigint) from public, anon, authenticated;

create or replace function public.surveillance_incidents(p_passage bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_cle text;
  v_reglage jsonb := private.alertes_reglage();
begin
  if not exists (select 1 from plateforme.surveillance_passages p where p.id = p_passage) then
    raise exception 'Passage inconnu' using errcode = 'no_data_found';
  end if;

  -- Les erreurs de l'application en série, une fois par passage.
  if not exists (select 1 from plateforme.surveillance_releves x where x.passage_id = p_passage and x.genre = 'erreurs') then
    perform private.surveillance_erreurs(p_passage);
  end if;
  -- Les commandes qu'une boutique ne traite plus (…_diagnostic_et_attente).
  if not exists (select 1 from plateforme.surveillance_releves x where x.passage_id = p_passage and x.genre = 'commandes') then
    perform private.surveillance_commandes(p_passage);
  end if;

  -- Ce qui casse à ce passage : ouvrir, ou prolonger.
  for r in
    select distinct on (private.incident_cle(x.genre, x.boutique_id, x.cible)) x.genre, x.boutique_id, x.cible, x.detail
      from plateforme.surveillance_releves x
     where x.passage_id = p_passage and not x.ok
     order by private.incident_cle(x.genre, x.boutique_id, x.cible), x.id
  loop
    v_cle := private.incident_cle(r.genre, r.boutique_id, r.cible);
    update plateforme.incidents i
       set echecs = i.echecs + 1, dernier_le = now(), detail = coalesce(r.detail, i.detail)
     where i.cle = v_cle and i.clos_le is null;
    if not found then
      insert into plateforme.incidents (cle, genre, boutique_id, cible, detail)
      values (v_cle, r.genre, r.boutique_id, lower(r.cible), r.detail);
    end if;
  end loop;

  -- Ce qui ne casse plus : clore. Une vitrine, quand elle a répondu à ce
  -- passage (ou n'est plus surveillée : boutique fermée, domaine retiré) ;
  -- un domaine d'envoi, quand il est de nouveau vérifié (ou retiré) — il ne
  -- se vérifie qu'une fois par jour ; une file, ou des erreurs en série,
  -- dès qu'elles ne sont plus relevées.
  update plateforme.incidents i
     set clos_le = now()
   where i.clos_le is null
     and not exists (select 1 from plateforme.surveillance_releves x
                      where x.passage_id = p_passage and not x.ok
                        and private.incident_cle(x.genre, x.boutique_id, x.cible) = i.cle)
     and case i.genre
           when 'page' then
             exists (select 1 from plateforme.surveillance_releves x
                      where x.passage_id = p_passage and x.ok and x.genre = 'page' and lower(x.cible) = i.cible)
             or not exists (select 1 from plateforme.domaines d join plateforme.boutiques b on b.id = d.boutique_id
                             where d.hote = i.cible and b.statut = 'active')
           when 'domaine_envoi' then
             not exists (select 1 from plateforme.courriels_boutique c
                          where c.boutique_id = i.boutique_id and c.domaine = i.cible and c.statut is distinct from 'verifie')
           else true
         end;

  -- Quatre-vingt-dix jours d'histoire.
  delete from plateforme.incidents i where i.clos_le < now() - interval '90 days';

  return jsonb_build_object(
    'actives', v_reglage -> 'actives',
    'destinataires', v_reglage -> 'destinataires',
    -- À annoncer : ouvert, au seuil, pas encore annoncé (un jour d'essais au plus).
    'ouverts', coalesce((select jsonb_agg(private.incident_json(i) order by i.genre <> 'page', i.ouvert_le)
                           from plateforme.incidents i
                          where i.clos_le is null and i.alerte_ouverture_le is null
                            and i.echecs >= private.incident_seuil(i.genre) and i.alerte_essais < 24), '[]'::jsonb),
    -- Rétabli, après avoir été annoncé.
    'retablis', coalesce((select jsonb_agg(private.incident_json(i) order by i.clos_le)
                            from plateforme.incidents i
                           where i.clos_le is not null and i.alerte_ouverture_le is not null
                             and i.alerte_cloture_le is null and i.alerte_essais < 24), '[]'::jsonb));
end;
$$;
