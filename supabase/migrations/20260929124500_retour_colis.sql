-- =====================================================================
-- LE COLIS REFUSÉ REVIENT : LE STOCK SUIT LE COLIS ; LA PAGE D'ARRIVÉE (30/11)
-- =====================================================================
-- Joué à l'écran (30/11) : le livreur dit « refusé », la gérante
-- l'enregistre — et le stock revenait aussitôt, alors que le colis est
-- encore dans la camionnette (il revient un, deux, cinq jours plus tard,
-- parfois abîmé, parfois jamais). Le site pouvait revendre une pièce
-- qui n'était pas sur l'étagère.
--
-- Les deux, en réglage (stock.retour_au_colis_revenu), coupé par défaut :
--   · coupé : comme avant, le refus rend le stock tout de suite ;
--   · allumé : le refus d'un colis LIVRÉ À DOMICILE laisse le stock de
--     côté ; la commande dit « le colis revient », la page Stock liste
--     les retours attendus, et « Colis revenu » (gestion_colis_revenu)
--     rend les pièces, au journal (« retour de refus »). Un retrait en
--     magasin non retiré, lui, est déjà sur place : rendu tout de suite.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('stock.retour_au_colis_revenu', 'booleen', null, 'false', 'commande', null, false,
     'Stock rendu au retour du colis',
     'Oui = un colis refusé à la livraison ne revient en stock que lorsque vous cliquez « Colis revenu » (il est encore chez le livreur). Non = le stock revient dès que le refus est enregistré.', 40);

-- Et, joué le même jour : la gérante ouvre le backoffice le matin et
-- arrive sur « Commandes » ; son travail du jour est sur « Aujourd'hui ».
-- Les deux, en réglage (backoffice.accueil), « Commandes » par défaut.
insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('backoffice.accueil', 'choix', '["commandes", "aujourdhui"]', '"commandes"', 'commande', null, false,
     'Page d''arrivée du backoffice',
     'La page qui s''ouvre après la connexion : la liste des commandes, ou « Aujourd''hui » (le travail du jour).', 41);

-- Rendre au stock les lignes d'une commande (une fois) : le refus, l'annulation, le colis revenu.
create function private.rendre_stock_commande(p_boutique_id uuid, p_commande_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande public.commandes;
  v_ligne    record;
  v_stock    integer;
  v_motif    public.motif_mouvement_stock;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
begin
  select * into v_commande from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id for update;
  if not found or v_commande.stock_reintegre then return; end if;
  v_motif := case when v_commande.statut = 'refusee' then 'retour_refus' else 'annulation' end;

  for v_ligne in
    select l.variante_id, l.quantite from public.commande_lignes l
    where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id and l.variante_id is not null
      and not (l.precommande and l.precommande_servie_le is null)
  loop
    perform set_config('skanecom.ecriture_stock', 'on', true);
    update public.variantes
       set stock = stock + v_ligne.quantite
     where boutique_id = p_boutique_id and id = v_ligne.variante_id
    returning stock into v_stock;
    perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);

    insert into public.stock_mouvements
      (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_boutique_id, v_ligne.variante_id, v_ligne.quantite, v_stock, v_motif, p_commande_id,
            'Commande ' || v_commande.numero || ' — ' || v_commande.statut::text, private.auteur());
    perform private.servir_precommandes(p_boutique_id, v_ligne.variante_id);
  end loop;

  update public.commandes set stock_reintegre = true, en_attente_arrivage = false
   where boutique_id = p_boutique_id and id = p_commande_id;
end;
$$;
revoke execute on function private.rendre_stock_commande(uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.reintegre_stock_commande()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.statut not in ('refusee', 'annulee') then return new; end if;
  if old.statut in ('refusee', 'annulee') then return new; end if;
  if new.stock_reintegre then return new; end if;
  -- Un colis refusé encore chez le livreur : le stock attend « Colis revenu » (réglage).
  if new.statut = 'refusee' and new.mode_livraison <> 'retrait'
     and coalesce((private.reglage(new.boutique_id, 'stock.retour_au_colis_revenu') #>> '{}')::boolean, false) then
    return new;
  end if;
  perform private.rendre_stock_commande(new.boutique_id, new.id);
  return new;
end;
$function$;

-- « Colis revenu » : la commande refusée est de retour à l'entrepôt, ses pièces reviennent.
create function public.gestion_colis_revenu(p_boutique_id uuid, p_numero text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande public.commandes;
begin
  v_commande := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', 'refusee');
  if v_commande.stock_reintegre then
    raise exception 'Le stock de cette commande est déjà revenu' using errcode = 'check_violation', hint = 'change';
  end if;
  perform private.rendre_stock_commande(p_boutique_id, v_commande.id);
end;
$$;
revoke execute on function public.gestion_colis_revenu(uuid, text) from public, anon;
grant  execute on function public.gestion_colis_revenu(uuid, text) to authenticated, service_role;
