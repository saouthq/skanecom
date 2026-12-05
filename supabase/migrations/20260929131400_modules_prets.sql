-- =====================================================================
-- SkanEcom · des modules prêts à servir (audit des modules à l'écran, 05/12)
-- =====================================================================
-- Un module activé n'est pas toujours visible : le retrait attend l'adresse
-- du magasin, « Demander conseil » un numéro WhatsApp, le paiement en ligne
-- le compte Konnect, SkanFact sa connexion. La console le disait « proposé
-- dès maintenant » et le commerçant n'en savait rien. Maintenant :
--   · private.module_manque : ce qui manque à un module actif (ou rien) ;
--   · public.gestion_modules_a_finir : pour « Aujourd'hui » et les Réglages ;
--   · public.console_module_manque : pour le message de la console.
-- Et les avoirs (…_restes_relecture) quittent la liste des codes promo :
-- à part, avec leur solde, ni réglables ni supprimables (l'argent du client).
-- =====================================================================

create function private.module_manque(p_boutique_id uuid, p_module text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_module
    when 'retrait_magasin' then
      case when coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.adresse') #>> '{}'), ''), '') = ''
             or coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.ville') #>> '{}'), ''), '') = ''
           then 'l''adresse et la ville du magasin' end
    when 'conseil_whatsapp' then
      case when coalesce(nullif(btrim(private.reglage(p_boutique_id, 'contact.whatsapp') #>> '{}'), ''), '') = ''
           then 'un numéro WhatsApp' end
    when 'paiement_en_ligne' then
      case when not private.konnect_pret(p_boutique_id) then 'le compte Konnect de la boutique' end
    when 'skanfact' then
      case when not exists (select 1 from plateforme.skanfact_connexions c where c.boutique_id = p_boutique_id)
           then 'la connexion à SkanFact' end
  end;
$$;
revoke execute on function private.module_manque(uuid, text) from public, anon, authenticated;

-- Les modules actifs de la boutique à qui il manque quelque chose (propriétaire et administrateurs).
create function public.gestion_modules_a_finir(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('module', m.code, 'libelle', m.libelle_fr, 'manque', x.manque) order by m.position), '[]'::jsonb)
    from plateforme.modules_actifs a
    join plateforme.modules m on m.code = a.module
    cross join lateral (select private.module_manque(a.boutique_id, a.module) as manque) x
   where a.boutique_id = p_boutique_id and a.actif and x.manque is not null
     and private.est_membre(p_boutique_id, '{proprietaire,admin}');
$$;
revoke execute on function public.gestion_modules_a_finir(uuid) from public, anon;
grant  execute on function public.gestion_modules_a_finir(uuid) to authenticated, service_role;

-- La console, au moment d'activer : ce qui manque encore (le message le dit).
create function public.console_module_manque(p_boutique_id uuid, p_module text)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select private.module_manque(p_boutique_id, p_module) $$;
revoke execute on function public.console_module_manque(uuid, text) from public, anon, authenticated;
grant  execute on function public.console_module_manque(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Les avoirs, à part des codes promo
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestion_codes_promo(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  return (
    with stats as (
      select c.id,
             (count(o.id) filter (where o.statut <> 'annulee'))::integer          as utilisations,
             coalesce(sum(o.remise_millimes) filter (where o.statut <> 'annulee'), 0) as remises,
             coalesce(sum(o.total_millimes)  filter (where o.statut <> 'annulee'), 0) as ventes,
             coalesce(sum(o.total_millimes)  filter (where o.statut = 'livree'), 0)   as encaisse,
             max(o.created_at) filter (where o.statut <> 'annulee')                   as derniere,
             count(o.id) > 0                                                          as a_servi
        from public.codes_promo c
        left join public.commandes o on o.boutique_id = c.boutique_id and o.code_promo_id = c.id
       where c.boutique_id = p_boutique_id and not c.avoir
       group by c.id
    ), lignes as (
      select c.*, s.utilisations, s.remises, s.ventes, s.encaisse, s.derniere, s.a_servi,
             private.etat_code(c, s.utilisations) as etat
        from public.codes_promo c join stats s on s.id = c.id
    )
    select jsonb_build_object(
      'actif', private.promotions_actif(p_boutique_id),
      'compteurs', jsonb_build_object(
        'vivants',          count(*) filter (where l.etat in ('actif', 'programme')),
        'termines',         count(*) filter (where l.etat not in ('actif', 'programme')),
        'utilisations',     coalesce(sum(l.utilisations), 0),
        'remises_millimes', coalesce(sum(l.remises), 0),
        'ventes_millimes',  coalesce(sum(l.ventes), 0)),
      'codes', coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'code', l.code, 'type', l.type, 'valeur', l.valeur, 'minimum_millimes', l.minimum_millimes,
        'debut', l.debut, 'fin', l.fin,
        -- Les jours de l'écran, heure de Tunis : le premier, et le dernier inclus.
        'debut_jour', (l.debut at time zone 'Africa/Tunis')::date,
        'fin_jour', ((l.fin at time zone 'Africa/Tunis') - interval '1 second')::date,
        'limite_utilisations', l.limite_utilisations, 'une_fois_par_client', l.une_fois_par_client,
        'actif', l.actif, 'etat', l.etat, 'note', l.note,
        'utilisations', l.utilisations, 'remises_millimes', l.remises, 'ventes_millimes', l.ventes,
        'encaisse_millimes', l.encaisse, 'derniere_utilisation', l.derniere, 'a_servi', l.a_servi,
        'cree_le', l.created_at, 'cree_par', (select u.email from auth.users u where u.id = l.cree_par))
        order by (l.etat in ('actif', 'programme')) desc, l.created_at desc, l.code), '[]'::jsonb),
      -- Les avoirs rendus sur des retours : à part, avec ce qui en reste (…_modules_prets).
      'avoirs', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', a.id, 'code', a.code, 'valeur', a.valeur, 'solde_millimes', private.avoir_solde(a.boutique_id, a.id),
          'fin', a.fin, 'actif', a.actif, 'note', a.note, 'cree_le', a.created_at)
          order by (private.avoir_solde(a.boutique_id, a.id) > 0 and a.actif and (a.fin is null or a.fin > now())) desc, a.created_at desc), '[]'::jsonb)
        from public.codes_promo a where a.boutique_id = p_boutique_id and a.avoir))
    from lignes l
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_enregistrer_code(p_boutique_id uuid, p_code_id uuid, p_code text, p_type text, p_valeur bigint, p_minimum bigint DEFAULT 0, p_debut date DEFAULT NULL::date, p_fin date DEFAULT NULL::date, p_limite integer DEFAULT NULL::integer, p_une_fois boolean DEFAULT true, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_code   text := private.code_saisi(p_code);
  v_valeur bigint := case when p_type = 'livraison' then null else p_valeur end;
  v_note   text := nullif(btrim(coalesce(p_note, '')), '');
  v_debut  timestamptz := (p_debut::timestamp at time zone 'Africa/Tunis');
  v_fin    timestamptz := ((p_fin + 1)::timestamp at time zone 'Africa/Tunis');
  v_avant  public.codes_promo;
  v_apres  public.codes_promo;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.promotions_actif(p_boutique_id) then
    raise exception 'Les codes promo ne sont pas ouverts pour cette boutique' using errcode = 'check_violation', hint = 'module';
  end if;
  if v_code is null or v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,23}$' then
    raise exception 'Le code : de 3 à 24 lettres ou chiffres, sans espace ni accent (le tiret est permis)'
      using errcode = 'check_violation', hint = 'code';
  end if;
  if p_type is null or p_type not in ('pourcentage', 'montant', 'livraison') then
    raise exception 'Choisissez ce que le code offre' using errcode = 'check_violation', hint = 'type';
  end if;
  if p_type = 'pourcentage' and (v_valeur is null or v_valeur not between 1 and 90) then
    raise exception 'Une remise de 1 à 90 %%' using errcode = 'check_violation', hint = 'valeur';
  end if;
  if p_type = 'montant' and (v_valeur is null or v_valeur not between 1000 and 100000000) then
    raise exception 'Un montant d''au moins 1 TND' using errcode = 'check_violation', hint = 'valeur';
  end if;
  if coalesce(p_minimum, 0) not between 0 and 100000000 then
    raise exception 'Le minimum d''achat est illisible' using errcode = 'check_violation', hint = 'minimum';
  end if;
  if v_debut is not null and v_fin is not null and v_fin <= v_debut then
    raise exception 'Le dernier jour vient après le premier' using errcode = 'check_violation', hint = 'dates';
  end if;
  if p_limite is not null and p_limite not between 1 and 1000000 then
    raise exception 'Un nombre d''utilisations de 1 à 1 000 000, ou aucune limite' using errcode = 'check_violation', hint = 'limite';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'La note compte 200 caractères au plus' using errcode = 'check_violation', hint = 'note';
  end if;

  if p_code_id is null then
    begin
      insert into public.codes_promo (boutique_id, code, type, valeur, minimum_millimes, debut, fin,
                                      limite_utilisations, une_fois_par_client, note, cree_par)
      values (p_boutique_id, v_code, p_type, v_valeur, coalesce(p_minimum, 0), v_debut, v_fin,
              p_limite, coalesce(p_une_fois, true), v_note, auth.uid())
      returning * into v_apres;
    exception when unique_violation then
      raise exception 'Ce code existe déjà dans votre boutique' using errcode = 'check_violation', hint = 'doublon';
    end;
    perform private.console_trace(auth.uid(), p_boutique_id, 'code_promo.creer', v_apres.id::text, null,
      jsonb_build_object('code', v_apres.code, 'type', v_apres.type, 'valeur', v_apres.valeur));
  else
    select c.* into v_avant from public.codes_promo c where c.boutique_id = p_boutique_id and c.id = p_code_id for update;
    if not found then
      raise exception 'Ce code n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
    end if;
    -- Un avoir est l'argent d'un client : son montant ne se règle pas (annuler le retour, s'il était une erreur).
    if v_avant.avoir then
      raise exception 'Un avoir ne se règle pas : c''est l''argent rendu au client. Coupez-le, ou annulez le retour s''il était une erreur'
        using errcode = 'check_violation', hint = 'avoir';
    end if;
    if (v_code, p_type, v_valeur) is distinct from (v_avant.code, v_avant.type, v_avant.valeur)
       and exists (select 1 from public.commandes o where o.boutique_id = p_boutique_id and o.code_promo_id = v_avant.id) then
      raise exception 'Ce code a déjà servi : son nom et sa remise ne changent plus. Créez-en un autre'
        using errcode = 'check_violation', hint = 'servi';
    end if;
    begin
      update public.codes_promo set
        code = v_code, type = p_type, valeur = v_valeur, minimum_millimes = coalesce(p_minimum, 0),
        debut = v_debut, fin = v_fin, limite_utilisations = p_limite,
        une_fois_par_client = coalesce(p_une_fois, true), note = v_note
      where boutique_id = p_boutique_id and id = v_avant.id
      returning * into v_apres;
    exception when unique_violation then
      raise exception 'Ce code existe déjà dans votre boutique' using errcode = 'check_violation', hint = 'doublon';
    end;
    perform private.console_trace(auth.uid(), p_boutique_id, 'code_promo.modifier', v_apres.id::text,
      to_jsonb(v_avant) - '{boutique_id,cree_par,created_at,updated_at}'::text[],
      to_jsonb(v_apres) - '{boutique_id,cree_par,created_at,updated_at}'::text[]);
  end if;
  return jsonb_build_object('id', v_apres.id, 'code', v_apres.code);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_geste_code(p_boutique_id uuid, p_code_id uuid, p_geste text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c public.codes_promo;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select c.* into v_c from public.codes_promo c where c.boutique_id = p_boutique_id and c.id = p_code_id for update;
  if not found then
    raise exception 'Ce code n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  case p_geste
    when 'couper', 'reactiver' then
      if v_c.actif = (p_geste = 'reactiver') then
        raise exception '%', case when v_c.actif then 'Ce code est déjà actif' else 'Ce code est déjà coupé' end
          using errcode = 'check_violation', hint = 'etat';
      end if;
      if p_geste = 'reactiver' and not v_c.avoir and not private.promotions_actif(p_boutique_id) then
        raise exception 'Les codes promo ne sont pas ouverts pour cette boutique' using errcode = 'check_violation', hint = 'module';
      end if;
      update public.codes_promo set actif = (p_geste = 'reactiver') where boutique_id = p_boutique_id and id = v_c.id;
      perform private.console_trace(auth.uid(), p_boutique_id, 'code_promo.' || p_geste, v_c.id::text,
        jsonb_build_object('code', v_c.code, 'actif', v_c.actif), jsonb_build_object('code', v_c.code, 'actif', p_geste = 'reactiver'));
    when 'retirer' then
      if v_c.avoir then
        raise exception 'Un avoir ne se retire pas : c''est l''argent rendu au client. Coupez-le, ou annulez le retour s''il était une erreur'
          using errcode = 'check_violation', hint = 'avoir';
      end if;
      if exists (select 1 from public.commandes o where o.boutique_id = p_boutique_id and o.code_promo_id = v_c.id) then
        raise exception 'Ce code a déjà servi : coupez-le plutôt, les commandes le citent' using errcode = 'check_violation', hint = 'servi';
      end if;
      delete from public.codes_promo where boutique_id = p_boutique_id and id = v_c.id;
      perform private.console_trace(auth.uid(), p_boutique_id, 'code_promo.retirer', v_c.id::text,
        jsonb_build_object('code', v_c.code, 'type', v_c.type, 'valeur', v_c.valeur), null);
    else
      raise exception 'Geste inconnu' using errcode = 'check_violation', hint = 'geste';
  end case;
  return jsonb_build_object('code', v_c.code, 'geste', p_geste);
end;
$function$;
