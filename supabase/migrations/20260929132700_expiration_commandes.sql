-- =====================================================================
-- SkanEcom · les commandes jamais confirmées rendent leur stock (réglage)
-- =====================================================================
-- Audit de sécurité du 07/12 (…_audit_abus) : une commande de la vitrine
-- reçue mais jamais confirmée garde ses pièces de côté pour toujours — seule
-- une annulation (l'équipe, le client, la suppression du compte) les rend.
-- Des commandes fantômes (un robot, un plaisantin, un client injoignable)
-- immobilisent le stock d'une boutique.
--
-- Réglage commande.expiration_heures (0 = jamais, le défaut : « quand t'as
-- un doute, mets-le en réglage », éteint) : passé ce délai, la commande est
-- annulée d'office, comme un geste du système — le motif le dit, le journal
-- la garde, ses pièces reviennent en stock et le client est prévenu comme
-- pour toute annulation (commande.messages_client, e-mail).
-- Jamais concernées : une commande payée en ligne (ou en cours de paiement),
-- une précommande qui attend son arrivage, une commande saisie par l'équipe
-- ou importée, celle d'un devis accepté.
-- La tâche « expirations » (src/lib/console/taches.ts) passe chaque heure ;
-- la console la suit avec les autres (État technique → Tâches de fond).
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.expiration_heures', 'entier', null, '0', 'commande', null, false,
     'Annuler les commandes non confirmées après',
     'Une commande de la vitrine reçue mais jamais confirmée garde ses pièces de côté. Passé ce délai (en heures), elle est annulée d''office : ses pièces reviennent en stock et le client est prévenu comme pour une annulation. Jamais pour une commande payée en ligne, une précommande qui attend son arrivage, une commande saisie par l''équipe ou celle d''un devis. 0 = jamais.', 4);

