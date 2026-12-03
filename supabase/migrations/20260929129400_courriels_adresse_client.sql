-- =====================================================================
-- Les e-mails de suivi trouvent l'adresse d'un client connecté par SMS
-- (revue de Luna, document 2, V2). La file ne lisait que l'adresse de
-- connexion : vide pour un compte créé par son numéro — presque tous en
-- Tunisie —, l'e-mail partait « sans adresse » alors que le client avait
-- donné la sienne dans « Mes informations ». Le reste de la fonction est
-- inchangé (20260929122800_equipe_annulation).
-- =====================================================================

create or replace function public.courriels_commandes_file(p_boutique_id uuid default null, p_limite integer default 10)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_e      public.courriels_commandes;
  v_c      public.commandes;
  v_a      text[];
  v_sortie jsonb := '[]'::jsonb;
begin
  for v_e in
    select * from public.courriels_commandes e
     where e.etat = 'a_envoyer' and e.prochain_essai <= now()
       and (p_boutique_id is null or e.boutique_id = p_boutique_id)
     order by e.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
    select * into v_c from public.commandes c where c.id = v_e.commande_id;
    if v_e.evenement in ('equipe', 'equipe_annulee') then
      select array_agg(distinct u.email) into v_a
        from plateforme.membres m join auth.users u on u.id = m.user_id
       where m.boutique_id = v_e.boutique_id and m.actif and m.role in ('proprietaire', 'admin') and u.email is not null;
    else
      -- L'adresse du compte (vérifiée par un code) ; à défaut — un client
      -- connecté par SMS n'en a pas —, celle qu'il a donnée dans « Mes
      -- informations » (« pour recevoir le suivi de vos commandes ») ; puis
      -- celle de la commande (notée par l'équipe, ou donnée au tunnel).
      -- Revue de Luna (V2) : la file ne lisait que la première.
      select array_remove(array[coalesce(
               (select nullif(btrim(u.email), '') from public.clients cl join auth.users u on u.id = cl.user_id where cl.id = v_c.client_id),
               (select nullif(btrim(cl.email), '') from public.clients cl where cl.id = v_c.client_id),
               nullif(btrim(v_c.contact_email), ''))], null) into v_a;
    end if;
    if coalesce(cardinality(v_a), 0) = 0 then
      update public.courriels_commandes set etat = 'sans_adresse', fait_le = now() where id = v_e.id;
      continue;
    end if;
    update public.courriels_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_e.id;
    v_sortie := v_sortie || jsonb_build_object(
      'id', v_e.id,
      'evenement', v_e.evenement,
      'a', to_jsonb(v_a),
      'boutique', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom) from plateforme.boutiques b where b.id = v_e.boutique_id),
      'commande', jsonb_build_object(
        'numero', v_c.numero, 'statut', v_c.statut, 'origine', v_c.origine, 'mode_paiement', v_c.mode_paiement,
        'mode_livraison', v_c.mode_livraison, 'contact_nom', v_c.contact_nom, 'contact_telephone', v_c.contact_telephone,
        'livraison', jsonb_build_object('ligne1', v_c.livraison_ligne1, 'ligne2', v_c.livraison_ligne2, 'ville', v_c.livraison_ville,
                                        'gouvernorat', coalesce((select g.nom_fr from public.gouvernorats g where g.code = v_c.livraison_gouvernorat), v_c.livraison_gouvernorat),
                                        'code_postal', v_c.livraison_code_postal),
        'sous_total_millimes', v_c.sous_total_millimes, 'frais_livraison_millimes', v_c.frais_livraison_millimes,
        'remise_millimes', v_c.remise_millimes, 'total_millimes', v_c.total_millimes, 'code_promo', v_c.code_promo,
        'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi, 'motif_annulation', v_c.motif_annulation,
        'cree_le', v_c.created_at),
      'lignes', coalesce((
        select jsonb_agg(jsonb_build_object('nom', l.produit_nom, 'detail', l.variante_libelle, 'quantite', l.quantite,
                                            'total_millimes', l.total_ligne_millimes, 'lot', l.lot_nom, 'precommande', l.precommande)
                         order by l.created_at, l.id)
          from public.commande_lignes l where l.commande_id = v_c.id), '[]'::jsonb));
  end loop;
  return v_sortie;
end;
$$;

