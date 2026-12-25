-- =====================================================================
-- Trois corrections écrites à part se rejoignent : annuler une commande
-- déjà partie (…_annuler_apres_le_depart, Nadia N108), ce que le client en
-- lit (…_colis_en_retard_et_non_livres, clients N066) et les frais du livreur
-- (…_frais_par_colis, Nadia N109).
--
-- 1. Le client lit une seule histoire : pourquoi (jamais arrivé, perdu, à sa
--    demande, le motif de la boutique), et « refusez-le s'il arrive » tant que
--    le colis n'est pas revenu à la boutique.
-- 2. « Je n'en veux plus », demandé au suivi puis fait par la boutique, est une
--    demande acceptée, pas une demande « classée ».
-- 3. Un colis annulé en route a coûté une course, comme un colis refusé : il se
--    coche dans le versement du livreur, et sa course sort de ce qu'il rend.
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

-- 1. Ce que le client lit
select pg_temp.retouche('private.annulation_dite(public.commandes)',
  $a$jsonb_build_object('par', 'boutique', 'partie', true, 'motif', p_c.motif_annulation,$a$,
  $b$jsonb_build_object('par', case when p_c.motif_annulation like 'Annulée à la demande du client%' then 'demande' else 'boutique' end,
      'partie', true, 'motif', p_c.motif_annulation, 'revenu', p_c.stock_reintegre,$b$,
  $a$when p_c.colis_perdu_le is not null then 'perdue' end)$a$,
  $b$when p_c.colis_perdu_le is not null or p_c.motif_annulation = 'Le colis s''est perdu ou abîmé en route' then 'perdue' end)$b$);

-- 2. Sa demande est acceptée
select pg_temp.retouche('public.gestion_annuler_partie(uuid, text, text, text, text, text)',
  $a$and d.genre = 'a_annuler' and d.traitee_le is null$a$, $b$and d.genre in ('a_annuler', 'plus_voulue') and d.traitee_le is null$b$);

-- 3. La course d'un colis annulé en route
select pg_temp.retouche('private.porte_par_livreur(public.commandes)',
  $a$(p_c.statut = 'refusee' and p_c.expediee_at$a$, $b$(p_c.statut in ('refusee', 'annulee') and p_c.expediee_at$b$);
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$       and case c.statut when 'livree' then c.livree_at when 'refusee' then c.cloturee_at end >= p_depuis
       and (p_jusqua is null or case c.statut when 'livree' then c.livree_at when 'refusee' then c.cloturee_at end < p_jusqua)$a$,
  $b$       and case when c.statut = 'livree' then c.livree_at when c.statut in ('refusee', 'annulee') then c.cloturee_at end >= p_depuis
       and (p_jusqua is null or case when c.statut = 'livree' then c.livree_at when c.statut in ('refusee', 'annulee') then c.cloturee_at end < p_jusqua)$b$,
  $a$(p_lieu is null or c.lieu_id = p_lieu) and c.statut = 'refusee'
       and c.cloturee_at$a$, $b$(p_lieu is null or c.lieu_id = p_lieu) and c.statut in ('refusee', 'annulee')
       and c.cloturee_at$b$);
select pg_temp.retouche('private.portes_sans_encaisser(uuid, text, uuid)',
  $a$'motif', case when c.statut = 'refusee' then 'refuse'$a$, $b$'motif', case when c.statut = 'refusee' then 'refuse' when c.statut = 'annulee' then 'annule'$b$,
  $a$c.statut in ('livree', 'refusee')$a$, $b$c.statut in ('livree', 'refusee', 'annulee')$b$,
  $a$and (c.statut = 'refusee' or not$a$, $b$and (c.statut in ('refusee', 'annulee') or not$b$);
select pg_temp.retouche('public.gestion_bilan_mois(uuid, date)',
  $a$    'refusees_comptees', $a$,
  $b$    'annulees_comptees', (select count(*) from public.commandes c join public.versement_commandes vc on vc.boutique_id = c.boutique_id and vc.commande_id = c.id
                           where c.boutique_id = p_boutique_id and c.statut = 'annulee' and c.cloturee_at >= v_debut and c.cloturee_at < v_fin),
    'refusees_comptees', $b$);

-- ---------------------------------------------------------------------
-- 4. Ses mots par téléphone (réglage commande.messages_reponse), à qui n'a pas d'e-mail
-- ---------------------------------------------------------------------
-- Elle écrit la première (…_ecrire_la_premiere) ou elle répond : le même chemin, et l'écran dit lequel.
create function private.reponse_au_telephone(p_c public.commandes)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_canal text := private.reglage(p_c.boutique_id, 'commande.messages_client') #>> '{}';
begin
  if p_c.sur_place or v_canal not in ('sms', 'whatsapp') or private.courriel_du_client(p_c) is not null
     or not coalesce((private.reglage(p_c.boutique_id, 'commande.messages_reponse') #>> '{}')::boolean, false) then return null; end if;
  return v_canal;
end;
$$;
revoke execute on function private.reponse_au_telephone(public.commandes) from public, anon, authenticated, service_role;

create trigger commande_demandes_dit_le_premier_mot after insert on public.commande_demandes
  for each row when (new.genre = 'boutique') execute function private.demande_dit_la_reponse();
select pg_temp.retouche('public.gestion_ecrire_au_client(uuid, text, text)',
  $a$if v_a is null and not v_lu then$a$, $b$if v_a is null and not v_lu and private.reponse_au_telephone(v_c) is null then$b$,
  $a$'compte', v_lu, 'deja', true)$a$, $b$'compte', v_lu, 'telephone', private.reponse_au_telephone(v_c), 'deja', true)$b$,
  $a$'compte', v_lu);$a$, $b$'compte', v_lu, 'telephone', private.reponse_au_telephone(v_c));$b$);
select pg_temp.retouche('public.gestion_repondre_demande(uuid, uuid, text, text)',
  $a$'compte', private.commande_a_compte(v_c))$a$, $b$'compte', private.commande_a_compte(v_c), 'telephone', private.reponse_au_telephone(v_c))$b$);
select pg_temp.retouche('public.gestion_prevenir(uuid, text)',
  $a$    'arrivee', private.arrivee_prevue(v_c),$a$, $b$    'arrivee', private.arrivee_prevue(v_c),
    'reponse_par', private.reponse_au_telephone(v_c),$b$);
