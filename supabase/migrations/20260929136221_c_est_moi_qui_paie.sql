-- =====================================================================
-- « C'est un cadeau » : et c'est moi qui paie (alpha, clients N074, Nadia
-- N113). Karim peut dire que c'est un cadeau, mais pas qu'il paie : la page
-- lui écrit « la personne qui reçoit paiera 40,000 TND au livreur ». Il
-- l'a obtenu de Nadia, par message.
--
-- Dans le même bloc, quand la boutique propose les cadeaux (réglage
-- `commande.cadeau`), une seconde case : « C'est moi qui paie ». Elle ne
-- change rien à l'argent : elle dit au client comment faire (passer à la
-- boutique, ou attendre l'appel), et à la boutique qu'il faut le faire payer
-- avant l'envoi. « Il a déjà payé » (…_il_a_deja_paye) note la suite.
-- Pas pour une commande à retirer : qui la retire la paie.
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

alter table public.commandes add column cadeau_je_paie boolean not null default false;
comment on column public.commandes.cadeau_je_paie is 'Un cadeau, et l''acheteur veut le payer lui-même avant l''envoi : ce qu''il a dit, pas ce qui est payé.';

select pg_temp.retouche('public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)',
  $a$    transporteur, note_client, cadeau, cadeau_mot, jeton_suivi_hash,$a$, $b$    transporteur, note_client, cadeau, cadeau_mot, cadeau_je_paie, jeton_suivi_hash,$b$,
  $a$'livraison.transporteur') #>> '{}'), '') end, v_note, v_cadeau, v_mot,
$a$, $b$'livraison.transporteur') #>> '{}'), '') end, v_note, v_cadeau, v_mot,
    v_cadeau and coalesce(p_livraison ->> 'je_paie' = 'true', false) and v_mode = 'domicile',
$b$);
select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
  $a$'cadeau_mot', c.cadeau_mot,$a$, $b$'cadeau_mot', c.cadeau_mot, 'cadeau_je_paie', c.cadeau_je_paie and c.mode_paiement = 'cod' and c.total_millimes > 0,$b$);
-- (payée depuis : la fiche n'a plus à le demander ; à part, la fiche est déjà à cent valeurs, le plus qu'une fonction accepte)
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$  )
  into v_resultat$a$, $b$  ) || jsonb_build_object('cadeau_je_paie', c.cadeau_je_paie and c.mode_paiement = 'cod' and c.total_millimes > 0)
  into v_resultat$b$);
-- Ce n'est plus un cadeau : la promesse de le payer s'en va avec.
select pg_temp.retouche('public.gestion_cadeau(uuid, text, boolean, text)',
  $a$cadeau_mot = v_mot where$a$, $b$cadeau_mot = v_mot, cadeau_je_paie = cadeau_je_paie and coalesce(p_cadeau, false) where$b$);
