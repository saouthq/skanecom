-- =====================================================================
-- Bâtiplus a dans ses papiers la facture FA-2027-0005 : 972,000 et un
-- timbre de 1,000, soit 973,000 à payer. Il signe un chèque de 973,000.
-- Sa commande vaut 972,000 : l'écran répondait « 1,000 TND de trop », le
-- bouton restait éteint, et rien ne disait d'où venait ce dinar.
-- Une facture d'avant …136200 garde son timbre en plus, c'est voulu : il
-- faut donc le dire au moment de noter le règlement.
--
-- Une clé de plus sur ce que doivent les clients et sur le règlement d'une
-- commande : timbre_en_plus_millimes, le timbre que sa facture en cours
-- ajoute au total. 0 : pas de facture, ou une facture d'aujourd'hui.
-- L'application d'avant l'ignore ; aucun montant dû ne change.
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

create function private.timbre_en_plus(p_boutique_id uuid, p_commande_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select f.timbre_millimes from public.factures f
                    where f.boutique_id = p_boutique_id and f.commande_id = p_commande_id and f.genre = 'facture' and f.annulee_par is null
                      and f.contenu #>> '{regles,timbre}' is distinct from 'boutique'), 0)::bigint;
$$;
revoke execute on function private.timbre_en_plus(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $a$'retard_jours', d.retard_jours)$a$,
  $b$'retard_jours', d.retard_jours, 'timbre_en_plus_millimes', private.timbre_en_plus(d.boutique_id, d.id))$b$);
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $a$    'total_millimes', v_c.total_millimes, 'rembourse_millimes'$a$,
  $b$    'timbre_en_plus_millimes', private.timbre_en_plus(p_boutique_id, v_c.id),
    'total_millimes', v_c.total_millimes, 'rembourse_millimes'$b$);
