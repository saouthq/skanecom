-- =====================================================================
-- UNE ÉCHÉANCE QUI TOMBE UN JOUR SANS LIVRAISON LE DIT
--
-- Mourad N106 : il a coché les 9 et 10 mars, l'Aïd, comme jours sans
-- livraison. L'échéance d'Abid tombe le 10 mars, et aucun écran ne le dit :
-- il l'attendra un jour où il est fermé. Les deux lectures des échéances
-- donnent maintenant les jours sans livraison de la boutique (le réglage
-- n'est pas lisible de la comptabilité) ; l'écran compare.
--
-- L'échéance ne bouge pas seule : elle est convenue, et sur la facture.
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


-- Les jours sans livraison, tels que la vitrine les lit (lib/jours.ts connaît les fêtes à date fixe).
create function private.jours_sans_livraison(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('feries', private.reglage(p_boutique_id, 'livraison.jours_feries') is distinct from 'false'::jsonb,
                            'fermes', private.reglage(p_boutique_id, 'livraison.jours_fermes') #>> '{}');
$$;
revoke all on function private.jours_sans_livraison(uuid) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_reglement_commande(uuid,text)',
  $a$    'actif', private.echeance_active(p_boutique_id),$a$,
  $b$    'actif', private.echeance_active(p_boutique_id), 'jours_fermes', private.jours_sans_livraison(p_boutique_id),$b$);
select pg_temp.retouche('public.gestion_reglements_dus(uuid,uuid)',
  $a$'recu_trente_jours', (select$a$,
  $b$'jours_fermes', private.jours_sans_livraison(p_boutique_id), 'recu_trente_jours', (select$b$);
