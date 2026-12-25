-- =====================================================================
-- La réunion relue par le backoffice et la mise en ligne :
--
-- 1. Suspendue pour fraude, puis fermée par sa date (…135873) : la fermeture
--    du soir effaçait la raison que « Fermer » garde (…136100), et ses numéros
--    revenaient chez les clients.
-- 2. Une démonstration devenue cliente gardait la fermeture prévue de la
--    démonstration : la vraie boutique fermait toute seule ce soir-là, sans
--    un e-mail.
-- 3. « Annulées après le départ » comptait les retraits au magasin (« prête »
--    n'est pas « partie »), dans le tableau de bord et sur une période.
-- 4. La console d'une cliente sans avis SkanFact redemandait de brancher ce
--    qui l'est déjà pour toute la plateforme.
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

-- 1. La raison reste, comme quand on ferme à la main.
select pg_temp.retouche('public.fermetures_du_jour(integer)',
  $a$set statut = 'fermee', suspension_motif = null, suspension_message = null, suspendue_le = null where b.id = r.boutique_id;$a$,
  $b$set statut = 'fermee', suspension_message = null, suspendue_le = null where b.id = r.boutique_id;$b$);

-- 2. Cliente : la date de fermeture était celle de la démonstration.
select pg_temp.retouche('public.console_devient_cliente(uuid, uuid, jsonb)',
  $a$  delete from plateforme.maintenances m where m.boutique_id = b.id;
$a$, $b$  delete from plateforme.maintenances m where m.boutique_id = b.id;
  delete from plateforme.fermetures_prevues f where f.boutique_id = b.id;
$b$);

-- 3. Parties : un livreur les a prises.
select pg_temp.retouche('public.gestion_tableau_de_bord(uuid, integer, uuid)',
  $a$p.statut = 'annulee' and p.expediee_at is not null)$a$, $b$p.statut = 'annulee' and p.expediee_at is not null and p.mode_livraison = 'domicile' and not p.sur_place)$b$);
select pg_temp.retouche('public.gestion_chiffres_periode(uuid, date, date, uuid)',
  $a$c.statut = 'annulee' and c.expediee_at is not null)$a$, $b$c.statut = 'annulee' and c.expediee_at is not null and c.mode_livraison = 'domicile' and not c.sur_place)$b$);

-- 4. Un avis, pour n'importe quel client, prouve que l'abonnement est branché.
select pg_temp.retouche('public.console_facturation(uuid)',
  $a$    'premiere_passee', private.premiere_facture_passee(p_boutique_id),$a$,
  $b$    'avis_recus', exists (select 1 from plateforme.facturation_avis),
    'premiere_passee', private.premiere_facture_passee(p_boutique_id),$b$);

notify pgrst, 'reload schema';
