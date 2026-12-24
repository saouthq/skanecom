-- =====================================================================
-- SkanEcom · un numéro ne se coupe plus (relecture de la facture simple)
-- =====================================================================
-- lpad() complète un nombre court, mais COUPE un nombre long : la cent millième
-- commande de l'année devenait « -10000 », un numéro déjà pris. Le compteur
-- reculait avec l'erreur, et chaque commande suivante tombait de même : la
-- boutique ne vendait plus jusqu'au 1er janvier. Pareil pour les demandes, les
-- devis et le SAV. Désormais un rang garde toujours tous ses chiffres.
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
  for i in 1 .. array_length(p_avant_apres, 1) by 2 loop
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

-- « 7 » → « 00007 », « 123456 » → « 123456 ».
create function private.rang_ecrit(p_rang bigint, p_chiffres integer)
returns text language sql immutable set search_path = '' as $$
  select lpad(p_rang::text, greatest(p_chiffres, length(p_rang::text)), '0');
$$;
revoke execute on function private.rang_ecrit(bigint, integer) from public, anon, authenticated, service_role;

select pg_temp.retouche(f, $a$lpad(v_rang::text, 5, '0')$a$, $b$private.rang_ecrit(v_rang, 5)$b$)
  from unnest(array[
    'private.numerote_commande()',
    'public.demander_devis(uuid, jsonb, text)',
    'public.contact_envoyer(uuid, text, text, text, text, text, text, text, text)',
    'public.gestion_enregistrer_devis(uuid, text, text, jsonb, jsonb, jsonb, boolean, timestamptz)',
    'public.sav_demander(uuid, text, uuid, text, text, integer)']) f;
