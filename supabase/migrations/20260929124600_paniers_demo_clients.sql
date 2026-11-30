-- =====================================================================
-- LES PANIERS DE DÉMONSTRATION ONT UN CLIENT (30/11)
-- =====================================================================
-- Joué à l'écran : « Paniers abandonnés » de la démo ne montrait que des
-- numéros, jamais un nom — la simulation inventait des numéros qu'aucun
-- client ne porte. Or un panier suivi est celui d'un acheteur connecté :
-- un client connu. private.nommer_paniers_demo rattache chaque panier
-- d'une boutique de DÉMONSTRATION à un vrai client de la boutique (son
-- numéro, donc son nom), un client différent par panier. Les boutiques
-- réelles ne sont jamais touchées.
-- =====================================================================

create function private.nommer_paniers_demo(p_boutique_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.demonstration) then
    return 0;
  end if;
  with orphelins as (
    select p.id, row_number() over (order by p.created_at) as rang
      from public.paniers_suivis p
     where p.boutique_id = p_boutique_id
       and not exists (select 1 from public.clients c where c.boutique_id = p.boutique_id and c.telephone = p.telephone)
  ),
  candidats as (
    select c.telephone, row_number() over (order by c.created_at desc, c.id) as rang
      from public.clients c
     where c.boutique_id = p_boutique_id and c.telephone is not null
       and not exists (select 1 from public.paniers_suivis p where p.boutique_id = c.boutique_id and p.telephone = c.telephone)
  )
  update public.paniers_suivis p
     set telephone = k.telephone
    from orphelins o join candidats k on k.rang = o.rang
   where p.id = o.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function private.nommer_paniers_demo(uuid) from public, anon, authenticated;

-- Le geste de la console (simuler l'activité) le fait aussi.
create or replace function public.console_simuler_activite(p_acteur uuid, p_boutique_id uuid, p_jours integer default 75)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  perform private.console_exige_admin(p_acteur);
  v_resultat := private.simuler_activite(p_boutique_id, p_jours);
  v_resultat := v_resultat || private.simuler_suites(p_boutique_id);
  perform private.nommer_paniers_demo(p_boutique_id);
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.activite_simulee',
    (v_resultat ->> 'commandes') || ' commandes', null, v_resultat);
  return v_resultat;
end;
$$;

-- Les démonstrations déjà posées.
select private.nommer_paniers_demo(b.id) from plateforme.boutiques b where b.demonstration;
