-- =====================================================================
-- DES COMMANDES PASSÉES À UN PRIX CASSÉ (alpha, console N110 et N111)
--
-- Un import de prix dix fois trop bas : une cliente achète une lampe à 9,600
-- au lieu de 120,000. L'import s'annule, les prix reviennent, et rien ne dit
-- que cette commande est passée entre-temps : la commerçante la confirme, et
-- perd 110,400. Pendant ce temps, le Diagnostic de la console disait « Tout va
-- bien » alors que onze prix venaient de perdre 92 %.
--
-- La base sait tout cela : ce que l'import a changé (ses traces), chaque prix
-- et son heure (prix_historique), le prix payé (commande_lignes). Elle le dit
-- maintenant : à l'annulation, sur la commande, à la console, au Diagnostic.
--
-- Une vraie promotion n'est pas une erreur : un prix qui baisse AVEC son prix
-- barré (les soldes) ne se signale pas, jusqu'à −80 %. Au-delà, si : un article
-- déjà soldé dont le prix tombe à 15,900 garde son ancien prix barré, et ce
-- n'est pas une affaire, c'est un zéro oublié.
-- =====================================================================

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'retouche de % : « % » trouvé % fois', p_fonction, left(v_avant, 80), v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Un import : combien de prix, et les commandes passées à ces prix
-- ---------------------------------------------------------------------
create or replace function private.import_prix(p_import_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select jsonb_build_object('changes', count(*), 'moitie', count(*) filter (where (t.avant ->> 'prix')::bigint > 0 and (t.apres ->> 'prix')::bigint * 2 <= (t.avant ->> 'prix')::bigint))
            from plateforme.import_traces t
           where t.import_id = p_import_id and t.genre = 'variante' and not t.cree and t.avant ? 'prix' and t.apres ? 'prix' and t.avant ->> 'prix' is distinct from t.apres ->> 'prix');
end;
$$;
revoke execute on function private.import_prix(uuid) from public, anon, authenticated, service_role;

-- Entre son application et son annulation (ou maintenant) : les commandes encore debout dont une ligne est au prix de
-- l'import. Un code promo a pu baisser ce prix encore : « à ce prix, ou moins ». Une ligne corrigée depuis n'y est plus.
create or replace function private.import_commandes(p_import_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.le)
      from (select c.id, c.numero, c.statut, c.created_at as le, sum((p.avant - l.prix_unitaire_millimes) * l.quantite)::bigint as manque
              from plateforme.imports i
              join plateforme.import_traces t on t.import_id = i.id and t.genre = 'variante' and not t.cree and t.avant ? 'prix' and t.apres ? 'prix'
             cross join lateral (select (t.avant ->> 'prix')::bigint as avant, (t.apres ->> 'prix')::bigint as apres) p
              join public.commande_lignes l on l.boutique_id = i.boutique_id and l.variante_id = t.objet_id and l.lot_id is null
              join public.commandes c on c.boutique_id = i.boutique_id and c.id = l.commande_id
             where i.id = p_import_id and i.applique_le is not null and p.avant <> p.apres
               and c.created_at >= i.applique_le and c.created_at <= coalesce(i.annule_le, now()) and c.statut not in ('annulee', 'refusee')
               and (l.prix_unitaire_millimes = p.apres or (p.apres < p.avant and l.prix_unitaire_millimes < p.apres))
             group by c.id) x), '[]'::jsonb);
end;
$$;
revoke execute on function private.import_commandes(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.import_appliquer(uuid,uuid,jsonb)',
  $a$    'rayons_crees', to_jsonb(v_rayons), 'etat', coalesce(v_opt ->> 'etat', 'brouillon'),$a$,
  $b$    'rayons_crees', to_jsonb(v_rayons), 'etat', coalesce(v_opt ->> 'etat', 'brouillon'), 'prix', private.import_prix(p_import_id),$b$);

select pg_temp.retouche('private.import_defaire(uuid,uuid)',
  $a$    'remis_lignes', v_lignes, 'gardes_total',$a$,
  $b$    'commandes', private.import_commandes(p_import_id), 'remis_lignes', v_lignes, 'gardes_total',$b$,
  $a$v_etat - 'gardes' - 'remis_lignes' || jsonb_build_object('import', p_import_id)$a$,
  $b$v_etat - 'gardes' - 'remis_lignes' - 'commandes' || jsonb_build_object('import', p_import_id, 'commandes', jsonb_array_length(v_etat -> 'commandes'))$b$);

