-- =====================================================================
-- LA LIVRAISON PRÉVUE, APRÈS L'ACHAT AUSSI (bêta, Hajer H011)
-- =====================================================================
-- La fiche annonçait « entre le mar. 29 et le jeu. 31 », puis plus rien :
-- ni le compte, ni le suivi, ni les e-mails ne le redisaient. La commande
-- donne maintenant le délai de sa zone, compté depuis sa confirmation, et
-- les jours où l'on ne livre pas ; l'écran et l'e-mail en font la même
-- phrase que la fiche (lib/livraison.ts). Rien tant que la boutique n'a pas
-- confirmé, ni pour des pièces qui attendent un arrivage.
create function private.livraison_prevue(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('min', x.d -> 'delai_jours_min', 'max', x.d -> 'delai_jours_max', 'depuis', coalesce(p_c.confirmee_at, p_c.created_at),
                            'feries', private.reglage(p_c.boutique_id, 'livraison.jours_feries') is distinct from 'false'::jsonb,
                            'fermes', private.reglage(p_c.boutique_id, 'livraison.jours_fermes') #>> '{}')
    from (select coalesce((select jsonb_build_object('delai_jours_min', z.delai_jours_min, 'delai_jours_max', z.delai_jours_max)
                             from public.zones_gouvernorats zg
                             join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
                            where zg.boutique_id = p_c.boutique_id and zg.gouvernorat_code = p_c.livraison_gouvernorat
                              and z.delai_jours_min is not null and z.delai_jours_max is not null
                            limit 1), private.delai_ailleurs(p_c.boutique_id)) as d) x
   where p_c.mode_livraison = 'domicile' and p_c.statut in ('confirmee', 'expediee') and not p_c.en_attente_arrivage and not p_c.sur_place
     and x.d ->> 'delai_jours_max' is not null;
$$;
revoke execute on function private.livraison_prevue(public.commandes) from public, anon, authenticated, service_role;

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

select pg_temp.retouche('private.commande_pour_acheteur(uuid,uuid)',
$a$    'livree_le',      c.livree_at,
$a$, $b$    'livree_le',      c.livree_at,
    'prevue',         private.livraison_prevue(c),
$b$);

select pg_temp.retouche('public.courriels_commandes_file(uuid,integer)',
$a$'annulation', private.annulation_dite(v_c),$a$, $b$'annulation', private.annulation_dite(v_c), 'prevue', private.livraison_prevue(v_c),$b$);
