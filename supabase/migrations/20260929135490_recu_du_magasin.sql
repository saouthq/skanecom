-- =====================================================================
-- LE REÇU PORTE LE MAGASIN QUI A VENDU (alpha, Mourad N074)
-- =====================================================================
-- Vécu : le reçu d'une vente de Gabès ne donnait que l'adresse de Sfax. Le
-- lieu d'une commande vient maintenant avec son adresse et son téléphone.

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

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$(select jsonb_build_object('id', x.id, 'nom', x.nom) from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,$a$,
  $b$(select jsonb_build_object('id', x.id, 'nom', x.nom, 'adresse', nullif(concat_ws(', ', nullif(x.adresse, ''), nullif(x.ville, '')), ''), 'telephone', x.telephone)
                 from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,$b$);
