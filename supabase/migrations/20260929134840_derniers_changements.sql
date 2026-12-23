-- =====================================================================
-- « Derniers changements ici » dit vrai (alpha, Mourad N042)
-- =====================================================================
-- gestion_reglages ne rendait que les 15 derniers changements, tous thèmes
-- mêlés : après une soirée de réglages, la page d'un thème écrivait « Rien n'a
-- changé ici : les réglages de départ » alors que tout y avait été changé.
-- Elle rend maintenant :
--   . les 60 derniers changements (la page « Journal ») ;
--   . et, plus anciens, les 6 derniers de chaque réglage et de chaque autre
--     action (zone, palier, gouvernorats) : une page de thème, qui en montre
--     6, ne peut donc plus en manquer un.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Le journal des réglages, thème par thème
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_reglages(uuid)',
  $a$          from plateforme.journal_audit ja
         where ja.boutique_id = p_boutique_id and ja.action like 'reglages.%'
         order by ja.at desc limit 15) j), '[]'::jsonb)$a$,
  $b$          from plateforme.journal_audit ja
         where ja.id in (
           (select a.id from plateforme.journal_audit a
             where a.boutique_id = p_boutique_id and a.action like 'reglages.%'
             order by a.at desc, a.id desc limit 60)
           union
           -- Un enregistrement peut changer plusieurs réglages : il compte pour chacun.
           select k.id
             from (select b.id, row_number() over (partition by b.action, q.cle order by b.at desc, b.id desc) as rang
                     from plateforme.journal_audit b
                     cross join lateral (select jsonb_object_keys(b.apres) as cle where b.action = 'reglages.modifier'
                                         union all select '' where b.action <> 'reglages.modifier') q
                    where b.boutique_id = p_boutique_id and b.action like 'reglages.%') k
            where k.rang <= 6)) j), '[]'::jsonb)$b$);
