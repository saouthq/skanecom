-- =====================================================================
-- SkanEcom · les codes de connexion par e-mail, limités par visiteur
-- =====================================================================
-- L'audit de sécurité du 07/12 (…_comptes_et_codes) limite les codes par
-- ADRESSE : cinq par heure. Rien ne limitait une même CONNEXION : un robot
-- qui annonce des adresses depuis une vitrine (/compte/code-email) faisait
-- partir des codes vers autant de boîtes qu'il voulait — cinq chacune. Quand
-- l'anti-robots (Turnstile) est en place il l'arrête déjà ; sans ses clés,
-- ou s'il est déjoué, plus rien.
--
-- Désormais une même connexion (l'empreinte de son adresse IP, signée par le
-- serveur puis hachée avec la boutique — jamais l'adresse elle-même, comme
-- pour les commandes et la lettre, …_audit_abus) annonce au plus N adresses
-- par heure dans une boutique : réglage compte.max_codes_par_visiteur,
-- 10 par défaut (un client en demande un ou deux ; une box ou un réseau
-- mobile se partagent : la valeur reste large), 0 = sans limite. Au-delà, la
-- vitrine le dit au client (429) et aucun code ne part.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('compte.max_codes_par_visiteur', 'entier', null, '10', 'commande', null, false,
     'Codes de connexion par e-mail, par heure depuis une même connexion',
     'Au-delà, une même connexion (l''adresse internet du visiteur, dont la base ne garde qu''une empreinte) ne reçoit plus de code par e-mail pendant une heure : contre les robots qui font écrire à des boîtes au nom de votre boutique. Une box ou un réseau mobile se partagent : restez large. 0 = sans limite.', 4);

alter table private.visiteurs_gestes drop constraint visiteurs_gestes_geste_check;
alter table private.visiteurs_gestes add constraint visiteurs_gestes_geste_check check (geste in ('commande', 'lettre', 'code_courriel'));

-- L'annonce (reprise de …_turnstile_courriel), avec l'empreinte du visiteur :
-- compte, refuse au-delà de la limite (indice « essais »), puis note le geste.
drop function public.vitrine_annoncer_courriel(uuid, text, boolean);
create function public.vitrine_annoncer_courriel(p_boutique_id uuid, p_email text, p_verifiee boolean default false, p_empreinte text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_empreinte text := private.empreinte_courriel(p_email);
  v_visiteur  bytea := private.empreinte_visiteur(p_boutique_id, p_empreinte);
begin
  if v_empreinte is null or not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut <> 'fermee') then
    return;
  end if;
  perform private.exige_visiteur(p_boutique_id, 'code_courriel', v_visiteur,
    coalesce((private.reglage(p_boutique_id, 'compte.max_codes_par_visiteur') #>> '{}')::integer, 10),
    'Trop de codes demandés depuis cette connexion : réessayez dans une heure, ou appelez la boutique.');
  if v_visiteur is not null then
    insert into private.visiteurs_gestes (boutique_id, geste, empreinte) values (p_boutique_id, 'code_courriel', v_visiteur);
  end if;
  insert into plateforme.courriel_annonces (empreinte, boutique_id, verifiee) values (v_empreinte, p_boutique_id, coalesce(p_verifiee, false))
  on conflict (empreinte) do update set boutique_id = excluded.boutique_id, verifiee = excluded.verifiee, le = now();
  delete from plateforme.courriel_annonces where le < now() - interval '15 minutes';
end;
$$;
revoke execute on function public.vitrine_annoncer_courriel(uuid, text, boolean, text) from public, anon, authenticated;
grant  execute on function public.vitrine_annoncer_courriel(uuid, text, boolean, text) to service_role;

-- gestion_enregistrer_reglages (reprise de …_expiration_commandes) : la borne de compte.max_codes_par_visiteur (1 000).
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
         or (v_cle = 'compte.max_codes_par_visiteur' and (v_val #>> '{}')::numeric > 1000)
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
