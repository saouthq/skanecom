-- ============================================================================
-- LES PRIX BARRÉS ONT UN DERNIER JOUR
--
-- Vécu le 28/12 (alpha, nadia N074, console N064) : « le 31 à minuit je danse,
-- mes robes resteront à −15 % ». Une opération ne se terminait qu'à la main ;
-- les codes promo, eux, avaient un dernier jour. Et personne ne savait ce que
-- deviennent les prix si la formule qui ouvre les promotions s'arrête.
--
-- Règles :
--   · un dernier jour, inclus, facultatif : à minuit (heure de Tunis) les prix
--     d'avant reviennent, comme si l'équipe avait touché « Terminer » ;
--   · trois gardiens, pour que ce soit vrai à la minute : la tâche de l'heure
--     (public.soldes_terminer_dues, qui passe à minuit pile et rend les
--     boutiques dont la vitrine se renouvelle) ; le panier et la commande, qui
--     rendent les prix d'eux-mêmes si la tâche tarde (private.soldes_echues :
--     avant de chiffrer, dans une transaction à part de la commande, que son
--     refus « un prix a changé » n'annule pas) ;
--   · la date se change ou se retire pendant l'opération, module coupé compris ;
--   · le module coupé (un essai fini, une formule plus petite) n'arrête RIEN de
--     ce qui est promis aux clients : l'opération va jusqu'à son dernier jour,
--     puis rend ses prix ; sans dernier jour, elle attend qu'on la termine, et
--     « Aujourd'hui » le rappelle.
-- ============================================================================

alter table public.soldes
  add column fin timestamptz,
  add column d_office boolean not null default false,
  add constraint soldes_fin_apres check (fin is null or fin > lancees_le);
comment on column public.soldes.fin is 'L''instant où les prix d''avant reviennent d''eux-mêmes (minuit après le dernier jour, heure de Tunis) ; vide : à la main.';
comment on column public.soldes.d_office is 'Terminée à son heure, sans personne.';
create index soldes_dues_idx on public.soldes (fin) where statut = 'en_cours' and fin is not null;

alter table plateforme.taches_tours
  drop constraint taches_tours_tache_check,
  add constraint taches_tours_tache_check check (tache in ('courriels', 'skanfact', 'lettres', 'expirations', 'indexnow', 'search_console', 'prix_barres'));

-- Le dernier jour choisi → l'instant où tout revient. Refusé : hier, ou dans plus d'un an.
create function private.solde_fin(p_jour date)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_aujourdhui date := (now() at time zone 'Africa/Tunis')::date;
begin
  if p_jour is null then
    return null;
  end if;
  if p_jour < v_aujourdhui then
    raise exception 'Le dernier jour est déjà passé : choisissez aujourd''hui ou après' using errcode = 'check_violation', hint = 'fin';
  end if;
  if p_jour > v_aujourdhui + 366 then
    raise exception 'Le dernier jour est dans plus d''un an : vérifiez l''année' using errcode = 'check_violation', hint = 'fin';
  end if;
  return ((p_jour + 1)::timestamp) at time zone 'Africa/Tunis';
end;
$$;

