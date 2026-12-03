-- =====================================================================
-- SkanEcom · l'avoir du retour client (revue de Luna, doc. 6, S2, 03/12)
-- =====================================================================
-- Un client rapporte une pièce d'une commande livrée et facturée, et on lui
-- rend de l'argent (espèces, virement, ou un avoir) : le tableau de bord le
-- déduisait déjà du livré, mais SkanFact gardait la facture entière — la TVA
-- déclarée sur une vente qui n'existe plus. Le retour part maintenant chez
-- SkanFact en avoir (B4) : les pièces rendues, à leur prix facturé, et
-- l'argent rendu. Un échange, ou rien de rendu : pas d'avoir.
--   · commande_retours.remboursement_id : les pièces d'un même retour ;
--   · skanfact_envois.remboursement_id : l'avoir que ce retour envoie ;
--   · skanfact_file rend, pour cet envoi, le montant, le mode et les pièces.
-- =====================================================================

alter table public.commande_retours add column remboursement_id uuid;
alter table public.commande_retours
  add constraint commande_retours_remboursement_fk foreign key (boutique_id, remboursement_id)
  references public.commande_remboursements (boutique_id, id) on delete cascade;
create index commande_retours_remboursement on public.commande_retours (boutique_id, remboursement_id) where remboursement_id is not null;

alter table public.skanfact_envois add column remboursement_id uuid;
alter table public.skanfact_envois
  add constraint skanfact_envois_remboursement_fk foreign key (boutique_id, remboursement_id)
  references public.commande_remboursements (boutique_id, id) on delete cascade;

