-- =====================================================================
-- Ce que la mesure de couverture du 05/12 a fait voir.
--  1. private.est_administrateur : appelée par rien (ni l'application, ni une
--     politique, ni une autre fonction) depuis la séparation console / gestion.
--     Code mort : retirée.
--  2. fidelite.remise_pourcentage et fidelite.palier_millimes : la vitrine les
--     bornait en silence (1 à 30 %, 10 TND au moins). Un commerçant qui tapait
--     45 % voyait « 45 » enregistré et ses clients recevaient 30 %. La borne est
--     maintenant dite à l'enregistrement.
-- =====================================================================

drop function private.est_administrateur(text[]);

create or replace function private.valide_reglage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_def plateforme.reglages_catalogue;
  v_ok  boolean;
begin
  select * into v_def from plateforme.reglages_catalogue where cle = new.cle;
  if not found then
    raise exception 'Réglage inconnu : % (absent de plateforme.reglages_catalogue)', new.cle
      using errcode = 'foreign_key_violation';
  end if;

  v_ok := case v_def.type_valeur
    when 'booleen' then jsonb_typeof(new.valeur) = 'boolean'
    when 'entier'  then jsonb_typeof(new.valeur) = 'number'
                        and (new.valeur #>> '{}')::numeric = trunc((new.valeur #>> '{}')::numeric)
    when 'texte'   then jsonb_typeof(new.valeur) = 'string'
    when 'choix'   then jsonb_typeof(new.valeur) = 'string' and v_def.choix_possibles @> jsonb_build_array(new.valeur)
    when 'liste'   then jsonb_typeof(new.valeur) = 'array'
    when 'objet'   then jsonb_typeof(new.valeur) = 'object'
  end;

  if not coalesce(v_ok, false) then
    raise exception 'Valeur invalide pour le réglage % (type attendu : %) : %',
      new.cle, v_def.type_valeur, new.valeur
      using errcode = 'check_violation';
  end if;

  -- Les bornes que la vitrine appliquerait sinon sans le dire.
  if new.cle = 'fidelite.remise_pourcentage' and (new.valeur #>> '{}')::numeric not between 1 and 30 then
    raise exception 'La remise de fidélité va de 1 à 30 %%.' using errcode = 'check_violation', hint = 'limite';
  end if;
  if new.cle = 'fidelite.palier_millimes' and (new.valeur #>> '{}')::numeric < 10000 then
    raise exception 'Le palier de fidélité est de 10 TND au moins.' using errcode = 'check_violation', hint = 'limite';
  end if;

  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

-- ---------------------------------------------------------------------
--  3. Le préfixe des numéros de commande (commande.prefixe_numero) : un
--     réglage de la plateforme, que rien ne permettait de changer (aucun
--     écran). La console le règle maintenant, sur la fiche de la boutique.
--     Les commandes déjà passées gardent leur numéro ; le compteur de
--     l'année continue (MAY-2026-00012, puis MYM-2026-00013).
-- ---------------------------------------------------------------------
create function public.console_regler_prefixe_commandes(p_acteur uuid, p_boutique_id uuid, p_prefixe text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_slug   text;
  v_avant  text;
  v_neuf   text := upper(btrim(coalesce(p_prefixe, '')));
  v_defaut text;
begin
  perform private.console_exige_admin(p_acteur);
  select b.slug into v_slug from plateforme.boutiques b where b.id = p_boutique_id;
  if v_slug is null then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if v_neuf <> '' and v_neuf !~ '^[A-Z0-9]{2,6}$' then
    raise exception 'Le préfixe fait de 2 à 6 lettres ou chiffres, sans espace ni accent (exemple : MAY).'
      using errcode = 'check_violation', hint = 'prefixe';
  end if;
  v_defaut := upper(left(regexp_replace(v_slug, '[^a-z0-9]', '', 'g'), 3));
  v_avant := nullif(btrim(coalesce(private.reglage(p_boutique_id, 'commande.prefixe_numero') #>> '{}', '')), '');
  if coalesce(v_avant, '') = v_neuf then
    return coalesce(nullif(v_neuf, ''), v_defaut);
  end if;
  if v_neuf = '' then
    delete from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'commande.prefixe_numero';
  else
    insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, 'commande.prefixe_numero', to_jsonb(v_neuf))
      on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
  end if;
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.prefixe_commandes', coalesce(nullif(v_neuf, ''), v_defaut),
    jsonb_build_object('prefixe', v_avant), jsonb_build_object('prefixe', nullif(v_neuf, '')));
  return coalesce(nullif(v_neuf, ''), v_defaut);
end;
$$;

revoke execute on function public.console_regler_prefixe_commandes(uuid, uuid, text) from public, anon, authenticated;
grant  execute on function public.console_regler_prefixe_commandes(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------
--  4. console_sante rend le jour d'ouverture : l'accueil de la console disait
--     « ouverte depuis 21 jours, aucune commande encore » le jour même où une
--     boutique préparée trois semaines ouvrait (il comptait depuis la création).
-- ---------------------------------------------------------------------
create or replace function public.console_sante(p_acteur uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.console_exige_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'livrees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'livree'
                        and coalesce(c.livree_at, c.cloturee_at, c.updated_at) >= now() - interval '30 days'),
      'refusees_30j', (select count(*) from public.commandes c where c.boutique_id = b.id and c.statut = 'refusee'
                        and coalesce(c.cloturee_at, c.updated_at) >= now() - interval '30 days'),
      'derniere_commande', (select max(c.created_at) from public.commandes c where c.boutique_id = b.id),
      -- Le jour de l'ouverture (la dernière mise « active ») : « ouverte depuis N jours » compte de là, pas de la création.
      'ouverte_le', (select max(j.at) from plateforme.journal_audit j where j.boutique_id = b.id and j.action = 'boutique.statut' and j.cible = 'active'),
      'sav', (select jsonb_build_object('n', count(*), 'depuis', min(s.created_at)) from public.sav_demandes s
               where s.boutique_id = b.id and s.statut = 'nouvelle'),
      'devis', (select jsonb_build_object('n', count(*), 'depuis', min(d.created_at)) from public.devis d
                 where d.boutique_id = b.id and d.statut = 'demande'),
      'avis', (select jsonb_build_object('n', count(*), 'depuis', min(a.created_at)) from public.avis a
                where a.boutique_id = b.id and a.statut = 'en_attente'),
      'certificats_erreur', coalesce((select jsonb_agg(d.hote order by d.hote) from plateforme.domaines d
                                       where d.boutique_id = b.id and d.statut_certificat = 'erreur'), '[]'::jsonb),
      'epuises', (select count(*) from public.produits p
                   where p.boutique_id = b.id and p.publie
                     and exists (select 1 from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif)
                     and not exists (select 1 from public.variantes v where v.boutique_id = p.boutique_id and v.produit_id = p.id and v.actif and v.stock > 0)),
      'publies', (select count(*) from public.produits p where p.boutique_id = b.id and p.publie),
      'formule', b.formule
    ) order by b.nom)
    from plateforme.boutiques b), '[]'::jsonb);
end;
$function$;
