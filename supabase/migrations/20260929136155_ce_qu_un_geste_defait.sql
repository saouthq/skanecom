-- =====================================================================
-- Trois trous trouvés en relisant la réunion des chantiers (…136150) :
--
-- 1. Annulée en route (ou refusée), son paiement en ligne rendu au client,
--    puis « Défaire » : la commande repartait, se livrait, et comptait comme
--    encaissée alors que l'argent était reparti.
-- 2. « Défaire » une annulation laissait la demande du client « acceptée » :
--    elle avait disparu d'« Aujourd'hui », et son suivi pouvait dire « c'est
--    fait » d'un colis qui roule encore.
-- 3. Le mois en argent réclamait au livreur la course d'une commande retirée
--    au magasin : personne ne l'a portée.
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

-- 1. L'argent est reparti : la commande ne repart pas.
select pg_temp.retouche('private.geste_a_defaire(uuid, public.commandes)',
  $a$  elsif exists (select 1 from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id)$a$,
  $b$  elsif p_commande.mode_paiement = 'konnect' and p_commande.statut_paiement = 'rembourse' then
    v_raison := 'Son paiement en ligne a été rendu au client.';
  elsif exists (select 1 from public.commande_retours r where r.boutique_id = p_boutique_id and r.commande_id = p_commande.id)$b$);

-- 2. Ce que ce geste avait accepté attend de nouveau une réponse.
select pg_temp.retouche('public.gestion_defaire_geste(uuid, text, text)',
  $a$    delete from public.messages_commandes q where q.boutique_id = p_boutique_id and q.commande_id = v_c.id and q.evenement = 'annulee';
$a$, $b$    delete from public.messages_commandes q where q.boutique_id = p_boutique_id and q.commande_id = v_c.id and q.evenement = 'annulee';
    update public.commande_demandes d set traitee_le = null, traitee_par = null, issue = null
     where d.boutique_id = p_boutique_id and d.commande_id = v_c.id and d.genre in ('a_annuler', 'plus_voulue') and d.issue = 'acceptee';
$b$);

-- 3. Les colis dont un livreur peut demander la course : jamais un retrait au magasin.
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$    'refusees', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and$a$,
  $b$    -- (portés par un livreur : un retrait jamais venu chercher n'a coûté aucune course)
    'refusees', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.mode_livraison = 'domicile' and not c.sur_place and c.statut = 'refusee' and$b$,
  $a$    'colis_perdus', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'refusee' and$a$,
  $b$    'colis_perdus', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.mode_livraison = 'domicile' and not c.sur_place and c.statut = 'refusee' and$b$,
  $a$    'annulees_parties', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'annulee' and$a$,
  $b$    'annulees_parties', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.mode_livraison = 'domicile' and not c.sur_place and c.statut = 'annulee' and$b$,
  $a$    'annulees_perdues', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.statut = 'annulee' and$a$,
  $b$    'annulees_perdues', (select count(*) from public.commandes c where c.boutique_id = p_boutique_id and c.mode_livraison = 'domicile' and not c.sur_place and c.statut = 'annulee' and$b$);

notify pgrst, 'reload schema';