select pg_temp.retouche('private.import_lire(uuid)',
  $a$    'applique_le', i.applique_le, 'annule_le', i.annule_le,
$a$, $b$    'applique_le', i.applique_le, 'annule_le', i.annule_le,
    'commandes', case when i.statut in ('applique', 'annule') then private.import_commandes(i.id) end,
$b$);

-- ---------------------------------------------------------------------
-- 2. Les derniers imports d'une boutique, chez elle et à la console
-- ---------------------------------------------------------------------
create or replace function private.imports_de(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(x.i order by x.created_at desc) from (
      select i.created_at, jsonb_build_object('id', i.id, 'fichier', i.fichier, 'statut', i.statut, 'origine', i.origine, 'created_at', i.created_at,
               'applique_le', i.applique_le, 'annule_le', i.annule_le, 'acteur', private.nom_affiche(coalesce(i.applique_par, i.acteur)),
               'bonnes', coalesce(i.bilan, i.rapport) -> 'bonnes', 'refusees', coalesce(i.bilan, i.rapport) -> 'refusees',
               'prix', case when i.statut in ('applique', 'annule') then private.import_prix(i.id) end,
               'commandes', case when i.statut in ('applique', 'annule') then jsonb_array_length(private.import_commandes(i.id)) end,
               'annulable', i.statut = 'applique' and i.applique_le > now() - interval '30 days'
                            and exists (select 1 from plateforme.import_traces t where t.import_id = i.id)) as i
        from plateforme.imports i where i.boutique_id = p_boutique_id order by i.created_at desc limit 12) x), '[]'::jsonb);
end;
$$;
revoke execute on function private.imports_de(uuid) from public, anon, authenticated, service_role;

