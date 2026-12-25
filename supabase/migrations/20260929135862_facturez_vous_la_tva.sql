-- =====================================================================
-- « Facturez-vous la TVA ? » : une question, et sa réponse gardée
--
-- Vécu (testeurs, console N100) : une commerçante au régime réel remplit
-- son matricule fiscal, fait sa première vente, sa première facture, et
-- découvre qu'elle est partie sans TVA. Rien ne l'avait prévenue : une
-- facture ne se corrige plus. Le réglage existait, rangé sous « Stock et
-- achats ». Et la base ne pouvait pas l'aider : « ma boutique ne facture
-- pas la TVA » est la valeur d'office, donc effacée à l'enregistrement.
-- Rien ne distinguait « non » de « personne ne me l'a demandé ».
--
--   1. La réponse se garde, même « non » (une ligne à "", déjà lue comme
--      « pas de TVA » partout). Aucune boutique ne change de taux.
--   2. private.tva_dite : la boutique a répondu, ou ses articles portent
--      déjà un taux.
--   3. La carte Facture d'une commande et la mise en place (console) le
--      disent, tant que la question attend.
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

create function private.tva_dite(p_boutique_id uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return exists (select 1 from public.reglages r where r.boutique_id = p_boutique_id and r.cle = 'catalogue.tva_defaut')
      or exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.tva is not null);
end;
$$;
comment on function private.tva_dite(uuid) is
  'La boutique a dit si elle facture la TVA : elle a répondu à la question (même « non »), ou un de ses articles porte un taux.';
revoke execute on function private.tva_dite(uuid) from public, anon, authenticated, service_role;

-- Pas de ligne, pas de réponse : « non » n'est plus pris pour « rien n'a changé », et sa ligne reste.
select pg_temp.retouche('public.gestion_enregistrer_reglages(uuid, jsonb)',
  $a$where r.boutique_id = p_boutique_id and r.cle = v_cle), v_def.defaut);$a$,
  $b$where r.boutique_id = p_boutique_id and r.cle = v_cle),
      -- La TVA : tant que personne n'a répondu, « non » est une réponse (private.tva_dite), pas la valeur d'office.
      case when v_cle = 'catalogue.tva_defaut' then 'null'::jsonb else v_def.defaut end);$b$,
  $a$    if v_val = v_def.defaut then
      delete from public.reglages$a$,
  $b$    if v_val = v_def.defaut and v_cle <> 'catalogue.tva_defaut' then
      delete from public.reglages$b$);

select pg_temp.retouche('public.gestion_facture_commande(uuid, text)',
  $a$    'timbre_millimes', coalesce($a$, $b$    'tva_dite', private.tva_dite(p_boutique_id),
    'timbre_millimes', coalesce($b$);

select pg_temp.retouche('public.console_mise_en_place(uuid)',
  $a$jsonb_build_object('manquants', to_jsonb(v_legal_manque))$a$,
  $b$jsonb_build_object('manquants', to_jsonb(v_legal_manque), 'tva_dite', private.tva_dite(p_boutique_id))$b$);
