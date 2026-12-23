-- =====================================================================
-- SkanEcom · deux disjoncteurs sur cinq, et la photo du défaut
-- (testeurs du 28/12 : clients N050)
-- =====================================================================
-- Bâtiplus a reçu cinq disjoncteurs, deux sont mauvais. « Un problème avec un
-- article ? » prend l'article entier : le nombre s'écrit dans la phrase, la
-- photo que la boutique demandera au téléphone n'a pas où aller.
--   · sav_demandes.quantite : combien de pièces sont touchées (au plus celles
--     de la ligne) ;
--   · sav_demandes.photos : trois au plus, jointes par le client dans l'heure
--     (ajouter_photo_sav), sans leurs métadonnées, comme celles d'un avis.
-- =====================================================================

alter table public.sav_demandes
  add column quantite integer not null default 1 check (quantite between 1 and 999),
  add column photos text[] not null default '{}' check (cardinality(photos) <= 3);
comment on column public.sav_demandes.quantite is 'Combien de pièces de la ligne sont touchées.';
comment on column public.sav_demandes.photos is 'Les photos du défaut, jointes par le client (trois au plus).';

drop function public.sav_demander(uuid, text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.sav_demander(p_boutique_id uuid, p_numero_commande text, p_ligne_id uuid, p_numero_serie text, p_description text, p_quantite integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_commande    public.commandes;
  v_ligne       public.commande_lignes;
  v_description text := btrim(coalesce(p_description, ''));
  v_serie       text := nullif(btrim(coalesce(p_numero_serie, '')), '');
  v_ouverte     text;
  v_rang        integer;
  v_id          uuid;
  v_numero      text;
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous avec votre numéro pour faire une demande' using errcode = 'insufficient_privilege', hint = 'compte';
  end if;
  if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active')
     or not private.sav_actif(p_boutique_id) then
    raise exception 'Cette boutique ne prend pas de demande de service après-vente en ligne' using errcode = 'check_violation', hint = 'module';
  end if;

  select c.* into v_commande from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero_commande
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid());
  if not found then
    raise exception 'Commande introuvable' using errcode = 'check_violation', hint = 'commande';
  end if;
  if v_commande.statut <> 'livree' then
    raise exception 'Une demande de service après-vente porte sur une commande livrée' using errcode = 'check_violation', hint = 'statut';
  end if;
  select l.* into v_ligne from public.commande_lignes l
   where l.boutique_id = p_boutique_id and l.commande_id = v_commande.id and l.id = p_ligne_id;
  if not found then
    raise exception 'Cet article n''est pas dans la commande' using errcode = 'check_violation', hint = 'ligne';
  end if;
  if char_length(v_description) < 10 or char_length(v_description) > 1000 then
    raise exception 'Décrivez le problème en quelques mots (10 à 1 000 caractères)' using errcode = 'check_violation', hint = 'description';
  end if;
  if p_quantite is null or p_quantite not between 1 and v_ligne.quantite then
    raise exception 'Au plus % pièce(s) : c''est ce que vous avez reçu', v_ligne.quantite using errcode = 'check_violation', hint = 'quantite';
  end if;
  if char_length(v_serie) > 60 then
    raise exception 'Numéro de série trop long (60 caractères au plus)' using errcode = 'check_violation', hint = 'serie';
  end if;

  -- Deux demandes simultanées de la même boutique prennent chacune leur rang.
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for no key update;
  select s.numero into v_ouverte from public.sav_demandes s
   where s.boutique_id = p_boutique_id and s.ligne_id = v_ligne.id and s.statut in ('nouvelle', 'en_cours');
  if v_ouverte is not null then
    raise exception 'Une demande est déjà en cours pour cet article : %', v_ouverte using errcode = 'check_violation', hint = 'deja';
  end if;
  if (select count(*) from public.sav_demandes s
       where s.boutique_id = p_boutique_id and s.client_id = v_commande.client_id and s.statut in ('nouvelle', 'en_cours')) >= 3 then
    raise exception 'Trois demandes sont déjà en cours : la boutique vous recontacte' using errcode = 'check_violation', hint = 'trop';
  end if;

  select coalesce(max(s.rang), 0) + 1 into v_rang from public.sav_demandes s where s.boutique_id = p_boutique_id;
  v_numero := 'SAV-' || lpad(v_rang::text, 5, '0');
  insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id,
                                   produit_nom, variante_libelle, sku, numero_serie, description, quantite)
  values (p_boutique_id, v_rang, v_numero, v_commande.client_id, v_commande.id, v_ligne.id,
          v_ligne.produit_nom, v_ligne.variante_libelle, v_ligne.sku, v_serie, v_description, p_quantite)
  returning id into v_id;
  insert into public.sav_evenements (boutique_id, sav_id, statut_avant, statut_apres, auteur_id, par_client)
  values (p_boutique_id, v_id, null, 'nouvelle', auth.uid(), true);

  return jsonb_build_object('numero', v_numero, 'statut', 'nouvelle', 'id', v_id);
end;
$function$;

comment on function public.sav_demander(uuid, text, uuid, text, text, integer) is
  'Le client connecté signale le problème d''un article d''une commande livrée : combien de pièces, ce qui ne va pas, le numéro de série s''il le connaît.';
