-- =====================================================================
-- Un départ qui a reculé avec la livraison revient avec elle (relecture de
-- Mourad N088, suite de …_depart_note_en_retard).
--
-- Livrée le 30, il tape « 20 » : le départ recule au 20. Il se reprend, par
-- « Corriger le jour » ou par « Défaire » : la livraison revenait au 30, le
-- départ restait au 20, un jour où le colis était encore sur l'étagère (et
-- le stock de ce soir-là en était faux). Le vrai moment est dans
-- l'historique : le clic. Il revient, ou recule jusqu'au jour corrigé.
-- =====================================================================

-- L'heure du clic qui a fait passer la commande à cette étape, si son heure à elle a reculé avec la livraison (elle a alors
-- la même) ; sinon celle qu'elle a. « Livrée » ou « Refusée » défaite ramène à « Expédiée » : ce n'est pas un départ.
create or replace function private.clic_de_l_etape(p_c public.commandes, p_etape public.statut_commande, p_quand timestamptz)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  v_clic timestamptz;
begin
  if p_quand is null or p_quand is distinct from p_c.livree_at then return p_quand; end if;
  select max(e.created_at) into v_clic from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_apres = p_etape
     and (e.statut_avant is null or e.statut_avant in ('a_arbitrer', 'recue') or (p_etape = 'expediee' and e.statut_avant = 'confirmee'));
  return greatest(p_quand, v_clic);
end;
$$;
revoke execute on function private.clic_de_l_etape(public.commandes, public.statut_commande, timestamptz) from public, anon, authenticated, service_role;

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

select pg_temp.retouche('public.gestion_corriger_livraison(uuid,text,date)',
  $a$  v_le := private.instant_de_livraison(v_c, p_livree_le);
$a$,
  $b$  -- Son départ et sa confirmation avaient peut-être reculé avec elle : chacun repart de son clic.
  v_partie := private.clic_de_l_etape(v_c, 'expediee', v_c.expediee_at);
  v_confirmee := private.clic_de_l_etape(v_c, 'confirmee', v_c.confirmee_at);
  v_le := private.instant_de_livraison(v_c, p_livree_le);
$b$,
  $a$  v_mot   text;
begin$a$,
  $b$  v_mot   text;
  v_partie    timestamptz;
  v_confirmee timestamptz;
begin$b$,
  $a$expediee_at = least(expediee_at, v_le), confirmee_at = case when confirmee_at > v_le then v_le else confirmee_at end$a$,
  $b$expediee_at = least(v_partie, v_le), confirmee_at = case when v_confirmee > v_le then v_le else v_confirmee end$b$);

select pg_temp.retouche('public.gestion_defaire_geste(uuid,text,text)',
  $a$         confirmee_at = case when v_de = 'confirmee' then null else k.confirmee_at end,
         expediee_at  = case when v_de = 'expediee' then null else k.expediee_at end,$a$,
  $b$         confirmee_at = case v_de when 'confirmee' then null when 'livree' then private.clic_de_l_etape(v_c, 'confirmee', v_c.confirmee_at) else k.confirmee_at end,
         expediee_at  = case v_de when 'expediee' then null when 'livree' then private.clic_de_l_etape(v_c, 'expediee', v_c.expediee_at) else k.expediee_at end,$b$);

notify pgrst, 'reload schema';
