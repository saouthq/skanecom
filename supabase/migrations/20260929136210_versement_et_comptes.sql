-- =====================================================================
-- Le versement et les comptes qui se répondent (alpha, Nadia N115).
--
-- 1. Les frais proposés. Le livreur prend 5 dinars par colis. Le 8 février
--    il en avait porté 11 et gardé 55 ; le onzième, un remplacement sans
--    rien à encaisser, ne se cochait pas encore. Nadia avait donc écrit
--    5,500 pour 10, et l'écran le lui reproposait : 6,500 d'écart sur les
--    13 colis suivants. Les frais par colis se comptent sur TOUS les colis
--    qu'il a portés : quand ceux d'un versement tombent juste une fois les
--    oubliés comptés, c'est ce prix-là qu'on propose, et on dit d'où il
--    vient. Ce qui a été écrit reste à portée.
--    On ne le recalcule que si le prix écrit n'est pas rond : 5,000 pour
--    dix colis, et un onzième dont le livreur n'a rien compté, reste 5,000.
--
-- 2. « 17 commandes livrées » au tableau de bord et au mois en argent,
--    « 19 ventes » à la TVA : les deux de plus sont des échanges (leur
--    écart de prix porte de la TVA, mais ce ne sont pas des ventes). Chaque
--    écran rend maintenant les deux nombres, pour les dire de la même façon.
--
-- Des clés en plus, aucune en moins : l'application d'avant les ignore.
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

-- Ce qu'il garde par colis, d'après son dernier versement où c'est dit : {par_colis, dit, le, nombre, oublies, total}.
create function private.frais_proposes(p_boutique_id uuid, p_cle text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v         public.versements;
  v_nombre  integer;
  v_oublies integer;
  v_total   bigint;
  v_prix    bigint;
begin
  select * into v from public.versements x
   where x.boutique_id = p_boutique_id and x.annule_le is null and x.frais_colis_millimes is not null
     and private.cle_transporteur(x.transporteur) = p_cle
   order by x.created_at desc limit 1;
  if not found then return null; end if;
  v_nombre := cardinality(v.numeros);
  v_total := v.frais_colis_millimes * v_nombre;
  v_prix := v.frais_colis_millimes;
  if v_prix % 1000 <> 0 then
    -- Livrés pendant ce versement-là sans rien à encaisser, et dans aucun versement.
    select count(*)::integer into v_oublies
      from public.commandes c
     where c.boutique_id = p_boutique_id and c.statut = 'livree' and private.porte_par_livreur(c) and private.cle_transporteur(c.transporteur) = p_cle
       and (not private.par_livreur(c) or (c.echange_de is not null and c.total_millimes = 0 and private.a_remettre(c) = 0))
       and private.jour_tunis(c.livree_at) between (select min(private.jour_tunis(d.livree_at)) from public.commandes d where d.boutique_id = p_boutique_id and d.numero = any (v.numeros)) and v.recu_le
       and not exists (select 1 from public.versement_commandes vc where vc.boutique_id = c.boutique_id and vc.commande_id = c.id);
    if v_oublies > 0 and v_total % (v_nombre + v_oublies) = 0 and (v_total / (v_nombre + v_oublies)) % 500 = 0 then
      v_prix := v_total / (v_nombre + v_oublies);
    end if;
  end if;
  return jsonb_build_object('par_colis', v_prix, 'dit', v.frais_colis_millimes, 'le', v.recu_le, 'nombre', v_nombre,
                            'oublies', case when v_prix <> v.frais_colis_millimes then v_oublies else 0 end, 'total', v_total);
end;
$$;
revoke execute on function private.frais_proposes(uuid, text) from public, anon, authenticated, service_role;

-- La même valeur partout : le formulaire, « après ses frais », et ce que coûteront les colis pas encore reversés.
create or replace function private.frais_du_livreur(p_boutique_id uuid, p_cle text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select (private.frais_proposes(p_boutique_id, p_cle) ->> 'par_colis')::bigint;
$$;

select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$jsonb_build_object('frais_colis_millimes', private.frais_du_livreur(p_boutique_id, g.cle),$a$,
  $b$jsonb_build_object('frais_colis_millimes', private.frais_du_livreur(p_boutique_id, g.cle), 'frais_proposes', private.frais_proposes(p_boutique_id, g.cle),$b$);

select pg_temp.retouche('private.remis_entre(uuid, timestamptz, timestamptz, uuid)',
  $a$           'nombre', count(*) filter (where c.echange_de is null),$a$,
  $b$           'nombre', count(*) filter (where c.echange_de is null),
           -- Une pièce contre une autre : pas une vente de plus. Son écart de prix, lui, est dans le montant.
           'echanges', count(*) filter (where c.echange_de is not null),$b$);
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$    'commandes', v_marge.commandes,$a$,
  $b$    'commandes', v_marge.commandes,
    'echanges', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'livree' and c.echange_de is not null
                   and c.livree_at >= v_debut and c.livree_at < v_fin),$b$);
select pg_temp.retouche('public.gestion_tva_periode(uuid, date, date, uuid)',
  $a$      'ventes', (select count(distinct j.commande_id) from j where not j.retour),$a$,
  $b$      'ventes', (select count(distinct j.commande_id) from j where not j.retour),
      -- Parmi elles : une pièce contre une autre. Le tableau de bord et le mois en argent ne les comptent pas en commandes.
      'echanges', (select count(distinct j.commande_id) from j join public.commandes c on c.boutique_id = p_boutique_id and c.id = j.commande_id where not j.retour and c.echange_de is not null),$b$);