revoke execute on function public.sav_demander(uuid, text, uuid, text, text, integer) from public, anon;
grant  execute on function public.sav_demander(uuid, text, uuid, text, text, integer) to authenticated;

create function public.ajouter_photo_sav(p_boutique_id uuid, p_sav_id uuid, p_chemin text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_s    public.sav_demandes;
  v_slug text;
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour joindre une photo' using errcode = 'insufficient_privilege', hint = 'compte';
  end if;
  select s.* into v_s from public.sav_demandes s
   where s.boutique_id = p_boutique_id and s.id = p_sav_id
     and s.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'check_violation', hint = 'sav'; end if;
  if v_s.created_at < now() - interval '1 hour' then
    raise exception 'Les photos se joignent avec la demande' using errcode = 'check_violation', hint = 'delai';
  end if;
  select b.slug into v_slug from plateforme.boutiques b where b.id = p_boutique_id;
  if p_chemin is null or p_chemin !~ ('^' || v_slug || '/sav/' || p_sav_id::text || '/[a-z0-9]{8,32}\.(jpg|png|webp)$') then
    raise exception 'Chemin de photo invalide' using errcode = 'check_violation', hint = 'chemin';
  end if;
  perform private.valide_chemin(p_boutique_id, p_chemin);
  if cardinality(v_s.photos) >= 3 then
    raise exception 'Trois photos au plus par demande' using errcode = 'check_violation', hint = 'nombre';
  end if;
  update public.sav_demandes set photos = photos || p_chemin where boutique_id = p_boutique_id and id = p_sav_id;
  return jsonb_build_object('nombre', cardinality(v_s.photos) + 1);
end;
$$;
comment on function public.ajouter_photo_sav(uuid, uuid, text) is 'Joint une photo du défaut à sa propre demande de service après-vente, dans l''heure, trois au plus.';
revoke execute on function public.ajouter_photo_sav(uuid, uuid, text) from public, anon;
grant  execute on function public.ajouter_photo_sav(uuid, uuid, text) to authenticated;

CREATE OR REPLACE FUNCTION public.gestion_sav(p_boutique_id uuid, p_numero text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_s public.sav_demandes;
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('atelier'));
  select * into v_s from public.sav_demandes s where s.boutique_id = p_boutique_id and s.numero = p_numero and private.sav_a_ma_portee(s.boutique_id, s.commande_id);
  if not found then
    return null;
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_s.commande_id;
  return jsonb_build_object(
    'numero', v_s.numero, 'statut', v_s.statut, 'issue', v_s.issue,
    'cree_le', v_s.created_at, 'cloturee_le', v_s.cloturee_at,
    'produit_nom', v_s.produit_nom, 'variante_libelle', v_s.variante_libelle, 'sku', v_s.sku,
    'numero_serie', v_s.numero_serie, 'description', v_s.description, 'quantite', v_s.quantite, 'photos', to_jsonb(v_s.photos),
    'ligne', (select jsonb_build_object('quantite', l.quantite, 'prix_unitaire_millimes', l.prix_unitaire_millimes)
                from public.commande_lignes l where l.boutique_id = p_boutique_id and l.id = v_s.ligne_id),
    'commande', jsonb_build_object('numero', v_c.numero, 'cree_le', v_c.created_at, 'livree_le', v_c.livree_at,
                                   'mode_livraison', v_c.mode_livraison, 'total_millimes', v_c.total_millimes),
    'client', (select jsonb_build_object('id', cl.id, 'nom', coalesce(cl.nom, v_c.contact_nom), 'telephone', cl.telephone,
                                         'compte', cl.user_id is not null,
                                         'nb_commandes', cl.nb_commandes, 'nb_refus', cl.nb_refus, 'niveau_risque', cl.niveau_risque,
                                         'sav', (select count(*) from public.sav_demandes x where x.boutique_id = p_boutique_id and x.client_id = cl.id))
                 from public.clients cl where cl.boutique_id = p_boutique_id and cl.id = v_s.client_id),
    'garantie', jsonb_build_object('mois', coalesce((private.reglage(p_boutique_id, 'sav.garantie_mois') #>> '{}')::integer, 0),
                                   'sous_garantie', private.sous_garantie(p_boutique_id, v_c.livree_at)),
    'historique', coalesce((
      select jsonb_agg(jsonb_build_object('le', e.created_at, 'statut_avant', e.statut_avant, 'statut_apres', e.statut_apres,
                                          'issue', e.issue, 'note', e.note, 'par_client', e.par_client,
                                          'auteur', case when not e.par_client then (select u.email from auth.users u where u.id = e.auteur_id) end)
                       order by e.created_at, e.id)
        from public.sav_evenements e where e.boutique_id = p_boutique_id and e.sav_id = v_s.id), '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.mes_sav(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'numero', s.numero, 'statut', s.statut, 'issue', s.issue,
           'commande', c.numero, 'ligne_id', s.ligne_id,
           'produit_nom', s.produit_nom, 'variante_libelle', s.variante_libelle,
           'quantite', s.quantite, 'cree_le', s.created_at, 'cloturee_le', s.cloturee_at)
         order by s.created_at desc), '[]'::jsonb)
  from public.sav_demandes s
  join public.commandes c on c.boutique_id = s.boutique_id and c.id = s.commande_id
  where auth.uid() is not null
    and s.boutique_id = p_boutique_id
    and s.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid());
$function$;
