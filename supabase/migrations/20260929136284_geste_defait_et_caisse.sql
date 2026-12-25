-- =====================================================================
-- UN GESTE DÉFAIT, ET LA CAISSE
--
-- 1. « LIVRÉE » DÉFAITE : ON OUBLIE AUSSI COMMENT ELLE AVAIT ÉTÉ PAYÉE
--
-- Un retrait est marqué « Retirée », payé par carte. C'était une erreur (la
-- commande d'à côté) : on défait le geste. Le lendemain, le bon client passe
-- et paie en espèces. La fiche gardait « carte » du premier geste, et le
-- formulaire n'envoie rien quand c'est en espèces : l'argent manquait à la
-- caisse du soir, et se cherchait sur le ticket du terminal.
--
-- Pas livrée, elle n'est pas payée : comment, et sa référence, s'effacent
-- avec le geste. L'historique garde ce qui avait été noté.
--
-- 2. UN ÉCHANGE ANNULÉ : LA CARTE RENDUE RESTE À SON MAGASIN
--
-- Achetée à Sfax, échangée à Gabès contre une pièce moins chère : 30 dinars
-- reviennent sur la carte, par le terminal de Gabès, et sa caisse le dit.
-- L'échange s'annule, la pièce rendue reste à la boutique : le rendu perdait
-- son lien avec l'échange, et passait dans la caisse de Sfax. Le soir, aucun
-- des deux terminaux ne tombait juste. (Les espèces, elles, gardent leur
-- caisse depuis le premier jour.) Le magasin s'écrit sur le rendu avant que
-- le lien se coupe.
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

select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$         livree_at    = case when v_de = 'livree' then null else k.livree_at end,$a$,
  $b$         livree_at    = case when v_de = 'livree' then null else k.livree_at end,
         paye_par       = case when v_de = 'livree' then null else k.paye_par end,
         paye_reference = case when v_de = 'livree' then null else k.paye_reference end,$b$);

select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$    update public.commande_remboursements x set echange_id = null where x.boutique_id = p_boutique_id and x.echange_id = v_e.id;$a$,
  $b$    update public.commande_remboursements x
       set echange_id = null, caisse_id = case when x.mode = 'carte' and v_e.mode_livraison = 'retrait' then v_e.lieu_id else x.caisse_id end
     where x.boutique_id = p_boutique_id and x.echange_id = v_e.id;$b$);

select pg_temp.retouche('private.caisse_jours(uuid, date, date, uuid, uuid)',
  $a$        select (r.created_at at time zone 'Africa/Tunis')::date, coalesce(e.lieu_id, c.lieu_id), 'carte_rendue',$a$,
  $b$        select (r.created_at at time zone 'Africa/Tunis')::date, coalesce(e.lieu_id, r.caisse_id, c.lieu_id), 'carte_rendue',$b$,
  $a$(p_lieu is null or coalesce(e.lieu_id, c.lieu_id) = p_lieu)$a$,
  $b$(p_lieu is null or coalesce(e.lieu_id, r.caisse_id, c.lieu_id) = p_lieu)$b$);
