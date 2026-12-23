-- =====================================================================
-- MESURÉ DEPUIS… : LA CONVERSION NE RAMÈNE QUE CE QUI SE MESURE
-- =====================================================================
-- Alpha, Nadia N090 : la mesure des visites tout juste ouverte, l'écran
-- rapportait les 31 commandes du mois aux 2 visiteurs du jour (« 1 550,0 %
-- des visiteurs commandent »).
--
--   · les commandes ne comptent que depuis le premier jour mesuré, que
--     l'écran dit (« depuis ») ;
--   · la conversion est celle des visiteurs qu'on a vus commander ; à défaut
--     (des visites sans étape), les commandes des jours mesurés ;
--   · la période d'avant ne se compare que mesurée en entier.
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

select pg_temp.retouche('public.gestion_visites(uuid, integer)',
  $a$  v_avant   date := v_aujourd - (2 * v_jours - 1);$a$,
  $b$  v_avant   date := v_aujourd - (2 * v_jours - 1);
  -- Le premier jour mesuré : avant lui, des commandes, mais pas de visiteurs à leur rapporter.
  v_depuis  date := (select min(v.jour) from public.vitrine_visites v where v.boutique_id = p_boutique_id);$b$,
  $a$and c.created_at >= (v_avant::timestamp at time zone 'Africa/Tunis')$a$,
  $b$and c.created_at >= (greatest(v_avant, v_depuis)::timestamp at time zone 'Africa/Tunis')$b$,
  $a$             (select count(*) from commandes c where c.tranche = t.tranche) as commandes
$a$,
  $b$             (select count(*) from commandes c where c.tranche = t.tranche) as commandes,
             -- Ceux qu'on a vus commander ; des visites sans aucune étape (d'avant l'entonnoir) : les commandes des jours mesurés.
             (select case when bool_or(v.etape >= 1) then count(*) filter (where v.etape >= 4)
                          else (select count(*) from commandes c where c.tranche = t.tranche and exists (select 1 from visites x where x.jour = c.jour)) end
                from visites v where v.tranche = t.tranche) as acheteurs
$b$,
  $a$'conversion', case when visiteurs > 0 then round(commandes::numeric / visiteurs, 4) end)$a$,
  $b$'conversion', case when visiteurs > 0 then round(least(acheteurs, visiteurs)::numeric / visiteurs, 4) end)$b$,
  $a$      'du', v_debut, 'au', v_aujourd,$a$,
  $b$      'du', v_debut, 'au', v_aujourd, 'depuis', v_depuis, 'comparable', v_depuis <= v_avant,$b$);
comment on function public.gestion_visites(uuid, integer) is
  'Les visites de la vitrine sur 7, 30 ou 90 jours. « depuis » : le premier jour mesuré ; les commandes ne comptent qu''à partir de lui. « comparable » : la période d''avant est mesurée en entier. Conversion : la part des visiteurs vus jusqu''à la commande.';
