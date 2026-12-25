-- =====================================================================
-- Ce qui est échu aujourd'hui (alpha, console N091, N093). « Reste à
-- encaisser : 1 129,000 » était juste, mais « dont échu » passait de
-- 773,190 à 1 010,000 puis 1 129,000 à mesure qu'on ouvrait les fiches :
-- SkanFact avait compté l'échu le jour de la lecture, et aucun avis ne part
-- quand une facture passe son échéance. Un client en retard ne se voyait
-- donc qu'en ouvrant sa fiche.
--
-- Les factures à payer, leur échéance et leur reste sont déjà gardés ici :
-- l'échu, le retard et son nombre de jours se comptent au jour où on
-- regarde (heure de Tunis), dans Revenus, sur la fiche, et chez le
-- commerçant, qui lisait le même chiffre figé.
--
-- « Factures du mois » reçoit ces factures, pour dire ce qui est déjà parti.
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

-- Échue : son échéance est passée (le jour même, elle « échoit aujourd'hui »). Ce que SkanFact comptait déjà échu
-- le reste, même si la facture n'est pas dans la liste.
create function private.situation_du_jour(p_situation jsonb, p_factures jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_jour    constant date := private.jour_tunis();
  v_auj     constant text := v_jour::text;
  v_soldes  jsonb;
  v_retard  jsonb := case when jsonb_typeof(p_situation -> 'retard') = 'object' then p_situation -> 'retard' end;
  v_vieille jsonb;
begin
  if p_situation is null or jsonb_typeof(p_factures) is distinct from 'array' then return p_situation; end if;
  if jsonb_typeof(p_situation -> 'soldes') = 'array' then
    select coalesce(jsonb_agg(case when x.n > 0 and x.echu > coalesce((s ->> 'echu')::numeric, 0)
                                   then s || jsonb_build_object('echu', x.echu::text, 'facturesEchues', greatest(x.n, (s ->> 'facturesEchues')::integer)) else s end order by rang), '[]'::jsonb)
      into v_soldes
      from jsonb_array_elements(p_situation -> 'soldes') with ordinality y(s, rang)
     cross join lateral (select count(*)::integer as n, sum((f ->> 'reste')::numeric) as echu from jsonb_array_elements(p_factures) f
                          where f ->> 'devise' = s ->> 'devise' and f ->> 'echeance' < v_auj) x;
    p_situation := p_situation || jsonb_build_object('soldes', v_soldes);
  end if;
  select f into v_vieille from jsonb_array_elements(p_factures) f where f ->> 'echeance' < v_auj order by f ->> 'echeance', f ->> 'numero' limit 1;
  if v_vieille is not null and (v_retard is null or v_vieille ->> 'echeance' < v_retard ->> 'depuis') then
    v_retard := jsonb_build_object('depuis', v_vieille -> 'echeance', 'numero', v_vieille -> 'numero', 'ecran', v_vieille -> 'ecran');
  end if;
  return p_situation || jsonb_build_object('retard', case when coalesce(v_retard ->> 'depuis', '') !~ '^\d{4}-\d{2}-\d{2}$' then v_retard
                                                          else v_retard || jsonb_build_object('jours', v_jour - (v_retard ->> 'depuis')::date) end);
end;
$$;
revoke execute on function private.situation_du_jour(jsonb, jsonb) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.console_revenus(uuid)',
  $a$        left join plateforme.facturation_situations s on s.boutique_id = b.id
       where$a$, $b$        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = b.id) s on true
       where$b$,
  $a$        left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
       where$a$, $b$        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true
       where$b$);

select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$        left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
       where$a$, $b$        left join lateral (select x.lue_le, x.factures, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true
       where$b$);

select pg_temp.retouche('public.console_facturation(uuid)',
  $a$(select s.situation from plateforme.facturation_situations s$a$, $b$(select private.situation_du_jour(s.situation, s.factures) from plateforme.facturation_situations s$b$);

select pg_temp.retouche('public.console_echeances(uuid)',
  $a$'prochaine_le', l.prochaine_le, 'periode', l.periode)$a$,
  $b$'prochaine_le', l.prochaine_le, 'periode', l.periode,
             -- Ses factures encore à payer : ce qui est déjà parti ce mois-ci.
             'lue_le', s.lue_le,
             'factures', coalesce((select jsonb_agg(jsonb_build_object('numero', f ->> 'numero', 'date', f ->> 'datePiece', 'echeance', f ->> 'echeance',
                                                                       'devise', f ->> 'devise', 'net', f ->> 'netAPayer', 'reste', f ->> 'reste') order by f ->> 'datePiece', f ->> 'numero')
                                     from jsonb_array_elements(s.factures) f where f ->> 'datePiece' ~ '^\d{4}-\d{2}-\d{2}$'), '[]'::jsonb))$b$,
  $a$      left join plateforme.facturation_liens l on l.boutique_id = b.id
$a$, $b$      left join plateforme.facturation_liens l on l.boutique_id = b.id
      left join plateforme.facturation_situations s on s.boutique_id = b.id
$b$);
