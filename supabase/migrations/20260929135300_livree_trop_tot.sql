-- =====================================================================
-- SkanEcom · « Livrée » notée trop tôt, et le client qui n'a rien reçu
--             (bêta, Slim S021, Hajer H023)
-- =====================================================================
-- Slim note toute sa tournée « Livrée » ; Hajer n'était pas chez elle et le
-- dit le lendemain (« Je n'ai pas reçu ce colis »). « Défaire » venait de
-- fermer : 24 heures passées d'une minute. La fiche disait à la fois « pas
-- reçu » et « 202 dinars encaissés », et le délai de rétractation de Hajer
-- courait depuis un jour où elle n'avait rien.
--
-- Tant que le client dit ne pas l'avoir reçu, le geste se défait, quel que
-- soit l'âge du clic. Les autres garde-fous restent : un versement déjà
-- rapproché, un retour, une facture partie. Relivrée, la date est la bonne.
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

select pg_temp.retouche('private.geste_a_defaire(uuid, public.commandes)',
  $a$  v_raison text;
begin$a$,
  $b$  v_raison text;
  v_pas_recue boolean;
begin$b$,
  $a$  -- Refusé à la porte, un échange s'est défait :$a$,
  $b$  v_pas_recue := e.statut_apres = 'livree' and exists (
    select 1 from public.commande_demandes d
     where d.boutique_id = p_boutique_id and d.commande_id = p_commande.id and d.genre = 'non_recue' and d.cree_le >= e.created_at);

  -- Refusé à la porte, un échange s'est défait :$b$,
  $a$  elsif e.created_at < now() - interval '24 hours' then$a$,
  $b$  elsif e.created_at < now() - interval '24 hours' and not v_pas_recue then$b$,
  $a$    'jusqu_a', e.created_at + interval '24 hours', 'auteur', e.auteur_id);$a$,
  $b$    -- Le client dit ne rien avoir reçu : pas d'heure limite.
    'jusqu_a', case when not v_pas_recue then e.created_at + interval '24 hours' end, 'auteur', e.auteur_id)
    || case when v_pas_recue then '{"pas_recue": true}'::jsonb else '{}'::jsonb end;$b$);
