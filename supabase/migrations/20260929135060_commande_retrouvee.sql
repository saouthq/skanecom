-- =====================================================================
-- SkanEcom — LA RÉPONSE S'EST PERDUE, LA COMMANDE NON
-- (testeurs du 4/01 : clients N058, nadia N086)
-- =====================================================================
--
-- Réseau lent, page fermée pendant « Envoi de la commande » : la commande était passée, le panier restait
-- plein, et rien ne le disait. Amira a commandé deux fois la même ceinture ; Hichem lisait « Épuisé » sur
-- la dernière pièce qu'il venait d'acheter. La clé d'idempotence ne servait qu'à un renvoi depuis le même
-- onglet.
--
--   · Le navigateur garde la clé de l'envoi parti sans réponse (la clé seule, un nombre au hasard). Au
--     retour, le serveur de la vitrine retrouve la commande avec elle : panier vidé, « Votre commande
--     … est bien enregistrée ».
--   · La boutique voit les doublons : même client, mêmes articles, moins d'un jour d'écart, aucune des
--     deux partie. La fiche et la liste le disent ; c'est à elle de demander laquelle garder.

create function public.commande_envoyee(p_boutique_id uuid, p_cle text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_jeton  text := private.nouveau_jeton();
  v_numero text;
begin
  if coalesce(char_length(p_cle), 0) < 16 then return null; end if;
  -- Comme un renvoi de la même clé (passer_commande) : un nouveau jeton de suivi, l'ancien ne vaut plus.
  update public.commandes c set jeton_suivi_hash = sha256(convert_to(v_jeton, 'UTF8'))
   where c.boutique_id = p_boutique_id and c.cle_idempotence = p_cle and c.origine = 'vitrine' and c.created_at > now() - interval '24 hours'
  returning c.numero into v_numero;
  if v_numero is null then return null; end if;
  return jsonb_build_object('numero', v_numero, 'jeton', v_jeton);
end;
$$;
comment on function public.commande_envoyee(uuid, text) is
  'La commande passée avec cette clé d''envoi dans les 24 heures, et un nouveau jeton de suivi ; null : aucune. Pour un navigateur dont la réponse s''est perdue. Réservée au serveur de la vitrine.';
revoke execute on function public.commande_envoyee(uuid, text) from public, anon, authenticated;
grant  execute on function public.commande_envoyee(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- Deux commandes pareilles : le dire à la boutique
-- ---------------------------------------------------------------------
create function private.doublon_de(p_c public.commandes, p_o public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_c.id <> p_o.id and p_c.boutique_id = p_o.boutique_id and p_c.echange_de is null and p_o.echange_de is null
     and p_c.statut in ('recue', 'a_arbitrer', 'confirmee') and p_o.statut in ('recue', 'a_arbitrer', 'confirmee') and not p_c.sur_place and not p_o.sur_place
     and abs(extract(epoch from p_c.created_at - p_o.created_at)) < 86400
     and (select array_agg((l.variante_id, l.quantite)::text order by l.variante_id, l.quantite) from public.commande_lignes l where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id)
       = (select array_agg((l.variante_id, l.quantite)::text order by l.variante_id, l.quantite) from public.commande_lignes l where l.boutique_id = p_o.boutique_id and l.commande_id = p_o.id);
$$;
revoke execute on function private.doublon_de(public.commandes, public.commandes) from public, anon, authenticated, service_role;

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



select pg_temp.retouche('public.gestion_commande(uuid, text)',
  '''cree_le'', o.created_at,
                                          ''total_millimes'', o.total_millimes)', '''cree_le'', o.created_at,
                                          ''total_millimes'', o.total_millimes, ''doublon'', private.doublon_de(c, o))');

select pg_temp.retouche('public.gestion_signes(uuid, text[])',
  '          case when c.retractation_demandee_le is not null and c.retractation_traitee_le is null then ''retractation'' end,',
  $n$          case when c.statut in ('recue', 'a_arbitrer', 'confirmee') and exists (select 1 from public.commandes o
                 where o.boutique_id = c.boutique_id and o.contact_telephone = c.contact_telephone and o.id <> c.id and private.doublon_de(c, o)) then 'doublon' end,
          case when c.retractation_demandee_le is not null and c.retractation_traitee_le is null then 'retractation' end,$n$);
