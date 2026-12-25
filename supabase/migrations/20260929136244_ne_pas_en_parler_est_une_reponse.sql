-- ============================================================================
-- « Puis-je ouvrir le colis avant de payer ? » (clients N077) — la question
-- de Mongi, qui n'avait jamais rien acheté en ligne. Le réglage qui y répond
-- existe, mais au bas du long formulaire des tarifs : personne ne l'a rempli,
-- et les vitrines se taisent toujours. L'application pose maintenant la
-- question dans les premiers pas et dans sa propre carte de l'écran Livraison.
--
-- Pour ne pas la reposer à qui a choisi de se taire, « ne pas en parler » doit
-- être une réponse. Or gestion_enregistrer_reglages efface la ligne d'un
-- réglage remis à sa valeur d'office : la boutique qui avait répondu et celle
-- qui n'avait jamais vu la question se confondaient. La ligne reste, comme
-- pour « Facturez-vous la TVA ? » (…135862).
--
-- Rien ne change sur la vitrine : sans réponse ou « ne pas en parler », elle
-- n'en dit rien. Aucune boutique ne reçoit de réponse d'office.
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


select pg_temp.retouche('public.gestion_enregistrer_reglages(uuid, jsonb)',
  $a$      case when v_cle = 'catalogue.tva_defaut' then 'null'::jsonb else v_def.defaut end);$a$,
  $b$      -- « Puis-je ouvrir le colis ? » : « ne pas en parler » aussi est une réponse (clients N077).
      case when v_cle in ('catalogue.tva_defaut', 'livraison.ouvrir_colis') then 'null'::jsonb else v_def.defaut end);$b$,
  $a$v_val = v_def.defaut and v_cle <> 'catalogue.tva_defaut' then$a$,
  $b$v_val = v_def.defaut and v_cle not in ('catalogue.tva_defaut', 'livraison.ouvrir_colis') then$b$);
