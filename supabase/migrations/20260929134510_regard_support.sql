-- =====================================================================
-- « REGARDER SEULEMENT » MONTRE LA VITRINE EN PRÉPARATION (alpha, console
-- N034) — vérifier une boutique avant son ouverture est un travail de
-- regard : l'accès support en lecture recevait pourtant la page d'attente
-- dans l'aperçu, et il fallait rouvrir un accès « Agir comme
-- administrateur » pour voir les pages.
--
-- Le jeton de regard reste refusé aux membres en lecture d'une boutique
-- (audit du 07/12) : seul un accès support ouvert, le sien, le donne aussi.
-- =====================================================================
create or replace function public.gestion_jeton_regard(p_boutique_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jeton uuid;
begin
  -- Audit du 07/12 : le propriétaire et l'administrateur seulement (ceux qui ouvrent l'Apparence) ;
  -- et, en plus, l'équipe SkanEcom le temps de son accès support, même « Regarder seulement ».
  if not exists (select 1 from private.supports_ouverts() s where s.boutique_id = p_boutique_id) then
    perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  end if;
  insert into private.jetons_regard as r (boutique_id) values (p_boutique_id)
    on conflict (boutique_id) do update set jeton = gen_random_uuid(), cree_le = now()
      where r.cree_le < now() - interval '30 days'
  returning r.jeton into v_jeton;
  if v_jeton is null then
    select r.jeton into v_jeton from private.jetons_regard r where r.boutique_id = p_boutique_id;
  end if;
  return v_jeton;
end;
$$;
