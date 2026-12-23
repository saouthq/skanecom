-- =====================================================================
-- SkanEcom · mon adresse de chez moi n'est plus sur chaque colis
-- (testeurs du 28/12 : nadia N061)
-- =====================================================================
-- Nadia a éteint « On peut venir me voir à cette adresse ». L'écran lui a
-- promis que son adresse ne resterait que là où la loi la demande (mentions
-- légales, conditions de vente, confidentialité) ; chaque bordereau la
-- portait encore, collée sur un colis qui passe de main en main.
--
-- Le bordereau est une étiquette pour le livreur, pas un document que la loi
-- impose : l'identité et l'adresse du vendeur se lisent avant l'achat (loi
-- n° 2000-83) et sur la facture. Pour un colis qui revient, il faut savoir à
-- qui le rendre : le nom de la boutique et son téléphone, le livreur qui l'a
-- pris chez elle sait où. Donc :
--   · une adresse d'expéditeur à régler (livraison.adresse_expediteur) : le
--     dépôt, le bureau du transporteur, un point relais. Elle l'emporte ;
--   · sinon l'adresse du siège, seulement si l'on peut y venir
--     (contact.adresse_visite) ; éteint, le nom et le téléphone.
-- Un colis qui part d'un magasin garde l'adresse de ce magasin. Une boutique
-- qui n'a rien éteint ne voit rien changer.
-- =====================================================================

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('livraison.adresse_expediteur', 'texte', null, '""', 'livraison', null, false, 'Adresse sur le bordereau',
   'Où rapporter un colis refusé : votre dépôt, le bureau de votre transporteur. Vide = l''adresse du siège, si l''on peut venir vous y voir ; sinon votre nom et votre téléphone seulement.', 14);

create function private.adresse_expediteur(p_boutique_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(private.reglage(p_boutique_id, 'livraison.adresse_expediteur') #>> '{}'), ''),
                  case when coalesce((private.reglage(p_boutique_id, 'contact.adresse_visite') #>> '{}')::boolean, true)
                       then nullif(btrim(private.reglage(p_boutique_id, 'legal.adresse') #>> '{}'), '') end);
$$;
comment on function private.adresse_expediteur(uuid) is 'L''adresse imprimée sur le bordereau : celle réglée pour cela, sinon le siège si l''on peut y venir ; null : le nom et le téléphone suffisent.';
revoke execute on function private.adresse_expediteur(uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.gestion_bordereaux(p_boutique_id uuid, p_numeros text[] DEFAULT NULL::text[], p_etape text DEFAULT NULL::text, p_lieu uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lieux jsonb := private.choix_lieux(p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('catalogue'));
  p_lieu := coalesce(private.mon_lieu(p_boutique_id), p_lieu);
  if p_numeros is null and (p_etape is null or p_etape not in ('a_preparer', 'expediees')) then
    raise exception 'Choisissez des commandes, ou une étape (à préparer, expédiées)' using errcode = 'check_violation', hint = 'choix';
  end if;
  if cardinality(coalesce(p_numeros, '{}')) > 200 then
    raise exception '200 bordereaux au plus à la fois' using errcode = 'check_violation', hint = 'limite';
  end if;

  return jsonb_build_object(
    'expediteur', jsonb_build_object(
      'nom', (select b.nom from plateforme.boutiques b where b.id = p_boutique_id),
      'raison_sociale', nullif(private.reglage(p_boutique_id, 'legal.raison_sociale') #>> '{}', ''),
      'adresse', private.adresse_expediteur(p_boutique_id),
      'telephone', nullif(private.reglage(p_boutique_id, 'contact.telephone') #>> '{}', '')),
    'lieux', case when private.mon_lieu(p_boutique_id) is null then v_lieux end,
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', c.numero, 'statut', c.statut, 'cree_le', c.created_at,
               'nom', c.contact_nom, 'telephone', c.contact_telephone,
               'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
               'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat), 'code_postal', c.livraison_code_postal,
               'zone', c.livraison_zone_nom, 'note_client', c.note_client,
               -- Le colis part de ce lieu : son adresse et son téléphone, s'il en a, sont ceux de l'expéditeur.
               'lieu', case when v_lieux is not null then (
                 select jsonb_build_object('nom', x.nom, 'adresse', x.adresse, 'ville', x.ville, 'telephone', x.telephone)
                   from public.lieux_stock x where x.boutique_id = c.boutique_id and x.id = c.lieu_id) end,
               'transporteur', c.transporteur, 'suivi', c.numero_suivi,
               'paiement', c.mode_paiement, 'reglement', private.reglement_convenu(c), 'statut_paiement', c.statut_paiement, 'total', c.total_millimes,
               'lignes', coalesce((
                 select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'declinaison', l.variante_libelle,
                                                     'reference', l.sku, 'quantite', l.quantite,
                                                     'prises', case when v_lieux is not null then private.ou_prendre(c.boutique_id, c.id, c.lieu_id, l.variante_id) end)
                                  order by l.created_at, l.produit_nom)
                   from public.commande_lignes l where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb))
             order by c.created_at, c.numero)
        from public.commandes c
        left join public.gouvernorats g on g.code = c.livraison_gouvernorat
       where c.boutique_id = p_boutique_id
         and c.mode_livraison = 'domicile'
         and (p_lieu is null or c.lieu_id = p_lieu)
         and (case
                when p_numeros is not null then c.numero = any (p_numeros)
                when p_etape = 'a_preparer' then c.statut = 'confirmee'
                else c.statut = 'expediee'
              end)), '[]'::jsonb),
    -- Plusieurs lieux : les retraits à préparer, et ce que d'autres lieux attendent d'ici (…_envois_entre_magasins).
    'a_retirer', case when v_lieux is not null and p_numeros is null and p_etape = 'a_preparer' then coalesce((
      select jsonb_agg(jsonb_build_object('numero', c.numero, 'lignes', coalesce((
                 select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'declinaison', l.variante_libelle, 'reference', l.sku, 'quantite', l.quantite,
                                                     'prises', private.ou_prendre(c.boutique_id, c.id, c.lieu_id, l.variante_id)) order by l.created_at, l.produit_nom)
                   from public.commande_lignes l where l.boutique_id = c.boutique_id and l.commande_id = c.id), '[]'::jsonb))
               order by c.created_at, c.numero)
        from public.commandes c
       where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait' and c.statut = 'confirmee' and not c.en_attente_arrivage
         and (p_lieu is null or c.lieu_id = p_lieu)), '[]'::jsonb) end,
    'a_envoyer', case when v_lieux is not null and p_numeros is null and p_etape = 'a_preparer' and p_lieu is not null then coalesce((
      select jsonb_agg(private.article_a_prendre(p_boutique_id, q.variante_id)
                       || jsonb_build_object('numero', (q.c).numero, 'quantite', q.quantite, 'vers', (select x.nom from public.lieux_stock x where x.id = (q.c).lieu_id))
                       order by (q.c).confirmee_at, (q.c).numero, q.variante_id)
        from private.commandes_qui_attendent(p_boutique_id) q where q.de_lieu_id = p_lieu), '[]'::jsonb) end,
    -- Les commandes à retirer en magasin n'ont pas de bordereau : on les compte.
    'retraits', (select count(*) from public.commandes c
                  where c.boutique_id = p_boutique_id and c.mode_livraison = 'retrait' and (p_lieu is null or c.lieu_id = p_lieu)
                    and case when p_numeros is not null then c.numero = any (p_numeros)
                             when p_etape = 'a_preparer' then c.statut = 'confirmee'
                             else c.statut = 'expediee' end)
  );
end;
$function$;
