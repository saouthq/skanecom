-- =====================================================================
-- SkanEcom · Migration : SIMULER L'ACTIVITÉ D'UNE BOUTIQUE DE DÉMONSTRATION
-- =====================================================================
-- Une boutique de démonstration créée depuis la console naît vide : son
-- backoffice ne montre rien de ce qu'il sait faire. Un geste de la console
-- (« Simuler l'activité ») lui donne deux mois et demi de vie, tirées de son
-- propre catalogue :
--   · des clients (noms et numéros inventés), dont des habitués ;
--   · des commandes passées sur la vitrine, à toutes les étapes du cycle
--     selon leur âge : reçues aujourd'hui, à rappeler, confirmées, chez le
--     livreur, livrées et payées, refusées à la porte (motif tracé),
--     annulées ; l'historique daté comme s'il s'était déroulé ;
--   · soixante jours de visites de la vitrine (le réglage des statistiques
--     ouvert) et trois paniers laissés en route (la relance ouverte).
-- Aucun avis client : des témoignages inventés se liraient sur la vitrine.
--
-- RÉSERVÉ aux boutiques de démonstration, et à celles qui n'ont encore
-- aucune commande (le geste ne se rejoue pas par-dessus une vraie vie).
-- Le stock suit : les commandes réservent et déstockent comme en vrai.
-- =====================================================================

create function private.simuler_activite(p_boutique_id uuid, p_jours integer default 75)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_demo     boolean;
  v_prefixe  text;
  aujourd    date := (now() at time zone 'Africa/Tunis')::date;
  noms constant text[] := array[
    'Mohamed Ali Trabelsi', 'Nadia Belhaj', 'Walid Ferchichi', 'Amira Chaabane', 'Youssef Hamdi', 'Ines Gharbi',
    'Karim Jlassi', 'Sarra Ben Youssef', 'Hela Mansour', 'Anis Bouazizi', 'Rim Khelifi', 'Sami Dridi',
    'Leila Mejri', 'Hatem Saidi', 'Mariem Ayari', 'Bilel Riahi', 'Olfa Hammami', 'Nizar Ben Salah',
    'Asma Zouari', 'Fares Chebbi', 'Wiem Karoui', 'Mehdi Toumi', 'Salma Jebali', 'Aymen Sassi',
    'Rania Kefi', 'Oussama Laabidi', 'Emna Ghanmi', 'Skander Ouni', 'Nour Ben Ammar', 'Hamza Miled',
    'Yosra Baccouche', 'Tarek Haddad', 'Dorra Fakhfakh', 'Moez Ellouze', 'Ichraf Nasri', 'Zied Bouslama',
    'Chaima Selmi', 'Achraf Gharsallah', 'Meriem Daoud', 'Slim Khemiri'];
  rues constant text[] := array[
    'Rue de Marseille', 'Avenue Habib Bourguiba', 'Rue Ibn Khaldoun', 'Avenue de la République', 'Rue de Palestine',
    'Route de Gabès km 4', 'Cité Ennasr 2', 'Rue du Lac Léman', 'Avenue Taïeb Mhiri', 'Rue Mongi Slim',
    'Zone industrielle, lot', 'Route de Tunis km 6', 'Rue de Carthage', 'Avenue Farhat Hached', 'Cité El Khadra, bloc'];
  -- Où vivent les clients : Tunis et sa couronne d'abord, puis Sfax, Sousse, le Sahel, le Cap Bon.
  gouvs constant text[] := array['tunis', 'tunis', 'tunis', 'ariana', 'ariana', 'ben-arous', 'ben-arous', 'manouba',
    'sfax', 'sfax', 'sousse', 'sousse', 'monastir', 'nabeul', 'nabeul', 'bizerte', 'mahdia', 'kairouan', 'gabes', 'medenine'];
  villes constant jsonb := '{"tunis": "Tunis", "ariana": "Ariana", "ben-arous": "Ben Arous", "manouba": "La Manouba",
    "sfax": "Sfax", "sousse": "Sousse", "monastir": "Monastir", "nabeul": "Nabeul", "bizerte": "Bizerte",
    "mahdia": "Mahdia", "kairouan": "Kairouan", "gabes": "Gabès", "medenine": "Médenine"}';
  prefixes constant text[] := array['20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '50', '52', '53', '54', '55',
    '56', '58', '90', '92', '93', '94', '95', '96', '97', '98', '99'];
  annulations constant text[] := array['Commande passée deux fois', 'Le client a trouvé plus près de chez lui',
    'Le client s''est trompé de modèle', 'Délai trop long pour le client'];
  refus constant text[] := array['Absent au deuxième passage', 'Le client a changé d''avis à la livraison',
    'Montant non prévu par le client', 'Adresse introuvable, client injoignable'];
  clients    jsonb := '[]'::jsonb;
  d          integer;
  k          integer;
  n          integer;
  v_t0       timestamptz;
  v_age      interval;
  v_cible    text;
  v_tirage   double precision;
  v_client   jsonb;
  v_client_id uuid;
  v_gouv     text;
  v_lignes   jsonb;
  v_devis    jsonb;
  v_commande uuid;
  v_nb       integer := 0;
  v_creees   integer := 0;
  v_conf     interval;
  v_exp      interval;
  v_fin      interval;
  v_var      record;
