-- =====================================================================
-- LE PRIX DU JOUR, SUR UNE LIGNE D'UN PACK (alpha, Nadia N103, la relecture).
--
-- « Donner le prix du jour » ne fait jamais monter ce qui est déjà commandé.
-- C'était faux pour un pack que la boutique a changé ou arrêté depuis : une
-- robe et un foulard convenus à 90, la robe passée au prix du jour, et le
-- foulard perdait en silence ce que le pack lui avait ôté. La comparaison
-- oubliait aussi la remise du pack : 64 passait pour moins cher que 68, alors
-- que la robe revenait à 59,417 dans le pack.
--
-- Les autres lignes du pack gardent donc leur remise, et le prix du jour se
-- compare à ce que la pièce coûte vraiment dans la commande.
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

select pg_temp.retouche('private.chiffre_modification(public.commandes, jsonb, jsonb)',
  $a$where (d ->> 'k')::integer = p.i and not (d ->> 'jour')::boolean and (d ->> 'q')$a$,
  $b$where (d ->> 'k')::integer = p.i and (d ->> 'q')$b$,
  $a$elsif q * v_d <= v_deja + (q - c) * v_d then$a$,
  $b$elsif q * v_d <= v_deja - v_garde + (q - c) * v_d then$b$,
  $a$        'garde', 0, 'hors_lot', case when v_meme_lots then 0 else c end);
      if q > c then$a$,
  $b$        'garde', v_garde, 'lot_id', o -> 'lot_id', 'lot', o -> 'lot', 'hors_lot', case when v_meme_lots then 0 else c end);
      if q > c then$b$);
