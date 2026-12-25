-- =====================================================================
-- Un geste, un message (alpha, clients N068). Une commande prise au téléphone,
-- saisie déjà confirmée, passe par « reçue » puis « confirmée » dans la même
-- seconde : le client lisait « reçue, nous vous appelons très vite », puis
-- « confirmée ». Un échange faisait pareil.
--
-- · Quand la commande est confirmée dans le geste qui la crée, seul « confirmée »
--   part, par e-mail comme par SMS ou WhatsApp. « Reçue » mis en file avant ce
--   geste, ou déjà parti, ne bouge pas.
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
select pg_temp.retouche('private.courriels_suivre_commande()',
  $a$    if v_evenement is not null then
$a$,
  $b$    -- Reçue et confirmée du même geste : « confirmée » dit tout.
    if v_evenement = 'confirmee' then
      delete from public.courriels_commandes q
       where q.commande_id = new.id and q.evenement = 'recue' and q.etat = 'a_envoyer' and q.cree_le = now();
    end if;
    if v_evenement is not null then
$b$);

select pg_temp.retouche('private.messages_suivre_commande()',
  $a$  if v_evenement is not null then
$a$,
  $b$  -- Reçue et confirmée du même geste : « confirmée » dit tout.
  if v_evenement = 'confirmee' then
    delete from public.messages_commandes q
     where q.commande_id = new.id and q.evenement = 'recue' and q.etat = 'a_envoyer' and q.cree_le = now();
  end if;
  if v_evenement is not null then
$b$);
