-- ============================================================================
-- LA PAGE DE FIN SAIT QUE LE COLIS EST EN RETARD
-- ----------------------------------------------------------------------------
-- Alpha, clients N082 : Karim et Mongi rouvrent la page qui suit la commande
-- et lisent « En route ». Leur compte et le suivi, eux, disent « ce colis
-- devait arriver le 12 février : il est en retard ». Deux pages, deux états
-- pour le même colis, et c'est la plus rassurante qui a tort.
--
-- La page ne pouvait pas le dire : public.commande_suivie ne donnait pas le
-- délai annoncé. Elle donne maintenant la clé `prevue`, la même que « Mes
-- commandes » (private.livraison_prevue, vide pour un retrait ou une
-- commande finie). Une clé de plus : l'ancienne application l'ignore.
-- ============================================================================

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

select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
$a$    'attend_pieces', c.en_attente_arrivage,$a$,
$b$    'prevue', private.livraison_prevue(c),
    'attend_pieces', c.en_attente_arrivage,$b$);
