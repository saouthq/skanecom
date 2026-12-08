-- =====================================================================
-- SkanEcom · deux tâches de fond pour le référencement (08/12)
-- =====================================================================
-- L'ossature commune, posée avant leurs lots :
--   · « indexnow » : chaque heure, prévenir Bing (et par lui ChatGPT,
--     Copilot) des pages des boutiques qui ont changé (…_indexnow) ;
--   · « search_console » : chaque jour, relever dans Google Search Console
--     ce que Google voit de chaque boutique (…_search_console).
-- Ce que chacune a en file et ce qui est dû se lit par deux fonctions que
-- son lot remplace (private.<tâche>_restants, private.<tâche>_dus) ; ici,
-- elles rendent 0.
-- =====================================================================

alter table plateforme.taches_tours drop constraint taches_tours_tache_check;
alter table plateforme.taches_tours add constraint taches_tours_tache_check
  check (tache in ('courriels', 'skanfact', 'lettres', 'expirations', 'indexnow', 'search_console'));

create function private.indexnow_restants() returns integer language sql stable security definer set search_path = '' as $$ select 0 $$;
create function private.indexnow_dus() returns integer language sql stable security definer set search_path = '' as $$ select 0 $$;
create function private.search_console_restants() returns integer language sql stable security definer set search_path = '' as $$ select 0 $$;
create function private.search_console_dus() returns integer language sql stable security definer set search_path = '' as $$ select 0 $$;
revoke execute on function private.indexnow_restants(), private.indexnow_dus(),
  private.search_console_restants(), private.search_console_dus() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.taches_restants(p_tache text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_tache
    when 'courriels' then (select count(*)::int from public.courriels_commandes c where c.etat = 'a_envoyer')
    when 'skanfact' then (select count(*)::int from public.skanfact_envois e where e.etat = 'a_envoyer')
                       + (select count(*)::int from plateforme.skanfact_coupures k)
    when 'lettres' then (select count(*)::int from public.lettre_envois e
                           join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                          where e.statut = 'a_envoyer')
    when 'expirations' then (select count(*)::int from private.commandes_a_expirer())
    when 'indexnow' then private.indexnow_restants()
    when 'search_console' then private.search_console_restants()
    else 0 end
$function$;

-- console_taches (reprise de …_expiration_commandes) : les deux tâches en plus.
CREATE OR REPLACE FUNCTION public.console_taches(p_acteur uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out jsonb := '[]'::jsonb;
  v_tache text;
begin
  perform private.console_exige_admin(p_acteur);
  foreach v_tache in array array['courriels', 'skanfact', 'lettres', 'expirations', 'indexnow', 'search_console'] loop
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'tache', v_tache,
      'dernier', (select jsonb_build_object('debut', t.debut, 'fin', t.fin, 'ok', t.ok, 'faits', t.faits, 'echecs', t.echecs,
                                            'restants', t.restants, 'detail', t.detail, 'declencheur', t.declencheur)
                    from plateforme.taches_tours t where t.tache = v_tache order by t.debut desc limit 1),
      'derniere_heure', (select max(t.debut) from plateforme.taches_tours t where t.tache = v_tache and t.declencheur = 'heure'),
      'tours_24h', (select count(*) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'faits_24h', (select coalesce(sum(t.faits), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'echecs_24h', (select coalesce(sum(t.echecs), 0) from plateforme.taches_tours t where t.tache = v_tache and t.debut >= now() - interval '24 hours'),
      'en_file', private.taches_restants(v_tache),
      'dus', case v_tache
               when 'courriels' then (select count(*) from public.courriels_commandes c where c.etat = 'a_envoyer' and c.prochain_essai <= now())
               when 'lettres' then (select count(*) from public.lettre_envois e
                                      join public.lettre_campagnes c on c.id = e.campagne_id and c.statut = 'en_cours'
                                     where e.statut = 'a_envoyer' and (e.pris_le is null or e.pris_le < now() - interval '10 minutes'))
               when 'expirations' then (select count(*) from private.commandes_a_expirer())
               when 'indexnow' then private.indexnow_dus()
               when 'search_console' then private.search_console_dus()
               else (select count(*) from public.skanfact_envois e where e.etat = 'a_envoyer' and e.prochain_essai <= now()) end
    ));
  end loop;
  return jsonb_build_object('taches', v_out, 'surveillance', (
    select jsonb_build_object('debut', p.debut, 'fin', p.fin, 'declencheur', p.declencheur, 'verifies', p.verifies, 'defauts', p.defauts)
      from plateforme.surveillance_passages p order by p.debut desc limit 1));
end;
$function$;