-- Rendre les prix d'une opération : ce que « Terminer » faisait, partagé par la main et par l'heure.
create function private.solde_terminer(p_boutique_id uuid, p_solde_id uuid, p_acteur uuid, p_d_office boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_solde   public.soldes;
  v_rendues integer;
  v_gardees integer;
begin
  select s.* into v_solde from public.soldes s where s.boutique_id = p_boutique_id and s.id = p_solde_id for update;
  if not found then
    raise exception 'Cette opération n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  if v_solde.statut <> 'en_cours' then
    raise exception 'Cette opération est déjà terminée' using errcode = 'check_violation', hint = 'etat';
  end if;
  perform 1 from public.variantes v
   where v.boutique_id = p_boutique_id and v.id in (select l.variante_id from public.soldes_lignes l where l.boutique_id = p_boutique_id and l.solde_id = p_solde_id)
   order by v.id for update;

  -- Rendues : celles dont le prix est encore le prix remisé.
  update public.soldes_lignes l set issue = case when v.prix_millimes = l.prix_solde then 'rendue' else 'gardee' end
    from public.variantes v
   where l.boutique_id = p_boutique_id and l.solde_id = p_solde_id and v.boutique_id = p_boutique_id and v.id = l.variante_id;
  update public.variantes v set prix_millimes = l.prix_avant, prix_barre_millimes = l.prix_barre_avant
    from public.soldes_lignes l
   where l.boutique_id = p_boutique_id and l.solde_id = p_solde_id and l.issue = 'rendue'
     and v.boutique_id = p_boutique_id and v.id = l.variante_id;
  select count(*) filter (where l.issue = 'rendue'), count(*) filter (where l.issue = 'gardee') into v_rendues, v_gardees
    from public.soldes_lignes l where l.boutique_id = p_boutique_id and l.solde_id = p_solde_id;
  perform private.rafraichit_prix_min(p_boutique_id, x.produit_id)
     from (select distinct v.produit_id from public.soldes_lignes l
             join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
            where l.boutique_id = p_boutique_id and l.solde_id = p_solde_id) x;

  update public.soldes set statut = 'terminees', terminees_le = clock_timestamp(), terminees_par = p_acteur, d_office = p_d_office
   where boutique_id = p_boutique_id and id = p_solde_id;
  perform private.console_trace(p_acteur, p_boutique_id, 'soldes.terminer', p_solde_id::text,
    jsonb_build_object('statut', 'en_cours'),
    jsonb_build_object('nom', v_solde.nom, 'statut', 'terminees', 'rendues', v_rendues, 'gardees', v_gardees) || case when p_d_office then '{"d_office": true}'::jsonb else '{}'::jsonb end);
  return jsonb_build_object('nom', v_solde.nom, 'rendues', v_rendues, 'gardees', v_gardees);
end;
$$;

-- Les opérations de cette boutique dont l'heure est passée : rendues sur-le-champ (le panier, la commande).
create function private.soldes_echues(p_boutique_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select s.id from public.soldes s where s.boutique_id = p_boutique_id and s.statut = 'en_cours' and s.fin <= now() order by s.id loop
    -- (un autre passage a pu la terminer à l'instant)
    begin
      perform private.solde_terminer(p_boutique_id, v_id, null, true);
    exception when check_violation then null;
    end;
  end loop;
end;
$$;

-- La tâche de l'heure : toutes les boutiques. Rend celles dont la vitrine se renouvelle, y compris celles que le
-- panier vient de terminer. Une opération qui casse n'empêche pas les autres.
create function public.soldes_terminer_dues(p_limite integer default 200)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v        record;
  v_faits  integer := 0;
  v_echecs integer := 0;
  v_raison text;
begin
  for v in select s.boutique_id, s.id from public.soldes s where s.statut = 'en_cours' and s.fin <= now()
            order by s.fin limit greatest(1, least(coalesce(p_limite, 200), 2000)) loop
    begin
      perform private.solde_terminer(v.boutique_id, v.id, null, true);
      v_faits := v_faits + 1;
    exception when others then
      if sqlerrm not like 'Cette opération est déjà terminée%' then
        v_echecs := v_echecs + 1;
        v_raison := sqlerrm;
      end if;
    end;
  end loop;
  return jsonb_build_object('faits', v_faits, 'echecs', v_echecs, 'raison', v_raison,
    'boutiques', (select coalesce(jsonb_agg(distinct b.slug), '[]'::jsonb) from public.soldes s join plateforme.boutiques b on b.id = s.boutique_id
                   where s.d_office and s.terminees_le > now() - interval '70 minutes'));
end;
$$;

create or replace function public.gestion_terminer_soldes(p_boutique_id uuid, p_solde_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return private.solde_terminer(p_boutique_id, p_solde_id, auth.uid(), false);
end;
$$;

-- Le dernier jour, changé ou retiré pendant l'opération (module coupé compris : c'est ce qui la termine).
create function public.gestion_dater_soldes(p_boutique_id uuid, p_solde_id uuid, p_dernier_jour date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_solde public.soldes;
  v_fin   timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select s.* into v_solde from public.soldes s where s.boutique_id = p_boutique_id and s.id = p_solde_id for update;
  if not found then
    raise exception 'Cette opération n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'introuvable';
  end if;
  if v_solde.statut <> 'en_cours' then
    raise exception 'Cette opération est déjà terminée' using errcode = 'check_violation', hint = 'etat';
  end if;
  v_fin := private.solde_fin(p_dernier_jour);
  if v_fin is distinct from v_solde.fin then
    update public.soldes set fin = v_fin where boutique_id = p_boutique_id and id = p_solde_id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'soldes.dater', p_solde_id::text,
      jsonb_build_object('nom', v_solde.nom, 'dernier_jour', (v_solde.fin at time zone 'Africa/Tunis')::date - 1),
      jsonb_build_object('nom', v_solde.nom, 'dernier_jour', p_dernier_jour));
  end if;
  return jsonb_build_object('nom', v_solde.nom, 'dernier_jour', p_dernier_jour);
end;
$$;

-- Lancer : le dernier jour avec le reste (le reste, tel que 104500).
drop function if exists public.gestion_lancer_soldes(uuid, text, uuid, integer);
create function public.gestion_lancer_soldes(p_boutique_id uuid, p_nom text, p_categorie_id uuid, p_pourcentage integer, p_dernier_jour date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_nom   text := nullif(btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')), '');
  v_solde public.soldes;
  v_n     integer;
  v_deja  integer;
  v_fin   timestamptz;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  if not private.promotions_actif(p_boutique_id) then
    raise exception 'Les promotions ne sont pas ouvertes pour cette boutique' using errcode = 'check_violation', hint = 'module';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 60 then
    raise exception 'Donnez un nom à l''opération (« Soldes d''hiver »), 60 caractères au plus' using errcode = 'check_violation', hint = 'nom';
  end if;
  if p_pourcentage is null or p_pourcentage not between 5 and 90 then
    raise exception 'Une remise de 5 à 90 %%' using errcode = 'check_violation', hint = 'pourcentage';
  end if;
  if p_categorie_id is not null and not exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.id = p_categorie_id) then
    raise exception 'Ce rayon n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'rayon';
  end if;

  v_fin := private.solde_fin(p_dernier_jour);

  -- Deux lancements simultanés de la même boutique passent l'un après
  -- l'autre (le second voit les déclinaisons prises par le premier).
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for no key update;
  -- Les déclinaisons, verrouillées dans l'ordre du tunnel (public.passer_commande) :
  -- une commande en cours passe avant ou après, jamais entre les deux.
  perform 1 from public.variantes v
   where v.boutique_id = p_boutique_id and v.id in (select r.variante_id from private.variantes_du_rayon(p_boutique_id, p_categorie_id) r)
   order by v.id for update;

  insert into public.soldes (boutique_id, nom, categorie_id, pourcentage, lancees_par, fin)
  values (p_boutique_id, v_nom, p_categorie_id, p_pourcentage, auth.uid(), v_fin)
  returning * into v_solde;

  -- Celles qui ne sont pas déjà remisées par une opération en cours.
  insert into public.soldes_lignes (boutique_id, solde_id, variante_id, prix_avant, prix_barre_avant, prix_solde)
  select p_boutique_id, v_solde.id, v.id, v.prix_millimes, v.prix_barre_millimes, private.prix_solde(v.prix_millimes, p_pourcentage)
    from public.variantes v
   where v.boutique_id = p_boutique_id
     and v.id in (select r.variante_id from private.variantes_du_rayon(p_boutique_id, p_categorie_id) r)
     and not private.variante_en_soldes(p_boutique_id, v.id)
     and private.prix_solde(v.prix_millimes, p_pourcentage) < v.prix_millimes;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Rien à remiser dans ce rayon : il est vide, ou déjà en promotion' using errcode = 'check_violation', hint = 'vide';
  end if;
  v_deja := (select count(*) from private.variantes_du_rayon(p_boutique_id, p_categorie_id)) - v_n;

  update public.variantes v set prix_barre_millimes = l.prix_avant, prix_millimes = l.prix_solde
    from public.soldes_lignes l
   where l.boutique_id = p_boutique_id and l.solde_id = v_solde.id and v.boutique_id = p_boutique_id and v.id = l.variante_id;
  perform private.rafraichit_prix_min(p_boutique_id, x.produit_id)
     from (select distinct v.produit_id from public.soldes_lignes l
             join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
            where l.boutique_id = p_boutique_id and l.solde_id = v_solde.id) x;

  perform private.console_trace(auth.uid(), p_boutique_id, 'soldes.lancer', v_solde.id::text, null,
    jsonb_build_object('nom', v_nom, 'pourcentage', p_pourcentage, 'rayon', p_categorie_id, 'declinaisons', v_n, 'laissees', v_deja, 'dernier_jour', p_dernier_jour));
  return jsonb_build_object('id', v_solde.id, 'nom', v_nom, 'declinaisons', v_n, 'laissees', v_deja, 'dernier_jour', p_dernier_jour);
end;
$function$;

-- L'écran et la fiche : le dernier jour, et si l'opération s'est terminée seule.
CREATE OR REPLACE FUNCTION public.gestion_soldes(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'actif', private.promotions_actif(p_boutique_id),
    'prix_barres', coalesce((private.reglage(p_boutique_id, 'catalogue.afficher_prix_barres'))::boolean, false),
    'rayons', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id,
               'nom', case when par.id is null then coalesce(c.nom_fr, c.nom_ar)
                           else coalesce(par.nom_fr, par.nom_ar) || ' › ' || coalesce(c.nom_fr, c.nom_ar) end,
               'declinaisons', (select count(*) from private.variantes_du_rayon(p_boutique_id, c.id)))
             order by coalesce(par.position, c.position), coalesce(par.nom_fr, c.nom_fr), par.id nulls first, c.position, c.nom_fr)
        from public.categories c
        left join public.categories par on par.boutique_id = c.boutique_id and par.id = c.parent_id
       where c.boutique_id = p_boutique_id and c.actif), '[]'::jsonb),
    'declinaisons', (select count(*) from private.variantes_du_rayon(p_boutique_id, null)),
    'soldes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'nom', s.nom, 'pourcentage', s.pourcentage, 'statut', s.statut,
               'rayon', (select jsonb_build_object('id', c.id, 'nom', coalesce(c.nom_fr, c.nom_ar), 'slug', c.slug,
                                                   'sous_rayons', (select count(*) from public.categories e where e.boutique_id = c.boutique_id and e.parent_id = c.id))
                           from public.categories c where c.boutique_id = s.boutique_id and c.id = s.categorie_id),
               'lancees_le', s.lancees_le, 'terminees_le', s.terminees_le, 'd_office', s.d_office,
               'dernier_jour', (s.fin at time zone 'Africa/Tunis')::date - 1,
               'lancees_par', (select u.email from auth.users u where u.id = s.lancees_par),
               'terminees_par', (select u.email from auth.users u where u.id = s.terminees_par),
               'declinaisons', (select count(*) from public.soldes_lignes l where l.boutique_id = s.boutique_id and l.solde_id = s.id),
               'produits', (select count(distinct v.produit_id) from public.soldes_lignes l
                              join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
                             where l.boutique_id = s.boutique_id and l.solde_id = s.id),
               'gardees', (select count(*) from public.soldes_lignes l where l.boutique_id = s.boutique_id and l.solde_id = s.id and l.issue = 'gardee'),
               'vendues', ventes.pieces, 'ventes_millimes', ventes.montant)
             order by (s.statut = 'en_cours') desc, s.lancees_le desc)
        from public.soldes s
        cross join lateral (
          select coalesce(sum(cl.quantite), 0) as pieces, coalesce(sum(cl.total_ligne_millimes), 0) as montant
            from public.commande_lignes cl
            join public.commandes o on o.boutique_id = cl.boutique_id and o.id = cl.commande_id
           where cl.boutique_id = s.boutique_id and o.statut <> 'annulee'
             and o.created_at >= s.lancees_le and (s.terminees_le is null or o.created_at < s.terminees_le)
             and cl.variante_id in (select l.variante_id from public.soldes_lignes l where l.boutique_id = s.boutique_id and l.solde_id = s.id)
        ) ventes
       where s.boutique_id = p_boutique_id), '[]'::jsonb));
