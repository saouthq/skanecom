-- =====================================================================
-- La tournée ne compte que les colis prêts à partir (alpha, Mourad N097).
-- « Envoyer la tournée » annonçait au livreur 8 colis et 594,600 TND ; la
-- liste ne lui en remettait que 7 : la pièce du huitième était encore à
-- Sfax. Le livreur attendait un colis de trop, et le total à rapporter était
-- faux de 43,500 TND. Chaque bordereau dit maintenant ce qui lui manque
-- (« 1 pièce à « Magasin Sfax » »), comme la liste, et l'écran les écarte
-- de la tournée en les nommant.
--
-- La même cause frappait les précommandes : confirmées mais en attente d'un
-- arrivage, elles sont hors de « À préparer » dans la liste, et entraient
-- pourtant dans les bordereaux et la tournée de cette étape.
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

select pg_temp.retouche('public.gestion_bordereaux(uuid,text[],text,uuid)',
  $a$               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at,
$a$,
  $b$               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at,
               -- Pas prête à partir : une pièce est ailleurs ou en route, ou l'arrivage n'est pas là (…_tournee_des_colis_prets).
               'attend', case when v_lieux is not null and c.statut = 'confirmee' then private.phrase_attendue(c) end,
               'attend_arrivage', c.statut = 'confirmee' and c.en_attente_arrivage,
$b$,
  $a$                when p_etape = 'a_preparer' then c.statut = 'confirmee'
                else c.statut = 'expediee'
$a$,
  $b$                when p_etape = 'a_preparer' then c.statut = 'confirmee' and not c.en_attente_arrivage
                else c.statut = 'expediee'
$b$,
  $a$                             when p_etape = 'a_preparer' then c.statut = 'confirmee'
$a$,
  $b$                             when p_etape = 'a_preparer' then c.statut = 'confirmee' and not c.en_attente_arrivage
$b$);
