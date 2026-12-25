-- =====================================================================
-- Un message d'argent dit ce qui est dû, et quand (alpha, Mourad N089).
--
-- « Le lui rappeler » écrivait à Walid qu'il restait 4 362 dinars à régler :
-- 3 390 étaient dus le 17 février, 972 le 10 mars, rien n'était en retard.
-- Le tri se fait à l'écran, où sont déjà les échéances. Deux messages, eux,
-- n'avaient pas de quoi le dire :
-- · la facture envoyée par WhatsApp donnait son total, sans dire qu'elle est
--   déjà réglée ou pour quand elle est due ;
-- · « Le prochain appel » donnait le total d'une commande à échéance, même
--   quand un acompte était déjà entré.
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

-- Où en est le règlement AUJOURD'HUI : la feuille, elle, garde ce qui était vrai le jour où elle a été faite.
select pg_temp.retouche('public.gestion_facture(uuid,text)',
  $a$'telephone', nullif(c.contact_telephone, ''),$a$,
  $b$'telephone', nullif(c.contact_telephone, ''), 'reglement', private.reglement_convenu(c),$b$);

select pg_temp.retouche('public.gestion_liste_commandes(uuid,text,text,integer,integer,boolean,uuid)',
  $a$'a_echeance', p.mode_paiement = 'echeance',$a$,
  $b$'a_echeance', p.mode_paiement = 'echeance',
        'reste_millimes', case when p.mode_paiement = 'echeance' then (select private.doit_encore(k) from public.commandes k where k.boutique_id = p.boutique_id and k.id = p.id) end,$b$);

notify pgrst, 'reload schema';