create or replace function public.gestion_imports(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return private.imports_de(p_boutique_id);
end;
$$;

create or replace function public.console_imports(p_acteur uuid, p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.console_exige_admin(p_acteur);
  return private.imports_de(p_boutique_id);
end;
$$;
revoke execute on function public.console_imports(uuid, uuid) from public, anon, authenticated;
grant execute on function public.console_imports(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 3. Une commande à un prix corrigé depuis, quel que soit le chemin
-- ---------------------------------------------------------------------
-- Le prix en cours quand elle est passée, puis le premier changement d'après. C'était une erreur si un import a été
-- annulé, ou si un prix tombé de moitié (sans prix barré) a repris au moins le double dans la semaine.
create or replace function private.lignes_prix_casse(p_boutique_id uuid, p_commande_id uuid default null)
returns table (commande_id uuid, numero text, statut public.statut_commande, article text, quantite integer, paye bigint, normal bigint, corrige_le timestamptz, fichier text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select c.id, c.numero, c.statut, l.produit_nom || coalesce(' · ' || nullif(l.variante_libelle, ''), ''), l.quantite, l.prix_unitaire_millimes, s.prix_apres, s.created_at,
         case when s.motif like 'Import annulé : %' then substr(s.motif, 17) end
    from public.commandes c
    join public.commande_lignes l on l.boutique_id = c.boutique_id and l.commande_id = c.id and l.lot_id is null and l.variante_id is not null
   cross join lateral (select h.prix_avant, h.prix_apres, h.barre_apres, h.created_at from public.prix_historique h
                        where h.boutique_id = c.boutique_id and h.variante_id = l.variante_id and h.created_at <= c.created_at
                        order by h.created_at desc limit 1) t
   cross join lateral (select h.prix_apres, h.motif, h.created_at from public.prix_historique h
                        where h.boutique_id = c.boutique_id and h.variante_id = l.variante_id and h.created_at > c.created_at and h.prix_apres <> t.prix_apres
                        order by h.created_at limit 1) s
   where c.boutique_id = p_boutique_id and (p_commande_id is null or c.id = p_commande_id)
     and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and c.created_at > now() - interval '60 days'
     and (l.prix_unitaire_millimes = t.prix_apres or (t.prix_apres < s.prix_apres and l.prix_unitaire_millimes < t.prix_apres))
     and (s.motif like 'Import annulé : %'
          or (t.prix_avant >= 2 * t.prix_apres and s.prix_apres >= 2 * t.prix_apres and (t.barre_apres is null or t.barre_apres < t.prix_avant or t.prix_apres * 5 < t.barre_apres)
              and s.created_at < t.created_at + interval '7 days'));
end;
$$;
revoke execute on function private.lignes_prix_casse(uuid, uuid) from public, anon, authenticated, service_role;

-- À la console : les commandes encore à préparer, et ce qu'elles perdraient. null : aucune.
create or replace function private.prix_casses(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select jsonb_build_object('n', count(distinct x.commande_id), 'manque', coalesce(sum((x.normal - x.paye) * x.quantite), 0)::bigint, 'numeros', to_jsonb((array_agg(distinct x.numero))[1:5]))
            from private.lignes_prix_casse(p_boutique_id) x where x.statut <> 'expediee' having count(*) > 0);
end;
$$;
revoke execute on function private.prix_casses(uuid) from public, anon, authenticated, service_role;

-- Sur la commande, pour qui la traite. Une fonction à part : la fiche de commande est déjà longue, et ceci est rare.
create or replace function public.gestion_commande_prix(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if auth.uid() is null or not private.est_membre(p_boutique_id, private.roles_du_volet('commandes')) then
    raise exception 'Réservé à l''équipe de la boutique' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if v_c.id is null then
    return null;
  end if;
  return (select jsonb_agg(jsonb_build_object('article', x.article, 'quantite', x.quantite, 'paye', x.paye, 'normal', x.normal, 'corrige_le', x.corrige_le, 'fichier', x.fichier) order by x.article)
            from private.lignes_prix_casse(p_boutique_id, v_c.id) x);
end;
$$;
revoke execute on function public.gestion_commande_prix(uuid, text) from public, anon;
grant execute on function public.gestion_commande_prix(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Une chute de prix encore en place, au Diagnostic
-- ---------------------------------------------------------------------
-- Ces sept derniers jours, les versions en vente qui ont perdu la moitié ou plus et n'ont pas remonté, sans prix barré
-- pour le dire ; d'où cela vient ; et combien de commandes sont déjà passées à ces prix.
create or replace function private.chute_de_prix(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_r jsonb;
begin
  with tombes as (
    select distinct on (v.id) v.id, v.prix_millimes, h.prix_avant, h.created_at, h.motif
      from public.prix_historique h join public.variantes v on v.boutique_id = h.boutique_id and v.id = h.variante_id
     where h.boutique_id = p_boutique_id and h.created_at > now() - interval '7 days' and v.actif
       and h.prix_avant > 0 and h.prix_apres * 2 <= h.prix_avant and v.prix_millimes * 2 <= h.prix_avant
       and (v.prix_barre_millimes is null or v.prix_barre_millimes < h.prix_avant or v.prix_millimes * 5 < v.prix_barre_millimes)
     order by v.id, h.created_at desc
  ), d as (select (array_agg(t.motif order by t.created_at desc))[1] as motif, count(*) as n, min(t.created_at) as le from tombes t)
  select jsonb_build_object('n', d.n, 'total', (select count(*) from public.variantes v where v.boutique_id = p_boutique_id and v.actif), 'le', d.le,
           'import', (select jsonb_build_object('id', i.id, 'fichier', i.fichier) from plateforme.imports i
                       where i.boutique_id = p_boutique_id and i.statut = 'applique' and d.motif = left('Import ' || i.fichier, 200) order by i.applique_le desc limit 1),
           'commandes', (select count(distinct c.id) from tombes t
                           join public.commande_lignes l on l.boutique_id = p_boutique_id and l.variante_id = t.id and l.lot_id is null and l.prix_unitaire_millimes <= t.prix_millimes
                           join public.commandes c on c.boutique_id = p_boutique_id and c.id = l.commande_id and c.created_at >= t.created_at and c.statut not in ('annulee', 'refusee')))
    into v_r from d where d.n > 0;
  return v_r;
end;
$$;
revoke execute on function private.chute_de_prix(uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.console_diagnostic(uuid,uuid)',
  $a$    'livraison', jsonb_build_object(
      'zones',$a$,
  $b$    'prix', jsonb_build_object('chute', private.chute_de_prix(b.id), 'casses', private.prix_casses(b.id)),
    'livraison', jsonb_build_object(
      'zones',$b$);

select pg_temp.retouche('public.console_pilotage()',
  $a$        'premiere_passee', private.premiere_facture_passee(b.id),
$a$, $b$        'premiere_passee', private.premiere_facture_passee(b.id),
        'prix_casses', case when not b.demonstration then private.prix_casses(b.id) end,
$b$);

-- ---------------------------------------------------------------------
-- 5. Une facture à ne pas payer ne s'annonce pas (suite de …135875)
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.factures_a_annoncer(uuid,integer)',
  $a$       and not exists (select 1 from plateforme.factures_annoncees a where a.boutique_id = s.boutique_id and a.piece = x.f ->> 'id')$a$,
  $b$       and not exists (select 1 from plateforme.factures_annoncees a where a.boutique_id = s.boutique_id and a.piece = x.f ->> 'id')
       and not exists (select 1 from plateforme.factures_consignes k where k.boutique_id = s.boutique_id and k.numero = x.f ->> 'numero' and k.genre = 'ne_pas_payer')$b$);
