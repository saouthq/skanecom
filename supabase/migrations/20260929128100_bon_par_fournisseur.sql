-- =====================================================================
-- SkanEcom — LE BON DE COMMANDE, FOURNISSEUR PAR FOURNISSEUR
-- =====================================================================
--
-- « À commander » listait toutes les pièces d'un bloc ; or on n'écrit pas un
-- seul bon : on en envoie un à chaque fournisseur. public.gestion_origine_variantes
-- dit, pour chaque déclinaison en vente, d'où elle vient d'ordinaire :
--   · son fournisseur — celui de son dernier arrivage (annoncé ou reçu), si la
--     boutique suit ses achats (réglage achats.suivi) ;
--   · sa marque, sinon (une boutique multi-marques commande marque par marque).
-- L'écran Stock s'en sert pour proposer un bon par fournisseur ou par marque.

create function public.gestion_origine_variantes(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_achats boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  v_achats := private.achats_actif(p_boutique_id);
  return coalesce((
    select jsonb_object_agg(v.id, jsonb_strip_nulls(jsonb_build_object(
             'marque', nullif(btrim(p.marque), ''),
             'fournisseur', case when v_achats then (
                 select f.nom
                   from public.arrivage_lignes l
                   join public.arrivages a on a.boutique_id = l.boutique_id and a.id = l.arrivage_id
                   join public.fournisseurs f on f.boutique_id = a.boutique_id and f.id = a.fournisseur_id
                  where l.boutique_id = v.boutique_id and l.variante_id = v.id and a.statut <> 'annule'
                  order by a.created_at desc limit 1) end)))
      from public.variantes v
      join public.produits p on p.boutique_id = v.boutique_id and p.id = v.produit_id
     where v.boutique_id = p_boutique_id and v.actif), '{}'::jsonb);
end;
$$;
comment on function public.gestion_origine_variantes(uuid) is
  'Pour chaque déclinaison en vente : sa marque, et le fournisseur de son dernier arrivage (si le suivi des achats est allumé). Sert à faire un bon de commande par fournisseur ou par marque.';

revoke execute on function public.gestion_origine_variantes(uuid) from public, anon;
grant  execute on function public.gestion_origine_variantes(uuid) to authenticated;