-- Les commandes dont le délai est passé, boutique par boutique.
create function private.commandes_a_expirer()
returns table (boutique_id uuid, commande_id uuid, heures integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.boutique_id, c.id, r.heures
    from (select b.id, coalesce((private.reglage(b.id, 'commande.expiration_heures') #>> '{}')::integer, 0) as heures
            from plateforme.boutiques b
           where b.statut = 'active') r
    join public.commandes c on c.boutique_id = r.id
   where r.heures > 0
     and c.statut in ('recue', 'a_arbitrer')
     and c.created_at < now() - make_interval(hours => r.heures)
     and c.origine = 'vitrine'
     and c.mode_paiement = 'cod'
     and c.statut_paiement <> 'paye'
     and not coalesce(c.en_attente_arrivage, false)
     and not exists (select 1 from public.devis d where d.commande_id = c.id)
$$;
revoke execute on function private.commandes_a_expirer() from public, anon, authenticated;

-- La tâche de l'heure : chaque commande dont le délai est passé, annulée d'office.
create function public.commandes_expirer(p_limite integer default 500)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v   record;
  v_n integer := 0;
begin
  for v in select x.boutique_id, x.commande_id, x.heures from private.commandes_a_expirer() x
            limit greatest(1, least(coalesce(p_limite, 500), 5000)) loop
    -- Un geste de l'équipe a pu passer entre-temps (la confirmation, à la même seconde) : la ligne
    -- relue sous son verrou décide.
    update public.commandes c
       set statut = 'annulee',
           -- Lu par l'équipe (le journal) et par le client (l'e-mail d'annulation : « Motif : … »).
           motif_annulation = format('Commande non confirmée dans les %s heures : annulée d''office.', v.heures)
     where c.id = v.commande_id and c.boutique_id = v.boutique_id
       and c.statut in ('recue', 'a_arbitrer');
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end;
$$;
comment on function public.commandes_expirer(integer) is
  'Tâche de l''heure (src/lib/console/taches.ts) : annule d''office les commandes de la vitrine reçues et jamais confirmées dans le délai du réglage commande.expiration_heures de leur boutique (0 = jamais). Rend le nombre de commandes annulées.';
revoke execute on function public.commandes_expirer(integer) from public, anon, authenticated;
grant  execute on function public.commandes_expirer(integer) to service_role;

-- La tâche, suivie par la console avec les autres.
alter table plateforme.taches_tours drop constraint taches_tours_tache_check;
alter table plateforme.taches_tours add constraint taches_tours_tache_check
  check (tache in ('courriels', 'skanfact', 'lettres', 'expirations'));

CREATE OR REPLACE FUNCTION private.taches_restants(p_tache text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_tache
    when 'courriels' then (select count(*)::int from public.courriels_commandes c where c.etat = 'a_envoyer')
    when 'skanfact' then (select count(*)::int from public.skanfact_envois e where e.etat = 'a_envoyer')
                       + (select count(*)::int from plateforme.skanfact_coupures k)
    when 'lettres' then (select count(*)::int from public.lettre_envois e
                           join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                          where e.statut = 'a_envoyer')
    when 'expirations' then (select count(*)::int from private.commandes_a_expirer())
    else 0 end
$function$;

-- console_taches (reprise de …_lettre_envoi) : la tâche « expirations » en plus.
CREATE OR REPLACE FUNCTION public.console_taches(p_acteur uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out jsonb := '[]'::jsonb;
  v_tache text;
begin
  perform private.console_exige_admin(p_acteur);
  foreach v_tache in array array['courriels', 'skanfact', 'lettres', 'expirations'] loop
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'tache', v_tache,
      'dernier', (select jsonb_build_object('debut', t.debut, 'fin', t.fin, 'ok', t.ok, 'faits', t.faits, 'echecs', t.echecs,
                                            'restants', t.restants, 'detail', t.detail, 'declencheur', t.declencheur)
                    from plateforme.taches_tours t where t.tache = v_tache order by t.debut desc limit 1),
      'derniere_heure', (select max(t.debut) from plateforme.taches_tours t where t.tache = v_tache and t.declencheur = 'heure'),
      'tours_24h', (select count(*) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'faits_24h', (select coalesce(sum(t.faits), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'echecs_24h', (select coalesce(sum(t.echecs), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'en_file', private.taches_restants(v_tache),
      'dus', case v_tache
               when 'courriels' then (select count(*) from public.courriels_commandes c where c.etat = 'a_envoyer' and c.prochain_essai <= now())
               when 'lettres' then (select count(*) from public.lettre_envois e
                                      join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                                     where e.statut = 'a_envoyer' and (e.pris_le is null or e.pris_le < now() - interval '10 minutes'))
               when 'expirations' then (select count(*) from private.commandes_a_expirer())
               else (select count(*) from public.skanfact_envois e where e.etat = 'a_envoyer' and e.prochain_essai <= now()) end
    ));
  end loop;
  return jsonb_build_object('taches', v_out, 'surveillance', (
    select jsonb_build_object('debut', p.debut, 'fin', p.fin, 'declencheur', p.declencheur, 'verifies', p.verifies, 'defauts', p.defauts)
      from plateforme.surveillance_passages p order by p.debut desc limit 1));
end;
$function$;


-- gestion_enregistrer_reglages (reprise de …_audit_abus) : la borne de commande.expiration_heures (720 heures, trente jours).
CREATE OR REPLACE FUNCTION public.gestion_enregistrer_reglages(p_boutique_id uuid, p_valeurs jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cle   text;
  v_val   jsonb;
  v_def   plateforme.reglages_catalogue;
  v_avant jsonb;
  v_av    jsonb := '{}'::jsonb;
  v_ap    jsonb := '{}'::jsonb;
  v_n     integer := 0;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if p_valeurs is null or jsonb_typeof(p_valeurs) <> 'object' then
    raise exception 'Réglages illisibles' using errcode = 'check_violation', hint = 'valeurs';
  end if;
  -- Deux enregistrements simultanés de la même boutique passent l'un après l'autre.
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for no key update;

  for v_cle, v_val in select * from jsonb_each(p_valeurs) loop
    select * into v_def from plateforme.reglages_catalogue c where c.cle = v_cle;
    if not found or not v_def.modifiable_boutique then
      raise exception 'Réglage non modifiable depuis la boutique : %', v_cle using errcode = 'check_violation', hint = 'cle';
    end if;
    if v_def.module is not null and not exists (
         select 1 from plateforme.modules_actifs ma
          where ma.boutique_id = p_boutique_id and ma.module = v_def.module and ma.actif) then
      raise exception 'Le réglage % dépend d''un module que la boutique n''a pas', v_cle using errcode = 'check_violation', hint = 'module';
    end if;
    -- Bornes de bon sens (le type, lui, est vérifié par private.valide_reglage).
    if v_def.type_valeur = 'entier' and jsonb_typeof(v_val) = 'number' and (
         (v_val #>> '{}')::numeric < 0
         or (v_cle = 'commande.max_en_attente' and (v_val #>> '{}')::numeric > 50)
         or (v_cle = 'commande.max_par_visiteur' and (v_val #>> '{}')::numeric > 1000)
         or (v_cle = 'commande.max_par_article' and (v_val #>> '{}')::numeric > 999)
         or (v_cle = 'commande.max_pieces' and (v_val #>> '{}')::numeric > 49950)
         or (v_cle = 'commande.expiration_heures' and (v_val #>> '{}')::numeric > 720)
         or (v_cle like '%millimes' and (v_val #>> '{}')::numeric > 100000000)) then
      raise exception 'Valeur hors limites pour %', v_def.libelle_fr using errcode = 'check_violation', hint = 'limite';
    end if;
    if v_cle in ('contact.whatsapp', 'contact.telephone') and jsonb_typeof(v_val) = 'string'
       and v_val #>> '{}' <> '' and v_val #>> '{}' !~ '^[0-9]{8,15}$' then
      raise exception 'Numéro invalide pour % : chiffres seulement, indicatif compris (exemple : 21612345678)', v_def.libelle_fr
        using errcode = 'check_violation', hint = 'numero';
    end if;

    -- L'identité légale part sur les pages publiques : le même contrôle qu'au tunnel (revue de Luna n° 2, P4).
    if v_cle = 'legal.matricule_fiscal' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and (char_length(v_val #>> '{}') > 30
            or regexp_replace(upper(v_val #>> '{}'), '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z][A-Z0-9]{0,8}$') then
      raise exception 'Le matricule fiscal : sept chiffres et une lettre, puis le reste (par exemple 1234567A/M/000)'
        using errcode = 'check_violation', hint = 'legal';
    end if;
    if v_cle = 'legal.identifiant_rne' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and regexp_replace(upper(v_val #>> '{}'), '[^A-Z0-9]', '', 'g') !~ '^[0-9]{7,8}[A-Z]$' then
      raise exception 'L''identifiant RNE : sept chiffres et une lettre (par exemple 1234567A), tel qu''il figure sur l''extrait du registre'
        using errcode = 'check_violation', hint = 'legal';
    end if;
    if v_cle = 'legal.email' and jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
       and btrim(v_val #>> '{}') !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
      raise exception 'L''adresse électronique légale est illisible (par exemple contact@maboutique.tn)'
        using errcode = 'check_violation', hint = 'legal';
    end if;

    v_avant := coalesce((select r.valeur from public.reglages r where r.boutique_id = p_boutique_id and r.cle = v_cle), v_def.defaut);
    if v_avant = v_val then
      continue;
    end if;
    if v_val = v_def.defaut then
      delete from public.reglages where boutique_id = p_boutique_id and cle = v_cle;
    else
      insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, v_cle, v_val)
      on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
    end if;
    v_av := v_av || jsonb_build_object(v_cle, v_avant);
    v_ap := v_ap || jsonb_build_object(v_cle, v_val);
    v_n := v_n + 1;
  end loop;

  -- Au moins une façon de payer : sans elle, plus personne ne peut commander.
  if not coalesce((private.reglage(p_boutique_id, 'paiement.cod_actif'))::boolean, true)
     and not (coalesce((private.reglage(p_boutique_id, 'paiement.konnect_actif'))::boolean, false)
              and exists (select 1 from plateforme.modules_actifs ma
                           where ma.boutique_id = p_boutique_id and ma.module = 'paiement_en_ligne' and ma.actif)) then
    raise exception 'Il faut au moins un moyen de paiement : gardez le paiement à la livraison'
      using errcode = 'check_violation', hint = 'paiement';
  end if;

  if v_n > 0 then
    perform private.console_trace(auth.uid(), p_boutique_id, 'reglages.modifier', null, v_av, v_ap);
  end if;
  return v_n;
end;
$function$;
