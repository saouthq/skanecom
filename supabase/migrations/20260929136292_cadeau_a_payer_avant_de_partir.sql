-- =====================================================================
-- « C'est moi qui paie », avant que le colis parte
-- =====================================================================
-- L'acheteur d'un cadeau coche « C'est moi qui paie » : il paie avant
-- l'envoi, à la boutique ou comme convenu. La fiche le dit, tout en bas ;
-- « Remettre au livreur », sur dix colis cochés, n'en disait rien : le
-- cadeau partait, et le livreur faisait payer la personne qui le reçoit.
-- Il se dit maintenant là où se dit un message que personne n'a lu : au-dessus
-- du bouton, jamais un blocage. Payé, il se tait.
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

select pg_temp.retouche('public.gestion_avant_de_partir(uuid,text[])',
$a$      select x.id, x.numero, x.contact_nom, x.created_at, x.note_client, x.consigne_livreur, x.note_au_livreur, x.mode_livraison
$a$,
$b$      select x.id, x.numero, x.contact_nom, x.created_at, x.note_client, x.consigne_livreur, x.note_au_livreur, x.mode_livraison,
             x.cadeau_je_paie and x.mode_paiement = 'cod' and x.total_millimes > 0 and x.mode_livraison = 'domicile' as cadeau_a_payer,
             x.total_millimes, nullif(btrim(x.livraison_nom), '') is not null as autre_recoit
$b$,
$a$        from appels a)
$a$,
$b$        from appels a
      union all
      -- (ses mots : l'ancienne application les montre tels quels, sans connaître ce genre)
      select c.numero, c.contact_nom, 'cadeau:' || c.numero, 'cadeau', 'C''est moi qui paie', c.created_at, null, null, null, false
        from c where c.cadeau_a_payer)
$b$,
$a$'au_livreur', t.au_livreur)
$a$,
$b$'au_livreur', t.au_livreur)
                       -- Un cadeau : combien le livreur demandera, et si c'est à quelqu'un d'autre.
                       || coalesce((select jsonb_build_object('montant_millimes', c.total_millimes, 'autre_recoit', c.autre_recoit) from c where t.genre = 'cadeau' and c.numero = t.numero), '{}')
$b$);
