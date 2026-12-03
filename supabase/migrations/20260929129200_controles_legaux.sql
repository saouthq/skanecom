-- =====================================================================
-- SkanEcom · l'identité légale contrôlée (revue de Luna n° 2, P4, 03/12)
-- =====================================================================
-- Un matricule fiscal « abc » et un identifiant RNE « 12 » étaient
-- enregistrés et partaient sur les pages légales publiques, alors que le
-- tunnel, lui, refuse un matricule illisible sur une facture. Les réglages
-- appliquent maintenant le même contrôle : le matricule (1234567A/M/000,
-- séparateurs libres), l'identifiant RNE (1234567A), l'adresse
-- électronique. Un champ vide reste permis (rien n'est publié).
-- =====================================================================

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

notify pgrst, 'reload schema';
