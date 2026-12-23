-- =====================================================================
-- SkanEcom · la facture demandée se dit ; et tout ce qui suit la commande, vu d'un coup
-- (testeurs du 28/12 : clients N049, et N038, N039, N040, N047, N048)
-- =====================================================================
-- Bâtiplus a payé 495,500 TND, coché « Je veux une facture au nom d'une
-- société », donné son matricule. La commande est livrée ; le mot « facture »
-- n'est nulle part, ni dans son compte ni dans ses e-mails. À la boutique,
-- rien ne la réclame non plus.
--
-- SkanEcom ne garde pas le document : la facture vit dans SkanFact, ou sur le
-- carnet du commerçant. On n'invente donc pas de bouton « Télécharger » : on
-- dit où elle en est. Demandée ; faite, avec son numéro, quand SkanFact l'a
-- faite ; remise, quand la boutique le note (facture_remise_le). Et la
-- boutique voit celles qui restent à remettre.
--
-- Ici aussi, ce que lit le client de sa commande est rassemblé une fois
-- (private.commande_pour_acheteur : la facture, ce qui a changé, ce qu'il a
-- dit et ce qu'on lui a répondu, ses échanges), et ce que l'équipe a encore à
-- faire après l'expédition (gestion_suites, gestion_signes).
-- =====================================================================

alter table public.commandes
  add column facture_remise_le timestamptz,
  add column facture_remise_par uuid references auth.users (id) on delete set null;
comment on column public.commandes.facture_remise_le is 'La facture au nom d''une société a été remise au client (imprimée, envoyée) ; null : elle reste à remettre.';

-- ---------------------------------------------------------------------
-- 1. Où en est la facture
-- ---------------------------------------------------------------------
create function private.facture_pour_acheteur(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  -- Un échange sans écart n'en a pas : celle d'origine tient.
  select case when p_c.facturation is not null and p_c.statut not in ('annulee', 'refusee') and not (p_c.echange_de is not null and p_c.total_millimes = 0) then
    jsonb_build_object('societe', p_c.facturation ->> 'raison_sociale', 'remise_le', p_c.facture_remise_le,
      'numero', (select e.reponse #>> '{facture,numero}' from public.skanfact_envois e
                  where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.genre = 'facture' and e.etat = 'fait' limit 1)) end;
$$;
revoke execute on function private.facture_pour_acheteur(public.commandes) from public, anon, authenticated, service_role;

-- À remettre : la commande est partie ou remise depuis moins de soixante jours (celles d'avant, la boutique les a
-- réglées à sa façon : on ne les lui réclame pas).
create function private.facture_a_remettre(p_c public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_c.statut = 'livree' and p_c.facture_remise_le is null and p_c.livree_at > now() - interval '60 days' and private.facture_pour_acheteur(p_c) is not null;
$$;
revoke execute on function private.facture_a_remettre(public.commandes) from public, anon, authenticated, service_role;

create function public.gestion_facture_remise(p_boutique_id uuid, p_numero text, p_remise boolean default true)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur,comptable}', null);
  if v_c.facturation is null then
    raise exception 'Aucune facture au nom d''une société n''est demandée sur cette commande' using errcode = 'check_violation', hint = 'facturation';
  end if;
  -- Deux clics : la première date reste.
  if coalesce(p_remise, true) = (v_c.facture_remise_le is not null) then return; end if;
  update public.commandes set facture_remise_le = case when coalesce(p_remise, true) then now() end, facture_remise_par = case when coalesce(p_remise, true) then auth.uid() end
   where boutique_id = p_boutique_id and id = v_c.id;
  perform private.console_trace(auth.uid(), p_boutique_id, case when coalesce(p_remise, true) then 'commande.facture_remise' else 'commande.facture_a_remettre' end, v_c.numero, null, null);
end;
$$;
comment on function public.gestion_facture_remise(uuid, text, boolean) is 'Note que la facture au nom d''une société a été remise au client (il le lit sur sa commande), ou qu''elle reste à remettre.';
revoke execute on function public.gestion_facture_remise(uuid, text, boolean) from public, anon;
grant  execute on function public.gestion_facture_remise(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Ce qui reste à faire après la commande
-- ---------------------------------------------------------------------
-- Une ligne par sorte : combien, et la plus ancienne (là où mène la carte d'« Aujourd'hui »).
create function public.gestion_suites(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return (
    with miennes as (
      select c.* from public.commandes c where c.boutique_id = p_boutique_id and private.a_ma_portee(c.boutique_id, c.lieu_id)
    ), suites as (
      select d.genre as cle, c.numero, d.cree_le as le from public.commande_demandes d join miennes c on c.id = d.commande_id
       where d.boutique_id = p_boutique_id and d.traitee_le is null
      union all
      select 'a_prevenir', c.numero, c.expediee_at from miennes c where c.statut = 'expediee' and c.mode_livraison = 'retrait' and private.reste_a_prevenir(c, 'prete')
      union all
      -- L'échange est livré, la pièce rendue n'est pas rentrée.
      select 'piece_attendue', c.numero, c.livree_at from miennes c where c.echange_de is not null and c.statut = 'livree'
         and exists (select 1 from public.commande_remboursements x join public.commande_retours t on t.boutique_id = x.boutique_id and t.remboursement_id = x.id and t.attendue
                      where x.boutique_id = c.boutique_id and x.echange_id = c.id)
      union all
      select 'echange_a_regler', c.numero, c.cloturee_at from miennes c where c.echange_de is not null and c.statut in ('annulee', 'refusee')
         and exists (select 1 from public.commande_remboursements x where x.boutique_id = c.boutique_id and x.echange_id = c.id and x.mode = 'echange')
      union all
      select 'facture', c.numero, c.livree_at from miennes c where c.facturation is not null and private.facture_a_remettre(c)
    )
    select coalesce(jsonb_object_agg(s.cle, s.j), '{}'::jsonb)
      from (select cle, jsonb_build_object('nombre', count(*), 'numero', (array_agg(numero order by le, numero))[1]) as j from suites group by cle) s);
end;
$$;
comment on function public.gestion_suites(uuid) is 'Ce qui attend l''équipe après la commande : demandes du client, retraits à annoncer, pièces d''échange, factures à remettre.';
revoke execute on function public.gestion_suites(uuid) from public, anon;
grant  execute on function public.gestion_suites(uuid) to authenticated;

-- Pour la liste des commandes : ce que chacune a de particulier.
create function public.gestion_signes(p_boutique_id uuid, p_numeros text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return coalesce((
    select jsonb_object_agg(x.numero, x.signes) from (
      select c.numero, array_remove(array[
          case when c.echange_de is not null then 'echange' end,
          (select 'demande_' || d.genre from public.commande_demandes d where d.boutique_id = c.boutique_id and d.commande_id = c.id and d.traitee_le is null order by d.cree_le limit 1),
          case when c.retractation_demandee_le is not null and c.retractation_traitee_le is null then 'retractation' end,
          case when private.reste_a_prevenir(c, 'prete') or private.reste_a_prevenir(c, 'modifiee') then 'a_prevenir' end,
          case when private.facture_a_remettre(c) then 'facture' end], null) as signes
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.numero = any ((coalesce(p_numeros, '{}'))[1:200]) and private.a_ma_portee(c.boutique_id, c.lieu_id)) x
     where cardinality(x.signes) > 0), '{}'::jsonb);
end;
$$;
comment on function public.gestion_signes(uuid, text[]) is 'Ce que des commandes ont de particulier dans la liste : un échange, une demande ouverte, un client à prévenir, une facture à remettre.';
revoke execute on function public.gestion_signes(uuid, text[]) from public, anon;
grant  execute on function public.gestion_signes(uuid, text[]) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Ce que le client lit de sa commande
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
    'magasin',        private.magasin_de_commande(c),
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
       where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb),
    -- La facture au nom d'une société : demandée, faite, remise.
    'facture', private.facture_pour_acheteur(c),
    -- Ce que la boutique a changé : quoi, quand, le total avant et après (jamais la rue, ici).
    'changements', private.changements_pour_acheteur(c, false))
    -- Ce qu'il a dit, ce qu'on lui a répondu, ce qu'il peut encore dire ; ses échanges.
    || private.demandes_pour_acheteur(c) || private.echange_pour_acheteur(c)
  from public.commandes c
  left join public.gouvernorats g on g.code = c.livraison_gouvernorat
  where c.boutique_id = p_boutique_id and c.id = p_commande_id;
$function$;

CREATE OR REPLACE FUNCTION public.mes_commandes(p_boutique_id uuid, p_limite integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(private.commande_pour_acheteur(x.boutique_id, x.id) || jsonb_build_object('adresse', x.adresse, 'changements', x.changements) order by x.created_at desc, x.numero desc), '[]'::jsonb)
  from (
    select c.boutique_id, c.id, c.created_at, c.numero,
           -- Dans son compte seulement : de quoi la relire, et la corriger. Le suivi par numéro ne la montre pas.
           jsonb_build_object('nom', c.contact_nom, 'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
                              'gouvernorat', c.livraison_gouvernorat, 'code_postal', c.livraison_code_postal) as adresse,
           private.changements_pour_acheteur(c, true) as changements
    from public.commandes c
    join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
    where auth.uid() is not null
      and c.boutique_id = p_boutique_id
      and c.client_id in (select cl.id from public.clients cl
                           where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
    order by c.created_at desc, c.numero desc
    limit least(greatest(coalesce(p_limite, 20), 1), 50)
  ) x;
$function$;

-- ---------------------------------------------------------------------
-- 4. La file des e-mails : ce qui a changé, la réponse, la demande, la facture ; et la note du client (nadia N073)
-- ---------------------------------------------------------------------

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
    if v_e.evenement in ('equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande') then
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
      -- Une demande, une réponse, ce qui a changé (…_demandes_client, …_client_prevenu).
      'detail', v_e.detail,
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
        'note_client', v_c.note_client,
        -- Un échange : la commande d'où vient la pièce, et celles que le client rend au livreur.
        'echange_de', (select o.numero from public.commandes o where o.boutique_id = v_c.boutique_id and o.id = v_c.echange_de),
        'a_rendre', private.echange_pour_acheteur(v_c) -> 'a_rendre',
        -- La facture au nom d'une société : où elle en est (…_factures_dites).
        'facture', private.facture_pour_acheteur(v_c),
        'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi, 'motif_annulation', v_c.motif_annulation,
        'cree_le', v_c.created_at, 'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end),
      'lignes', coalesce((
        select jsonb_agg(jsonb_build_object('nom', l.produit_nom, 'detail', l.variante_libelle, 'quantite', l.quantite,
                                            'total_millimes', l.total_ligne_millimes, 'lot', l.lot_nom, 'precommande', l.precommande)
                         order by l.created_at, l.id)
          from public.commande_lignes l where l.commande_id = v_c.id), '[]'::jsonb));
  end loop;
  return v_sortie;
end;
$function$;