create or replace function public.gestion_retour_client(
  p_boutique_id uuid, p_numero text, p_lignes jsonb, p_raison text, p_note text default null,
  p_rembourse_millimes bigint default 0, p_mode text default 'aucun'
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_c        public.commandes;
  e          jsonb;
  v_l        public.commande_lignes;
  v_q        integer;
  v_deja     integer;
  v_remettre boolean;
  v_stock    integer;
  v_pieces   integer := 0;
  v_remises  integer := 0;
  v_rendu    bigint := coalesce(p_rembourse_millimes, 0);
  v_mode     text := coalesce(nullif(btrim(p_mode), ''), case when coalesce(p_rembourse_millimes, 0) > 0 then null else 'aucun' end);
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_remb     uuid;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur}', 'livree');
  if p_raison is null or p_raison not in ('taille', 'defaut', 'erreur', 'avis', 'autre') then
    raise exception 'Dites pourquoi la pièce revient' using errcode = 'check_violation', hint = 'raison';
  end if;
  if length(coalesce(v_note, '')) > 300 then
    raise exception 'Note trop longue' using errcode = 'check_violation', hint = 'note';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;
  -- Ce qui est rendu : un montant pour les espèces, le virement, l'avoir ; rien pour un échange.
  if v_mode is null or v_mode not in ('especes', 'virement', 'avoir', 'echange', 'aucun') then
    raise exception 'Dites comment le client est remboursé' using errcode = 'check_violation', hint = 'mode';
  end if;
  if v_rendu < 0 then
    raise exception 'Le montant rendu est invalide' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_mode in ('especes', 'virement', 'avoir') and v_rendu = 0 then
    raise exception 'Indiquez le montant rendu au client' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_mode in ('echange', 'aucun') then v_rendu := 0; end if;
  if v_rendu > v_c.total_millimes - v_c.rembourse_millimes then
    raise exception 'On ne rend pas plus que la commande : % TND au plus',
      to_char((v_c.total_millimes - v_c.rembourse_millimes) / 1000.0, 'FM999999990.000')
      using errcode = 'check_violation', hint = 'montant';
  end if;

  -- Ce qui est rendu, d'abord : les pièces de ce retour s'y rattachent (l'avoir SkanFact les reprend).
  insert into public.commande_remboursements (boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_mode, private.auteur())
  returning id into v_remb;

  for e in select x from jsonb_array_elements(p_lignes) x loop
    v_q := (e ->> 'quantite')::integer;
    if v_q is null or v_q <= 0 then continue; end if;
    select * into v_l from public.commande_lignes l
     where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.id = (e ->> 'ligne_id')::uuid for update;
    if not found then
      raise exception 'Cette ligne n''est pas dans la commande' using errcode = 'no_data_found', hint = 'ligne';
    end if;
    select coalesce(sum(rt.quantite), 0) into v_deja from public.commande_retours rt where rt.boutique_id = p_boutique_id and rt.ligne_id = v_l.id;
    if v_q > v_l.quantite - v_deja then
      raise exception '« % » : % pièce(s) au plus peu(ven)t encore revenir', v_l.produit_nom, v_l.quantite - v_deja
        using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_remettre := coalesce((e ->> 'remettre')::boolean, false) and v_l.variante_id is not null;

    insert into public.commande_retours (boutique_id, commande_id, ligne_id, variante_id, quantite, remis_en_stock, raison, note, auteur_id, remboursement_id)
    values (p_boutique_id, v_c.id, v_l.id, v_l.variante_id, v_q, v_remettre, p_raison, v_note, private.auteur(), v_remb);
    v_pieces := v_pieces + v_q;

    if v_remettre then
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_q
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_q, v_stock, 'retour_client', v_c.id,
              'Commande ' || v_c.numero || ' — retour du client' || coalesce(' : ' || v_note, ''), private.auteur());
      perform private.servir_precommandes(p_boutique_id, v_l.variante_id);
      v_remises := v_remises + v_q;
    end if;
  end loop;

  if v_pieces = 0 then
    raise exception 'Aucune pièce choisie' using errcode = 'check_violation', hint = 'lignes';
  end if;

  -- Ce qui est rendu : déduit du livré de la commande.
  if v_rendu > 0 then
    update public.commandes set rembourse_millimes = rembourse_millimes + v_rendu
     where boutique_id = p_boutique_id and id = v_c.id;
  end if;

  -- L'avoir chez SkanFact (revue de Luna, doc. 6, S2) : de l'argent rendu sur une
  -- commande facturée part en avoir, les pièces rendues et le remboursement.
  -- Un échange, ou rien de rendu : la vente tient, pas d'avoir.
  if v_rendu > 0 and private.skanfact_actif(p_boutique_id)
     and exists (select 1 from public.skanfact_envois f
                   join plateforme.skanfact_connexions c on c.boutique_id = f.boutique_id and c.entreprise = f.entreprise
                  where f.boutique_id = p_boutique_id and f.commande_id = v_c.id and f.genre = 'facture' and f.etat <> 'annule') then
    perform private.skanfact_mettre(p_boutique_id, v_c.id, 'retour', 'retour-' || v_remb::text, null, 'Articles rapportés par le client');
    update public.skanfact_envois set remboursement_id = v_remb
     where boutique_id = p_boutique_id and commande_id = v_c.id and genre = 'retour' and cle = 'retour-' || v_remb::text;
  end if;

  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retour_client', v_c.numero, null,
    jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode));
  return jsonb_build_object('pieces', v_pieces, 'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode);
end;
$function$;

create or replace function public.skanfact_file(p_boutique_id uuid, p_numero text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'connexion', jsonb_build_object('entreprise', c.entreprise, 'cle_chiffree', c.cle_chiffree, 'tva_produits', c.tva_produits,
                                    'tva_livraison', c.tva_livraison),
    'jour', (now() at time zone 'Africa/Tunis')::date,
    'envois', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'genre', e.genre, 'cle', e.cle, 'corps', e.corps, 'essais', e.essais, 'motif', e.motif,
        'facture', (select jsonb_build_object('etat', f.etat, 'corps', f.corps) from public.skanfact_envois f
                     where f.boutique_id = e.boutique_id and f.commande_id = e.commande_id and f.genre = 'facture' and f.etat <> 'annule'),
        -- Un paiement à part (B3) : la facture ne le porte pas.
        'paiement_a_part', exists (select 1 from public.skanfact_envois p where p.boutique_id = e.boutique_id and p.commande_id = e.commande_id
                                    and p.genre = 'paiement' and p.etat <> 'annule'),
        'commande', jsonb_build_object(
          'id', k.id, 'numero', k.numero, 'statut', k.statut, 'mode_paiement', k.mode_paiement, 'statut_paiement', k.statut_paiement,
          'client_id', k.client_id, 'nom', k.contact_nom, 'telephone', k.contact_telephone, 'email', k.contact_email,
          'adresse', case when k.facturation -> 'adresse' is not null and jsonb_typeof(k.facturation -> 'adresse') = 'object'
                       then concat_ws(', ', k.facturation #>> '{adresse,ligne1}', k.facturation #>> '{adresse,code_postal}', k.facturation #>> '{adresse,ville}')
                       else concat_ws(', ', k.livraison_ligne1, k.livraison_ligne2, k.livraison_code_postal, k.livraison_ville, k.livraison_gouvernorat) end,
          'matricule', coalesce(k.facturation ->> 'matricule_fiscal',
                                (select cp.matricule_fiscal from public.comptes_pro cp
                                  where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'raison_sociale', coalesce(k.facturation ->> 'raison_sociale',
                                     (select cp.raison_sociale from public.comptes_pro cp
                                       where cp.boutique_id = k.boutique_id and cp.client_id = k.client_id and cp.statut = 'valide')),
          'frais', k.frais_livraison_millimes, 'remise', k.remise_millimes, 'total', k.total_millimes),
        'lignes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'designation', concat_ws(' — ', l.produit_nom, nullif(btrim(l.variante_libelle), '')),
                                                                'code', nullif(btrim(l.sku), ''), 'quantite', l.quantite,
                                                                'prix', l.prix_unitaire_millimes, 'total', l.total_ligne_millimes)
                                              order by l.created_at, l.produit_nom, l.variante_libelle, l.id)
                              from public.commande_lignes l where l.boutique_id = k.boutique_id and l.commande_id = k.id), '[]'::jsonb),
        'sav_ligne', (select s.ligne_id from public.sav_demandes s where s.id = e.sav_id),
        -- Un retour du client après la livraison : ce qui a été rendu, et les pièces.
        'retour_client', (select jsonb_build_object('montant', r.montant_millimes, 'mode', r.mode,
                                   'lignes', coalesce((select jsonb_agg(jsonb_build_object('ligne_id', rt.ligne_id, 'quantite', rt.quantite) order by rt.created_at, rt.id)
                                                         from public.commande_retours rt
                                                        where rt.boutique_id = r.boutique_id and rt.remboursement_id = r.id), '[]'::jsonb))
                            from public.commande_remboursements r
                           where r.boutique_id = e.boutique_id and r.id = e.remboursement_id))
      order by e.cree_le, case e.genre when 'facture' then 0 when 'paiement' then 1 else 2 end, e.id)
      from public.skanfact_envois e join public.commandes k on k.boutique_id = e.boutique_id and k.id = e.commande_id
     where e.boutique_id = p_boutique_id and e.etat = 'a_envoyer' and e.entreprise = c.entreprise
       and e.prochain_essai <= now() and (p_numero is null or k.numero = p_numero)), '[]'::jsonb))
  from plateforme.skanfact_connexions c
  where c.boutique_id = p_boutique_id and c.etat = 'connectee' and c.tva_produits is not null and c.tva_livraison is not null
    and private.skanfact_actif(p_boutique_id);
$$;