begin
  select b.demonstration into v_demo from plateforme.boutiques b where b.id = p_boutique_id;
  if not found then
    raise exception 'Boutique introuvable' using errcode = 'no_data_found';
  end if;
  if not v_demo then
    raise exception 'Réservé aux boutiques de démonstration : une cliente garde sa vraie activité.' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id) then
    raise exception 'La boutique a déjà des commandes : l''activité ne se simule qu''une fois, sur une boutique neuve.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.variantes v join public.produits p on p.id = v.produit_id
                  where v.boutique_id = p_boutique_id and v.actif and p.publie and v.stock > 0 and v.prix_millimes > 0) then
    raise exception 'Aucun produit en vente : ajoutez d''abord le catalogue.' using errcode = 'check_violation';
  end if;
  p_jours := least(greatest(coalesce(p_jours, 75), 7), 90);

  -- Le même tirage pour la même boutique : la démonstration se rejoue à l'identique.
  perform setseed((('x' || substr(md5(p_boutique_id::text), 1, 8))::bit(32)::integer) / 2147483648.0);

  -- Les clients : quarante noms, un numéro chacun ; un sur quatre reviendra.
  for k in 1..array_length(noms, 1) loop
    v_gouv := gouvs[1 + floor(random() * array_length(gouvs, 1))::integer];
    clients := clients || jsonb_build_object(
      'nom', noms[k],
      'tel', '+216' || prefixes[1 + floor(random() * array_length(prefixes, 1))::integer] || lpad(floor(random() * 1000000)::text, 6, '0'),
      'gouv', v_gouv,
      'ville', villes ->> v_gouv,
      'adresse', (1 + floor(random() * 80))::integer || ' ' || rues[1 + floor(random() * array_length(rues, 1))::integer],
      'habitue', random() < 0.25);
  end loop;

  for d in reverse p_jours..0 loop
    -- Une boutique qui prend son élan, sans à-coup : une ou deux commandes par jour au début, deux ou trois à la fin.
    n := floor(random() * 2 + 0.6 + (p_jours - d)::numeric / p_jours * 1.4)::integer
         + case when extract(isodow from aujourd - d) = 6 then 1 else 0 end
         + case when d = 0 then 3 else 0 end;
    for k in 1..n loop
      v_t0 := ((aujourd - d) + make_interval(hours => 8 + floor(random() * 14)::integer, mins => floor(random() * 60)::integer))
              at time zone 'Africa/Tunis';
      -- Les dernières heures : trois commandes qui attendent leur appel, à toute heure du geste.
      if d = 0 and k <= 3 then
        v_t0 := now() - make_interval(mins => (array[25, 95, 190])[k]);
      end if;
      if v_t0 > now() - interval '12 minutes' then
        continue;
      end if;
      v_age := now() - v_t0;

      -- Le client : un habitué une fois sur trois, sinon n'importe qui.
      if random() < 0.33 then
        select c into v_client from jsonb_array_elements(clients) c where (c ->> 'habitue')::boolean order by random() limit 1;
      end if;
      if v_client is null then
        v_client := clients -> floor(random() * jsonb_array_length(clients))::integer;
      end if;

      -- Une à trois lignes, les petits prix plus souvent que les grosses machines.
      v_lignes := '[]'::jsonb;
      for v_var in
        select v.id, v.stock
          from public.variantes v join public.produits p on p.id = v.produit_id
         where v.boutique_id = p_boutique_id and v.actif and p.publie and v.stock > 0 and v.prix_millimes > 0
         order by random() * (1 + ln(1 + v.prix_millimes / 1000.0)) / (case when p.mis_en_avant then 3 else 1 end)
         limit (case when random() < 0.7 then 1 when random() < 0.7 then 2 else 3 end)
      loop
        v_lignes := v_lignes || jsonb_build_object('variante_id', v_var.id,
                                                   'quantite', case when v_var.stock > 3 and random() < 0.15 then 2 else 1 end);
      end loop;
      if jsonb_array_length(v_lignes) = 0 then
        continue;
      end if;

      v_devis := private.chiffre_commande(p_boutique_id, v_lignes, v_client ->> 'gouv', false);

      select c.id into v_client_id from public.clients c
       where c.boutique_id = p_boutique_id and c.telephone = v_client ->> 'tel' and c.user_id is null;
      if v_client_id is null then
        insert into public.clients (boutique_id, nom, telephone, created_at)
        values (p_boutique_id, v_client ->> 'nom', v_client ->> 'tel', v_t0) returning id into v_client_id;
      end if;

      insert into public.commandes (boutique_id, origine, client_id, contact_nom, contact_telephone,
                                    livraison_ligne1, livraison_ville, livraison_gouvernorat, livraison_zone_nom,
                                    sous_total_millimes, frais_livraison_millimes, total_millimes, created_at)
      values (p_boutique_id, 'vitrine', v_client_id, v_client ->> 'nom', v_client ->> 'tel',
              v_client ->> 'adresse', v_client ->> 'ville', v_client ->> 'gouv', v_devis -> 'zone' ->> 'nom_fr',
              (v_devis ->> 'sous_total_millimes')::bigint, (v_devis ->> 'frais_livraison_millimes')::bigint,
              (v_devis ->> 'total_millimes')::bigint, v_t0)
      returning id into v_commande;

      insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku,
                                          prix_unitaire_millimes, quantite, total_ligne_millimes, created_at)
      select p_boutique_id, v_commande, (l ->> 'variante_id')::uuid, l ->> 'produit_nom', l ->> 'variante_libelle', l ->> 'sku',
             (l ->> 'prix_unitaire_millimes')::bigint, (l ->> 'quantite')::integer, (l ->> 'total_ligne_millimes')::bigint, v_t0
        from jsonb_array_elements(v_devis -> 'lignes') l;

      -- L'étape atteinte, selon l'âge de la commande.
      v_tirage := random();
      v_cible := case
        when v_age < interval '2 hours' then 'recue'
        when v_age < interval '1 day' then case when v_tirage < 0.3 then 'recue' when v_tirage < 0.92 then 'confirmee' else 'annulee' end
        when v_age < interval '3 days' then case when v_tirage < 0.15 then 'confirmee' when v_tirage < 0.9 then 'expediee' else 'annulee' end
        when v_age < interval '4 days' then case when v_tirage < 0.6 then 'livree' when v_tirage < 0.92 then 'expediee' else 'refusee' end
        else case when v_tirage < 0.85 then 'livree' when v_tirage < 0.93 then 'refusee' else 'annulee' end
      end;
      v_conf := make_interval(mins => 20 + floor(random() * 200)::integer);
      v_exp  := v_conf + make_interval(hours => 14 + floor(random() * 10)::integer);
      v_fin  := v_exp + make_interval(hours => 22 + floor(random() * 30)::integer);

      if v_cible = 'recue' and v_age > interval '1 hour' and random() < 0.6 then
        insert into public.confirmations (boutique_id, commande_id, canal, resultat, note, created_at)
        values (p_boutique_id, v_commande, 'appel', 'injoignable', 'Messagerie, rappeler plus tard', v_t0 + interval '40 minutes');
      end if;
      if v_cible in ('confirmee', 'expediee', 'livree', 'refusee') then
        insert into public.confirmations (boutique_id, commande_id, canal, resultat, created_at)
        values (p_boutique_id, v_commande, (case when random() < 0.7 then 'appel' else 'whatsapp' end)::public.canal_confirmation, 'confirmee', v_t0 + v_conf);
        update public.commandes set statut = 'confirmee' where id = v_commande;
      end if;
      if v_cible in ('expediee', 'livree', 'refusee') then
        update public.commandes
           set statut = 'expediee',
               transporteur = case when random() < 0.6 then 'Aramex' else 'First Delivery' end,
               numero_suivi = 'TN' || (48000000 + floor(random() * 999999))::bigint
         where id = v_commande;
      end if;
      if v_cible = 'livree' then
        update public.commandes set statut = 'livree', statut_paiement = 'paye' where id = v_commande;
      elsif v_cible = 'refusee' then
        update public.commandes
           set statut = 'refusee', refus_origine = 'client', refus_commentaire = refus[1 + floor(random() * array_length(refus, 1))::integer]
         where id = v_commande;
      elsif v_cible = 'annulee' then
        update public.commandes set statut = 'annulee', motif_annulation = annulations[1 + floor(random() * array_length(annulations, 1))::integer]
         where id = v_commande;
      end if;

      -- L'historique, daté comme s'il s'était déroulé.
      update public.commande_evenements e
         set created_at = v_t0 + case e.statut_apres
               when 'recue' then interval '0' when 'confirmee' then v_conf when 'expediee' then v_exp
               when 'annulee' then least(v_conf + interval '1 hour', v_age - interval '5 minutes')
               else v_fin end
       where e.commande_id = v_commande;
      update public.commandes
         set confirmee_at = case when confirmee_at is not null then v_t0 + v_conf end,
             expediee_at  = case when expediee_at  is not null then v_t0 + v_exp end,
             livree_at    = case when livree_at    is not null then v_t0 + v_fin end,
             cloturee_at  = case when cloturee_at  is not null then v_t0 + case statut when 'annulee'
                                   then least(v_conf + interval '1 hour', v_age - interval '5 minutes') else v_fin end end,
             updated_at   = v_t0 + case statut when 'recue' then interval '0' when 'confirmee' then v_conf when 'expediee' then v_exp
                                   when 'annulee' then least(v_conf + interval '1 hour', v_age - interval '5 minutes') else v_fin end
       where id = v_commande;
      v_creees := v_creees + 1;
      v_client := null;
    end loop;
  end loop;

  -- Les visites de la vitrine : soixante jours, jusqu'à hier, surtout sur téléphone.
  insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, 'vitrine.statistiques', 'true')
  on conflict (boutique_id, cle) do update set valeur = 'true';
  if not exists (select 1 from public.vitrine_visites w where w.boutique_id = p_boutique_id) then
    insert into public.vitrine_visites (boutique_id, jour, empreinte, entree, source, appareil, pages)
    select p_boutique_id, aujourd - j.d,
           decode(md5(p_boutique_id::text || j.d || '-' || i), 'hex'),
           case when r1 < 0.45 then '/' else coalesce((select '/produit/' || p.slug from public.produits p
                                                        where p.boutique_id = p_boutique_id and p.publie
                                                        order by p.mis_en_avant desc, md5(p.slug || j.d || i) limit 1), '/') end,
           case when r2 < 0.30 then null when r2 < 0.55 then 'facebook.com' when r2 < 0.75 then 'google.com'
                when r2 < 0.90 then 'instagram.com' else 'tiktok.com' end,
           case when r3 < 0.72 then 'telephone' when r3 < 0.95 then 'ordinateur' else 'tablette' end,
           1 + floor(r1 * r3 * 7)::integer
      from generate_series(1, 60) j(d)
     cross join lateral generate_series(1, 25 + (60 - j.d) + case when extract(isodow from aujourd - j.d) in (6, 7) then 15 else 0 end) i
     cross join lateral (select random() r1, random() r2, random() r3) r;
  end if;

  -- Trois paniers laissés en route (il y a trois heures, hier, il y a quatre jours, relancé).
  insert into public.reglages (boutique_id, cle, valeur) values (p_boutique_id, 'commande.relance_paniers', 'true')
  on conflict (boutique_id, cle) do update set valeur = 'true';
  insert into public.paniers_suivis (boutique_id, telephone, lignes, sous_total_millimes, articles, created_at, updated_at, relance_le)
  select p_boutique_id, x.tel, jsonb_build_array(jsonb_build_object('variante_id', v.id, 'quantite', 1)), v.prix_millimes, 1,
         now() - x.il_y_a - interval '10 minutes', now() - x.il_y_a, case when x.relance then now() - x.il_y_a + interval '20 hours' end
    from (values (1, interval '3 hours', false), (2, interval '26 hours', false), (3, interval '4 days', true)) as x0(rang, il_y_a, relance)
   cross join lateral (select x0.il_y_a, x0.relance,
                              '+216' || prefixes[1 + floor(random() * array_length(prefixes, 1))::integer]
                                     || lpad(floor(random() * 1000000)::text, 6, '0') as tel) x
   cross join lateral (select v.id, v.prix_millimes from public.variantes v join public.produits p on p.id = v.produit_id
                        where v.boutique_id = p_boutique_id and v.actif and p.publie and v.stock > 0
                        order by md5(v.id::text || x0.rang) limit 1) v
   where not exists (select 1 from public.paniers_suivis y where y.boutique_id = p_boutique_id);

  select count(*) into v_nb from public.clients c where c.boutique_id = p_boutique_id;
  return jsonb_build_object('commandes', v_creees, 'clients', v_nb, 'jours', p_jours);
end;
$$;

revoke execute on function private.simuler_activite(uuid, integer) from public, anon, authenticated;

comment on function private.simuler_activite(uuid, integer) is
  'Quelques semaines d''activité inventée (clients, commandes à toutes les étapes, visites, paniers) pour une boutique de DÉMONSTRATION sans commande. Aucun avis.';

-- Le geste de la console : un administrateur, une boutique de démonstration.
create function public.console_simuler_activite(p_acteur uuid, p_boutique_id uuid, p_jours integer default 75)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  perform private.console_exige_admin(p_acteur);
  v_resultat := private.simuler_activite(p_boutique_id, p_jours);
  perform private.console_trace(p_acteur, p_boutique_id, 'boutique.activite_simulee',
    (v_resultat ->> 'commandes') || ' commandes', null, v_resultat);
  return v_resultat;
end;
$$;

revoke execute on function public.console_simuler_activite(uuid, uuid, integer) from public, anon, authenticated;
grant  execute on function public.console_simuler_activite(uuid, uuid, integer) to service_role;
