-- =====================================================================
-- SkanEcom · le client corrige sa commande tant qu'elle n'est pas confirmée
-- (testeurs du 23/12 : N006, N007)
-- =====================================================================
-- Hichem a mis son téléphone à la place de son nom et « Sfax » pour toute
-- adresse. Il corrige son compte (« C'est enregistré ») : la commande, elle,
-- garde la mauvaise adresse, et rien ne le lui dit. La boutique l'aurait
-- appelé pour l'apprendre — ou aurait expédié.
--
-- Tant que la boutique n'a pas confirmé (reçue, ou à arbitrer), le client
-- corrige donc lui-même le nom et l'adresse de SA commande :
--   · depuis « Mes commandes » (public.corriger_ma_commande, son compte) ;
--   · depuis le suivi sans compte (public.corriger_commande_suivie, par le
--     serveur seul), avec le numéro et le téléphone, les mêmes essais comptés
--     que suivre_commande. L'adresse du moment n'y est jamais montrée.
-- Le même gouvernorat : les frais ne bougent pas. Un autre : ils sont
-- recalculés, et rien n'est écrit tant que le client n'a pas accepté le
-- nouveau total. Payée en ligne ou au prix d'un devis, elle ne change pas de
-- montant toute seule : la boutique s'en charge.
--
-- L'équipe le voit : dans l'historique de la commande (l'avant et l'après), et
-- par e-mail si elle reçoit ceux des commandes (commande.courriel_equipe). Le
-- carnet d'adresses du client, qui gardait la mauvaise, est corrigé avec.
--
-- Un réglage (commande.correction_client), allumé d'origine : une boutique
-- qui préfère tout entendre au téléphone l'éteint.
-- =====================================================================

insert into plateforme.reglages_catalogue
  (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.correction_client', 'booleen', null, 'true', 'commande', null, true,
     'Correction par le client',
     'Oui = tant qu''elle n''est pas confirmée, le client corrige le nom et l''adresse de sa commande, depuis « Mes commandes » ou « Suivre ma commande » ; les frais suivent le gouvernorat, et l''historique garde l''avant. Non = il vous le dit au téléphone.', 13);

-- ---------------------------------------------------------------------
-- 1. Peut-il la corriger ? (null : oui ; sinon, pourquoi)
-- ---------------------------------------------------------------------
create function private.commande_incorrigeable(p_c public.commandes)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not coalesce((private.reglage(p_c.boutique_id, 'commande.correction_client') #>> '{}')::boolean, true) then 'reglage'
    when p_c.statut not in ('recue', 'a_arbitrer') or p_c.sur_place then 'confirmee'
    when exists (select 1 from public.skanfact_envois s where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id
                  and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then 'facturee'
  end;
$$;
comment on function private.commande_incorrigeable(public.commandes) is
  'Pourquoi le client ne peut plus corriger cette commande lui-même (réglage éteint, déjà confirmée, facturée) ; null s''il le peut.';
revoke execute on function private.commande_incorrigeable(public.commandes) from public, anon, authenticated, service_role;

create function private.montant_lisible(p_millimes bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select private.nombre_lisible(p_millimes / 1000) || ',' || lpad((abs(p_millimes) % 1000)::text, 3, '0') || ' TND';
$$;
comment on function private.montant_lisible(bigint) is 'Un montant en millimes, écrit pour être lu : « 1 196,000 TND ».';
revoke execute on function private.montant_lisible(bigint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. La correction (la ligne est verrouillée par l'appelant)
-- ---------------------------------------------------------------------
create function private.corrige_commande(p_c public.commandes, p_champs jsonb, p_simuler boolean, p_total_attendu bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_raison  text := private.commande_incorrigeable(p_c);
  v_nom     text := coalesce(nullif(btrim(coalesce(p_champs ->> 'nom', '')), ''), p_c.contact_nom);
  v_ligne1  text := nullif(btrim(coalesce(p_champs ->> 'ligne1', '')), '');
  v_ligne2  text := nullif(btrim(coalesce(p_champs ->> 'ligne2', '')), '');
  v_ville   text := nullif(btrim(coalesce(p_champs ->> 'ville', '')), '');
  v_gouv    text := nullif(btrim(coalesce(p_champs ->> 'gouvernorat', '')), '');
  v_cp      text := nullif(btrim(coalesce(p_champs ->> 'code_postal', '')), '');
  v_adresse boolean;
  v_frais   bigint := p_c.frais_livraison_millimes;
  v_zone    text := p_c.livraison_zone_nom;
  v_total   bigint;
  v_base    bigint;
  v_poids   integer;
  v_avant   text;
  v_apres   text;
begin
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  if char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;

  -- À retirer au magasin : le nom seul. Aucun champ d'adresse rempli : le nom seul aussi.
  v_adresse := p_c.mode_livraison = 'domicile' and coalesce(v_ligne1, v_ligne2, v_ville, v_gouv, v_cp) is not null;
  if v_adresse then
    if v_ligne1 is null or char_length(v_ligne1) not between 3 and 200 or char_length(coalesce(v_ligne2, '')) > 200 then
      return jsonb_build_object('ok', false, 'raison', 'ligne1');
    end if;
    if v_ville is null or char_length(v_ville) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'ville'); end if;
    if v_gouv is null or not exists (select 1 from public.gouvernorats g where g.code = v_gouv and g.actif) then
      return jsonb_build_object('ok', false, 'raison', 'gouvernorat');
    end if;
    if v_cp is not null and v_cp !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'raison', 'code_postal'); end if;

    -- Un autre gouvernorat : les frais de la vitrine pour cette commande (son montant, son poids). Une
    -- livraison offerte par un code le reste ; offerte par le seuil ou par la zone, elle se rejuge.
    if v_gouv is distinct from p_c.livraison_gouvernorat then
      if exists (select 1 from public.codes_promo cp where cp.boutique_id = p_c.boutique_id and cp.id = p_c.code_promo_id and cp.type = 'livraison') then
        v_frais := 0;
      else
        v_base := p_c.sous_total_millimes
                  - case when coalesce((private.reglage(p_c.boutique_id, 'livraison.seuil_apres_remise') #>> '{}')::boolean, false)
                         then p_c.remise_millimes else 0 end;
        select coalesce(sum(coalesce(v.poids_grammes, 0) * l.quantite), 0)::integer into v_poids
          from public.commande_lignes l
          join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
         where l.boutique_id = p_c.boutique_id and l.commande_id = p_c.id;
        v_frais := public.frais_livraison_millimes(p_c.boutique_id, v_gouv, v_base, v_poids);
      end if;
      if v_frais is null then return jsonb_build_object('ok', false, 'raison', 'hors_zone'); end if;
      select coalesce(z.nom_fr, z.nom_ar) into v_zone
        from public.zones_gouvernorats zg
        join public.zones_livraison z on z.boutique_id = zg.boutique_id and z.id = zg.zone_id and z.actif
       where zg.boutique_id = p_c.boutique_id and zg.gouvernorat_code = v_gouv;
      -- Payée en ligne, ou au prix d'un devis : son montant ne change pas sans la boutique.
      if v_frais <> p_c.frais_livraison_millimes then
        if p_c.mode_paiement <> 'cod' or p_c.statut_paiement = 'paye' then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
        if exists (select 1 from public.devis d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id) then
          return jsonb_build_object('ok', false, 'raison', 'devis');
        end if;
      end if;
    end if;
  else
    v_ligne1 := p_c.livraison_ligne1; v_ligne2 := p_c.livraison_ligne2; v_ville := p_c.livraison_ville;
    v_gouv := p_c.livraison_gouvernorat; v_cp := p_c.livraison_code_postal;
  end if;
  v_total := p_c.sous_total_millimes + v_frais - p_c.remise_millimes;

  if (v_nom, v_ligne1, v_ligne2, v_ville, v_gouv, v_cp)
     is not distinct from (p_c.contact_nom, p_c.livraison_ligne1, p_c.livraison_ligne2, p_c.livraison_ville, p_c.livraison_gouvernorat, p_c.livraison_code_postal) then
    return jsonb_build_object('ok', true, 'enregistree', true, 'inchangee', true, 'total_millimes', p_c.total_millimes);
  end if;

  if p_simuler or p_total_attendu is distinct from v_total then
    return jsonb_build_object('ok', true, 'enregistree', false,
      'frais_avant_millimes', p_c.frais_livraison_millimes, 'frais_livraison_millimes', v_frais,
      'total_avant_millimes', p_c.total_millimes, 'total_millimes', v_total);
  end if;

  v_avant := concat_ws(', ', p_c.contact_nom, p_c.livraison_ligne1, p_c.livraison_ligne2,
                       nullif(concat_ws(' ', p_c.livraison_code_postal, p_c.livraison_ville), ''),
                       (select g.nom_fr from public.gouvernorats g where g.code = p_c.livraison_gouvernorat));
  v_apres := concat_ws(', ', v_nom, v_ligne1, v_ligne2, nullif(concat_ws(' ', v_cp, v_ville), ''),
                       (select g.nom_fr from public.gouvernorats g where g.code = v_gouv));

  update public.commandes
     set contact_nom = v_nom, livraison_ligne1 = v_ligne1, livraison_ligne2 = v_ligne2, livraison_ville = v_ville,
         livraison_gouvernorat = v_gouv, livraison_code_postal = v_cp, livraison_zone_nom = v_zone,
         frais_livraison_millimes = v_frais, total_millimes = v_total
   where boutique_id = p_c.boutique_id and id = p_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_c.boutique_id, p_c.id, p_c.statut, p_c.statut,
          'Corrigée par le client : ' || v_avant || ' → ' || v_apres
          || case when v_total <> p_c.total_millimes
                  then ' (total ' || private.montant_lisible(p_c.total_millimes) || ' → ' || private.montant_lisible(v_total) || ')' else '' end, null);
  -- L'équipe, prévenue comme d'une nouvelle commande ; corrigée deux fois, elle l'est deux fois.
  if coalesce((private.reglage(p_c.boutique_id, 'commande.courriel_equipe') #>> '{}')::boolean, false) then
    insert into public.courriels_commandes (boutique_id, commande_id, evenement)
    values (p_c.boutique_id, p_c.id, 'equipe_corrigee')
    on conflict (commande_id, evenement) do update set etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null;
  end if;
  return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes', v_total, 'frais_livraison_millimes', v_frais);
end;
$$;
comment on function private.corrige_commande(public.commandes, jsonb, boolean, bigint) is
  'Le nom et l''adresse d''une commande pas encore confirmée, corrigés par le client : les frais suivent le gouvernorat ; rien n''est écrit en simulation, ni si le total a changé sans qu''il l''ait accepté.';
revoke execute on function private.corrige_commande(public.commandes, jsonb, boolean, bigint) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Depuis son compte
-- ---------------------------------------------------------------------
create function public.corriger_ma_commande(p_boutique_id uuid, p_numero text, p_champs jsonb, p_simuler boolean default true, p_total_attendu bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c   public.commandes;
  v_ap  public.commandes;
  v_res jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  v_res := private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb), p_simuler, p_total_attendu);
  if coalesce((v_res ->> 'enregistree')::boolean, false) and not coalesce((v_res ->> 'inchangee')::boolean, false) then
    select * into v_ap from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_c.id;
    -- Le carnet gardait l'adresse fausse, que la prochaine commande aurait reprise ; le nom du compte aussi.
    update public.adresses a
       set nom_destinataire = v_ap.contact_nom, ligne1 = v_ap.livraison_ligne1, ligne2 = v_ap.livraison_ligne2,
           ville = v_ap.livraison_ville, gouvernorat_code = v_ap.livraison_gouvernorat, code_postal = v_ap.livraison_code_postal
     where v_c.mode_livraison = 'domicile' and a.boutique_id = p_boutique_id and a.client_id = v_c.client_id
       and a.nom_destinataire = v_c.contact_nom and a.ligne1 = v_c.livraison_ligne1 and a.ville = v_c.livraison_ville
       and a.gouvernorat_code = v_c.livraison_gouvernorat
       and char_length(v_ap.livraison_ligne1) <= 160;
    update public.clients cl set nom = v_ap.contact_nom
     where cl.boutique_id = p_boutique_id and cl.id = v_c.client_id and cl.nom = v_c.contact_nom;
  end if;
  return v_res;
end;
$$;
comment on function public.corriger_ma_commande(uuid, text, jsonb, boolean, bigint) is
  'Le client connecté corrige le nom et l''adresse de sa commande tant qu''elle n''est pas confirmée (réglage commande.correction_client). p_simuler : le nouveau total, rien n''est écrit.';
revoke execute on function public.corriger_ma_commande(uuid, text, jsonb, boolean, bigint) from public, anon;
grant  execute on function public.corriger_ma_commande(uuid, text, jsonb, boolean, bigint) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Depuis le suivi sans compte (le serveur seul)
-- ---------------------------------------------------------------------
create function public.corriger_commande_suivie(p_boutique_id uuid, p_numero text, p_telephone text, p_champs jsonb,
                                                p_simuler boolean default true, p_total_attendu bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Le même contrôle que le suivi, ses essais manqués compris (il lève « essais » au-delà).
  v_suivie jsonb := public.suivre_commande(p_boutique_id, p_numero, p_telephone);
  v_c      public.commandes;
begin
  if v_suivie is null then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select * into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = v_suivie ->> 'numero' for update;
  return private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb), p_simuler, p_total_attendu);
end;
$$;
comment on function public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint) is
  'La même correction, sans compte : le numéro de la commande et le téléphone qui l''a passée. Réservée au serveur de la vitrine.';
revoke execute on function public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint) from public, anon, authenticated;
grant  execute on function public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint) to service_role;

-- ---------------------------------------------------------------------
-- 5. Ce que le client lit de sa commande : elle se corrige encore, et, dans son compte, ce qu'elle porte
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.commande_pour_acheteur(p_boutique_id uuid, p_commande_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'numero',         c.numero,
    'statut',         c.statut,
    'cree_le',        c.created_at,
    'mode_livraison', c.mode_livraison,
    'ville',          case when c.mode_livraison = 'domicile' then c.livraison_ville end,
    'gouvernorat',    case when c.mode_livraison = 'domicile' then coalesce(g.nom_fr, c.livraison_gouvernorat) end,
    'magasin',        case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end,
    'total_millimes', c.total_millimes,
    'payee_en_ligne', c.mode_paiement = 'konnect' and c.statut_paiement = 'paye',
    'transporteur',   c.transporteur,
    'numero_suivi',   c.numero_suivi,
    'expediee_le',    c.expediee_at,
    'livree_le',      c.livree_at,
    -- Vendue au comptoir : pas une vente à distance (pas de rétractation à dire).
    'sur_place',      c.sur_place,
    -- Une rétractation demandée depuis le compte : le client voit qu'elle est partie, et traitée.
    'retractation_demandee_le', c.retractation_demandee_le,
    'retractation_traitee_le',  c.retractation_traitee_le,
    'refus_origine',  case when c.statut = 'refusee' then c.refus_origine::text end,
    -- Pas encore confirmée : il peut en corriger le nom et l'adresse (…_corriger_commande).
    'corrigeable',    private.commande_incorrigeable(c) is null,
    'arrivage_prevu', case when c.en_attente_arrivage then (select max(a.date_prevue) from public.commande_lignes l2
                         join public.arrivages a on a.boutique_id = l2.boutique_id and a.id = l2.precommande_arrivage_id
                        where l2.boutique_id = c.boutique_id and l2.commande_id = c.id
                          and l2.precommande and l2.precommande_servie_le is null) end,
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'produit_nom', l.produit_nom, 'variante_libelle', l.variante_libelle, 'quantite', l.quantite,
               'precommande', l.precommande and l.precommande_servie_le is null,
               'image', coalesce(v.image_chemin,
                 (select i.chemin from public.produit_images i
                   where i.boutique_id = v.boutique_id and i.produit_id = v.produit_id
                   order by (i.variante_id is not distinct from v.id) desc, i.position, i.created_at
                   limit 1)))
             order by l.created_at, l.produit_nom)
        from public.commande_lignes l
        left join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
       where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb))
  from public.commandes c
  left join public.gouvernorats g on g.code = c.livraison_gouvernorat
  where c.boutique_id = p_boutique_id and c.id = p_commande_id;
$function$

;

CREATE OR REPLACE FUNCTION public.mes_commandes(p_boutique_id uuid, p_limite integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(private.commande_pour_acheteur(x.boutique_id, x.id) || jsonb_build_object('adresse', x.adresse) order by x.created_at desc, x.numero desc), '[]'::jsonb)
  from (
    select c.boutique_id, c.id, c.created_at, c.numero,
           -- Dans son compte seulement : de quoi la relire, et la corriger. Le suivi par numéro ne la montre pas.
           jsonb_build_object('nom', c.contact_nom, 'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
                              'gouvernorat', c.livraison_gouvernorat, 'code_postal', c.livraison_code_postal) as adresse
    from public.commandes c
    join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
    where auth.uid() is not null
      and c.boutique_id = p_boutique_id
      and c.client_id in (select cl.id from public.clients cl
                           where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
    order by c.created_at desc, c.numero desc
    limit least(greatest(coalesce(p_limite, 20), 1), 50)
  ) x;
$function$

;

-- ---------------------------------------------------------------------
-- 6. L'e-mail à l'équipe
-- ---------------------------------------------------------------------
alter table public.courriels_commandes drop constraint if exists courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'equipe', 'equipe_annulee', 'equipe_corrigee'));

update plateforme.reglages_catalogue
   set description_fr = 'Oui = chaque commande passée sur la vitrine part par e-mail au propriétaire et aux administrateurs de la boutique, et chaque commande que le client annule ou corrige lui-même. Non = l''équipe la voit dans le backoffice.'
 where cle = 'commande.courriel_equipe';

CREATE OR REPLACE FUNCTION public.courriels_commandes_file(p_boutique_id uuid DEFAULT NULL::uuid, p_limite integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if v_e.evenement in ('equipe', 'equipe_annulee', 'equipe_corrigee') then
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
$function$

;