end;
$function$;
CREATE OR REPLACE FUNCTION public.gestion_soldes_du_produit(p_boutique_id uuid, p_produit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.nom, 'pourcentage', x.pourcentage, 'variantes', x.variantes,
                                        'dernier_jour', (x.fin at time zone 'Africa/Tunis')::date - 1)
                     order by x.lancees_le)
      from (select s.id, s.nom, s.pourcentage, s.lancees_le, s.fin, jsonb_agg(l.variante_id order by l.variante_id) as variantes
              from public.soldes s
              join public.soldes_lignes l on l.boutique_id = s.boutique_id and l.solde_id = s.id
              join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
             where s.boutique_id = p_boutique_id and s.statut = 'en_cours' and v.produit_id = p_produit_id
             group by s.id, s.nom, s.pourcentage, s.lancees_le, s.fin) x), '[]'::jsonb);
end;
$function$;

-- Le panier et la commande : les prix échus se rendent avant de chiffrer. (Ces fonctions, et celles des tâches et
-- d'« Aujourd'hui », servent à plusieurs chantiers : on y ajoute, sans les réécrire.)
do $do$
declare
  v_def text;
  p record;
begin
  for p in select * from (values
    ('public.commande_passage(uuid, text)', E'  delete from private.passages_commande p where',
     E'  -- Une opération de prix barrés échue rend ses prix ici, hors de la commande : son refus ne l''annule pas.\n  perform private.soldes_echues(p_boutique_id);\n', ''),
    ('public.panier_stock(uuid, jsonb, text)', E'  -- Le même chiffrage que la commande', E'  perform private.soldes_echues(p_boutique_id);\n', ''),
    ('private.taches_restants(text)', E'    when ''indexnow'' then', E'    when ''prix_barres'' then (select count(*)::int from public.soldes s where s.statut = ''en_cours'' and s.fin <= now())\n', ''),
    ('public.console_taches(uuid)', E'               when ''expirations'' then', E'               when ''prix_barres'' then (select count(*) from public.soldes s where s.statut = ''en_cours'' and s.fin <= now())\n', ''),
    ('public.console_taches(uuid)', E', ''expirations'', ''indexnow''', '', E', ''expirations'', ''prix_barres'', ''indexnow'''),
    ('public.gestion_aujourdhui(uuid)', E'      ''comptes_pro'', case when v_base',
     E'      -- Des prix barrés sans dernier jour, dans une formule qui n''ouvre plus les promotions : personne ne les rendra.\n      ''prix_barres'', case when v_base and not private.promotions_actif(p_boutique_id) then\n                       nullif((select count(*) from public.soldes s where s.boutique_id = p_boutique_id and s.statut = ''en_cours'' and s.fin is null), 0) end,\n', '')
    ) as x(fonction, repere, avant, remplace)
  loop
    v_def := pg_catalog.pg_get_functiondef(p.fonction::regprocedure);
    if (length(v_def) - length(replace(v_def, p.repere, ''))) / length(p.repere) <> 1 then
      raise exception '% : le repère « % » est introuvable, ou en double', p.fonction, p.repere;
    end if;
    execute replace(v_def, p.repere, case when p.remplace = '' then p.avant || p.repere else p.remplace end);
  end loop;
end;
$do$;

revoke execute on function private.solde_fin(date), private.solde_terminer(uuid, uuid, uuid, boolean), private.soldes_echues(uuid) from public, anon, authenticated;
revoke execute on function public.soldes_terminer_dues(integer) from public, anon, authenticated;
grant execute on function public.soldes_terminer_dues(integer) to service_role;
revoke execute on function public.gestion_lancer_soldes(uuid, text, uuid, integer, date), public.gestion_dater_soldes(uuid, uuid, date) from public, anon;
grant execute on function public.gestion_lancer_soldes(uuid, text, uuid, integer, date), public.gestion_dater_soldes(uuid, uuid, date) to authenticated;
