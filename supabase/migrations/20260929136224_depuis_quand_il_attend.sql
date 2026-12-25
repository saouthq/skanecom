-- =====================================================================
-- Depuis quand le client attend (alpha, Mourad N101). Leïla attendait depuis
-- 21 jours une réponse du SAV : « 1 Demandes de SAV », en huitième ligne
-- d'Aujourd'hui, sans date, au même rang que tout le reste. Seules les
-- commandes à confirmer disaient depuis quand.
--
-- Aujourd'hui sait maintenant la date de la plus ancienne demande de SAV
-- sans réponse, du plus ancien devis à chiffrer, avis à relire et compte
-- pro à valider ; et de la plus ancienne suite de commande. L'écran le dit,
-- et remonte ceux qui attendent depuis trop longtemps.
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

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$    'joignable', coalesce(private.joignable(p_boutique_id), false),
    'modules', jsonb_build_object($a$, $b$    'joignable', coalesce(private.joignable(p_boutique_id), false),
    -- Depuis quand la plus ancienne attend (mêmes conditions que les comptes de « modules »).
    'attentes', jsonb_build_object(
      'sav',         case when private.est_membre(p_boutique_id, private.roles_du_volet('atelier')) and private.sav_actif(p_boutique_id) then
                       (select min(s.created_at) from public.sav_demandes s where s.boutique_id = p_boutique_id and s.statut = 'nouvelle' and (v_mien is null or exists (select 1 from public.commandes k where k.boutique_id = s.boutique_id and k.id = s.commande_id and k.lieu_id = v_mien))) end,
      'devis',       case when v_base and private.devis_actif(p_boutique_id) then
                       (select min(d.created_at) from public.devis d where d.boutique_id = p_boutique_id and d.statut = 'demande') end,
      'avis',        case when v_base and private.avis_actif(p_boutique_id) then
                       (select min(a.created_at) from public.avis a where a.boutique_id = p_boutique_id and a.statut = 'en_attente') end,
      'comptes_pro', case when v_base and private.comptes_pro_actif(p_boutique_id) then
                       (select min(cp.demande_le) from public.comptes_pro cp where cp.boutique_id = p_boutique_id and cp.statut = 'demande') end),
    'modules', jsonb_build_object($b$);

select pg_temp.retouche('public.gestion_suites(uuid)',
  $a$'numero', (array_agg(numero order by le, numero))[1])$a$, $b$'numero', (array_agg(numero order by le, numero))[1], 'depuis', min(le))$b$);
