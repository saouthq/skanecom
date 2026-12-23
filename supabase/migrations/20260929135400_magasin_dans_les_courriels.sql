-- =====================================================================
-- L'ADRESSE DU MAGASIN DANS LES E-MAILS DE RETRAIT (bêta, Hajer H030)
-- =====================================================================
-- « Prête : elle vous attend au magasin » : lequel, jusqu'à quelle heure ?
-- Avec un seul magasin (l'adresse des réglages), l'e-mail ne le disait pas ;
-- seuls les lieux de stock ouverts au retrait y étaient. La page de fin et
-- le compte le donnaient déjà (private.magasin_de_commande).
-- Et une commande refusée au téléphone envoyait au client la note que
-- l'équipe avait prise pendant l'appel, en guise de motif.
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

select pg_temp.retouche('public.courriels_commandes_file(uuid,integer)',
$a$'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end$a$, $b$'magasin', private.magasin_de_commande(v_c)$b$,
$a$'motif_annulation', v_c.motif_annulation,$a$, $b$'annulation', private.annulation_dite(v_c),$b$);
