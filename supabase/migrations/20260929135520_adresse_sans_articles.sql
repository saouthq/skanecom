-- =====================================================================
-- « FINALEMENT, À LIVRER » QUAND SES ARTICLES ONT QUITTÉ LE CATALOGUE
-- =====================================================================
-- Changer l'adresse d'une commande demande les frais au calcul du panier, sur
-- ses articles. Tous retirés du catalogue depuis (plus aucune déclinaison), il
-- n'y avait plus de panier à chiffrer : erreur 500 au backoffice. Les frais se
-- calculent alors sur le sous-total de la commande, comme pour un retrait.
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

select pg_temp.retouche('public.gestion_modifier_livraison(uuid,text,jsonb,boolean,bigint)',
$a$  v_devis := private.chiffre_commande(p_boutique_id, v_lignes, v_gouv, false);
$a$, $b$  v_devis := case when v_lignes = '[]'::jsonb then jsonb_build_object('frais_livraison_millimes', private.frais_a_domicile(v_c, v_gouv))
                  else private.chiffre_commande(p_boutique_id, v_lignes, v_gouv, false) end;
$b$);
