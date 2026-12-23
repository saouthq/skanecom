-- =====================================================================
-- DES SOLDES AU POURCENTAGE ANNONCÉ, ET VUS EN ENTIER (bêta, Slim S032, S034)
-- =====================================================================
-- 1. « −15 % » sur un article à 14 dinars le vendait 11 : −21 %. L'arrondi
--    au dinar en dessous est joli sur 189 dinars, cher sur 14. Le prix
--    s'arrondit toujours en dessous (jamais moins que la remise promise),
--    au dinar, sinon au demi-dinar, sinon à 100 millimes : le premier dont
--    le pourcentage affiché reste celui de l'opération.
-- 2. L'aperçu montrait trois prix, les plus chers. Il les rend tous, avec
--    la marge qui reste quand la boutique suit ses achats (direction
--    seulement), et les codes promo en cours, qui s'ajoutent à ces prix :
--    −30 % et −10 %, c'est −37 %.
create or replace function private.prix_solde(p_prix bigint, p_pourcentage integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  -- Le même calcul que la vitrine (« −30 % ») : 100 × (1 − soldé / avant), arrondi.
  select greatest(100, coalesce(
    (select x.prix from (select pas, p_prix * (100 - p_pourcentage) / 100 / pas * pas as prix from unnest('{1000,500}'::bigint[]) pas) x
      where p_prix > 0 and round((p_prix - x.prix) * 100.0 / p_prix) <= p_pourcentage
      order by x.pas desc limit 1),
    p_prix * (100 - p_pourcentage) / 100 / 100 * 100))::bigint;
$$;

create or replace function public.gestion_apercu_soldes(p_boutique_id uuid, p_categorie_id uuid, p_pourcentage integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Le prix d'achat ne se lit que par la direction, et seulement si la boutique le suit.
  v_achats boolean := private.achats_actif(p_boutique_id) and private.est_membre(p_boutique_id, '{proprietaire,admin}');
  v_defaut smallint := private.tva_defaut(p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id);
  if p_pourcentage is null or p_pourcentage not between 5 and 90 then
    raise exception 'Une remise de 5 à 90 %%' using errcode = 'check_violation', hint = 'pourcentage';
  end if;
  if p_categorie_id is not null and not exists (select 1 from public.categories c where c.boutique_id = p_boutique_id and c.id = p_categorie_id) then
    raise exception 'Ce rayon n''existe pas dans cette boutique' using errcode = 'check_violation', hint = 'rayon';
  end if;
  return (
    with touchees as (
      select r.variante_id, r.produit_id, v.prix_millimes as avant, private.prix_solde(v.prix_millimes, p_pourcentage) as apres,
             private.variante_en_soldes(p_boutique_id, r.variante_id) as deja
        from private.variantes_du_rayon(p_boutique_id, p_categorie_id) r
        join public.variantes v on v.boutique_id = p_boutique_id and v.id = r.variante_id
    ),
    -- Un article à un prix : une ligne, quel que soit le nombre de ses versions.
    lignes as (
      select t.produit_id, coalesce(p.nom_fr, p.nom_ar) as nom, t.avant, t.apres, count(*) as versions,
             case when v_achats then max(c.prix_achat_millimes) end as achat,
             case when v_achats then coalesce(p.tva, v_defaut) end as tva
        from touchees t
        join public.produits p on p.boutique_id = p_boutique_id and p.id = t.produit_id
        left join public.couts_variantes c on v_achats and c.boutique_id = p_boutique_id and c.variante_id = t.variante_id
       where not t.deja and t.apres < t.avant
       group by t.produit_id, p.nom_fr, p.nom_ar, p.tva, t.avant, t.apres
    )
    select jsonb_build_object(
      'declinaisons', count(*) filter (where not t.deja and t.apres < t.avant),
      'deja_soldees', count(*) filter (where t.deja),
      'produits', count(distinct t.produit_id) filter (where not t.deja and t.apres < t.avant),
      'achats', v_achats,
      'lignes', coalesce((
        select jsonb_agg(jsonb_build_object('produit_id', x.produit_id, 'nom', x.nom, 'avant', x.avant, 'apres', x.apres, 'versions', x.versions, 'achat', x.achat, 'tva', x.tva)
                         order by x.avant desc, x.nom, x.produit_id)
          from (select * from lignes l order by l.avant desc, l.nom, l.produit_id limit 500) x), '[]'::jsonb),
      -- Les codes qu'un client peut taper par-dessus (pas un avoir : c'est son argent).
      'codes', coalesce((
        select jsonb_agg(jsonb_build_object('code', c.code, 'type', c.type, 'valeur', c.valeur) order by c.code)
          from public.codes_promo c
         where c.boutique_id = p_boutique_id and not c.avoir and c.type <> 'livraison'
           and private.etat_code(c, private.utilisations_code(c.boutique_id, c.id)) = 'actif'), '[]'::jsonb))
    from touchees t
  );
end;
$$;
