-- =====================================================================
-- La mise en place (console) : le paiement en ligne dit son état réel
-- (revue de Luna n° 2, G9). « Paiement en ligne actif » s'affichait dès
-- que le module était allumé, même sans compte Konnect branché ni
-- paiement allumé par la boutique. Désormais : null (module éteint),
-- 'a_brancher', 'eteint', 'actif_essai' ou 'actif'.
-- Le reste de la fonction est inchangé (20260929120400).
-- =====================================================================

create or replace function public.console_mise_en_place(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b             plateforme.boutiques;
  t             public.themes;
  v_manuelles   jsonb;
  v_produits    integer;
  v_publies     integer;
  v_sans_photo  integer;
  v_premier     timestamptz;
  v_domaine     plateforme.domaines;
  v_transp      text;
  v_whatsapp    text;
  v_branche_le  timestamptz;
  v_legal_manque text[];
  v_legal_le    timestamptz;
  v_membres     integer;
  v_proprio_le  timestamptz;
  v_commandes   integer;
  v_livrees     integer;
  v_refusees    integer;
  v_ouverte_le  timestamptz;
  v_conditions  integer := private.conditions_en_vigueur();
  v_accord      plateforme.conditions_acceptations;
begin
  select * into b from plateforme.boutiques pb where pb.id = p_boutique_id;
  if not found then
    return null;
  end if;
  select * into t from public.themes th where th.boutique_id = p_boutique_id;

  select coalesce(jsonb_object_agg(m.etape, jsonb_build_object('le', m.faite_le, 'par', u.email)), '{}'::jsonb)
    into v_manuelles
    from plateforme.mise_en_place m
    left join auth.users u on u.id = m.faite_par
   where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where p.publie),
         count(*) filter (where p.publie and not exists (
           select 1 from public.produit_images i where i.boutique_id = p.boutique_id and i.produit_id = p.id)),
         min(p.created_at) filter (where p.publie)
    into v_produits, v_publies, v_sans_photo, v_premier
    from public.produits p where p.boutique_id = p_boutique_id;

  select * into v_domaine from plateforme.domaines d
   where d.boutique_id = p_boutique_id and d.type = 'personnalise'
   order by d.principal desc, d.created_at
   limit 1;

  v_transp   := nullif(btrim(private.reglage(p_boutique_id, 'livraison.transporteur') #>> '{}'), '');
  v_whatsapp := nullif(btrim(private.reglage(p_boutique_id, 'contact.whatsapp') #>> '{}'), '');
  select max(r.updated_at) into v_branche_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle in ('livraison.transporteur', 'contact.whatsapp');

  select coalesce(array_agg(c order by c) filter (where nullif(btrim(private.reglage(p_boutique_id, c) #>> '{}'), '') is null), '{}')
    into v_legal_manque
    from unnest(array['legal.raison_sociale', 'legal.adresse', 'legal.identifiant_rne', 'legal.matricule_fiscal', 'legal.email']) c;
  select max(r.updated_at) into v_legal_le from public.reglages r
   where r.boutique_id = p_boutique_id and r.cle like 'legal.%';

  select count(*) filter (where m.actif), min(m.created_at) filter (where m.actif and m.role = 'proprietaire')
    into v_membres, v_proprio_le
    from plateforme.membres m where m.boutique_id = p_boutique_id;

  select count(*), count(*) filter (where c.statut = 'livree'), count(*) filter (where c.statut = 'refusee')
    into v_commandes, v_livrees, v_refusees
    from public.commandes c where c.boutique_id = p_boutique_id;

  select max(j.at) into v_ouverte_le from plateforme.journal_audit j
   where j.boutique_id = p_boutique_id and j.action = 'boutique.statut' and j.cible = 'active';

  select * into v_accord from plateforme.conditions_acceptations a
   where a.boutique_id = p_boutique_id order by a.version desc limit 1;

  return jsonb_build_object(
    'creee_le', b.created_at,
    'etapes', jsonb_build_array(
      jsonb_build_object('cle', 'recueil', 'manuelle', true, 'fait', v_manuelles ? 'recueil',
        'le', v_manuelles -> 'recueil' -> 'le', 'par', v_manuelles -> 'recueil' -> 'par'),
      jsonb_build_object('cle', 'marque', 'manuelle', false,
        'fait', coalesce(t.version > 1 or t.logo_chemin is not null, false),
        'le', case when t.version > 1 or t.logo_chemin is not null then t.updated_at end,
        'detail', jsonb_build_object('gabarit', t.code, 'logo', t.logo_chemin is not null)),
      jsonb_build_object('cle', 'catalogue', 'manuelle', false, 'fait', v_publies > 0, 'le', v_premier,
        'detail', jsonb_build_object('produits', v_produits, 'publies', v_publies, 'sans_photo', v_sans_photo)),
      jsonb_build_object('cle', 'domaine', 'manuelle', false, 'fait', v_domaine.hote is not null, 'le', v_domaine.created_at,
        'detail', jsonb_build_object('hote', v_domaine.hote, 'certificat', v_domaine.statut_certificat)),
      jsonb_build_object('cle', 'branchements', 'manuelle', false, 'fait', v_transp is not null and v_whatsapp is not null,
        'le', case when v_transp is not null and v_whatsapp is not null then v_branche_le end,
        'detail', jsonb_build_object('transporteur', v_transp, 'whatsapp', v_whatsapp is not null,
          -- L'état réel du paiement en ligne (revue de Luna n° 2, G9) : le module
          -- allumé ne suffit pas à le dire « actif ».
          'konnect', case
            when not exists (select 1 from plateforme.modules_actifs ma
                              where ma.boutique_id = p_boutique_id and ma.module = 'paiement_en_ligne' and ma.actif) then null
            when not exists (select 1 from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) then 'a_brancher'
            when coalesce((select r.valeur = 'true'::jsonb from public.reglages r
                            where r.boutique_id = p_boutique_id and r.cle = 'paiement.konnect_actif'), false)
              then case when (select kc.mode from plateforme.konnect_comptes kc where kc.boutique_id = p_boutique_id) = 'essai'
                        then 'actif_essai' else 'actif' end
            else 'eteint' end)),
      jsonb_build_object('cle', 'legal', 'manuelle', false, 'fait', cardinality(v_legal_manque) = 0,
        'le', case when cardinality(v_legal_manque) = 0 then v_legal_le end,
        'detail', jsonb_build_object('manquants', to_jsonb(v_legal_manque))),
      -- Les conditions de service : la version en vigueur, acceptée par le propriétaire.
      jsonb_build_object('cle', 'conditions', 'manuelle', false,
        'fait', v_conditions is not null and v_accord.version = v_conditions,
        'le', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.accepte_le end,
        'par', case when v_conditions is not null and v_accord.version = v_conditions then v_accord.qui end,
        'detail', jsonb_build_object('en_vigueur', v_conditions, 'acceptee', v_accord.version)),
      jsonb_build_object('cle', 'equipe', 'manuelle', false, 'fait', v_proprio_le is not null, 'le', v_proprio_le,
        'detail', jsonb_build_object('membres', v_membres)),
      jsonb_build_object('cle', 'commande_test', 'manuelle', true, 'fait', v_manuelles ? 'commande_test',
        'le', v_manuelles -> 'commande_test' -> 'le', 'par', v_manuelles -> 'commande_test' -> 'par',
        'detail', jsonb_build_object('commandes', v_commandes, 'livrees', v_livrees, 'refusees', v_refusees)),
      jsonb_build_object('cle', 'formation', 'manuelle', true, 'fait', v_manuelles ? 'formation',
        'le', v_manuelles -> 'formation' -> 'le', 'par', v_manuelles -> 'formation' -> 'par'),
      jsonb_build_object('cle', 'mise_en_ligne', 'manuelle', false, 'fait', b.statut = 'active',
        'le', case when b.statut = 'active' then v_ouverte_le end)
    ));
end;
$$;

