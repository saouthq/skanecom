-- =====================================================================
-- SkanEcom — UN AVOIR SE DÉPENSE AUSSI AU MAGASIN ET AU TÉLÉPHONE
-- =====================================================================
--
-- La boutique donne un avoir au client qui rapporte une pièce ; il revient au magasin le dépenser :
-- le vendeur n'avait aucun champ pour le prendre. Il ne servait que sur le site. Pareil pour un code
-- promo que le client lit à voix haute au téléphone.
--
--   · La saisie d'une commande (téléphone, réseaux, magasin) prend un avoir ou un code promo, avec
--     les règles du site, mot pour mot (private.applique_code) : solde, dates, minimum, une fois par
--     client. La commande garde le code : son retour, ses chiffres et sa facture suivent
--     (…_avoir_est_un_paiement, …_skanfact_avoir_paiement).
--   · Le client reconnu à son numéro : l'écran montre les avoirs et les bons de fidélité qu'il lui
--     reste. Personne ne retient « AVOIR-4911930B6E ».
--   · Tous ceux qui saisissent s'en servent : la direction a déjà accordé l'avoir, ou créé le code.
--     La remise au jugé reste à elle seule, et ne s'ajoute pas à un code : une commande porte une
--     seule remise, et celle d'un avoir est un paiement.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Le chiffrage : l'avoir ou le code, après la livraison offerte
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.message_code(jsonb)',
  $a$    when 'retrait'    then$a$,
  $b$    when 'numero'     then 'Ce code vaut une fois par client : il faut le numéro du client'
    when 'retrait'    then$b$);

create or replace function private.code_a_la_saisie(p_boutique_id uuid, p_chiffrage jsonb, p_code text, p_client_id uuid, p_telephone text, p_offerte boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sans    jsonb := p_chiffrage || jsonb_build_object('mode', case when p_chiffrage ->> 'mode' = 'comptoir' then 'retrait' else p_chiffrage ->> 'mode' end);
  v_avec    jsonb := private.applique_code(p_boutique_id, v_sans, p_code, p_client_id, p_telephone);
begin
  -- « Une fois par client » ne se juge pas sur un client de passage : son numéro d'abord.
  if (v_avec #>> '{code,applique}')::boolean and p_client_id is null and p_telephone is null
     and exists (select 1 from public.codes_promo p
                  where p.boutique_id = p_boutique_id and p.code = private.code_saisi(p_code) and p.une_fois_par_client) then
    return p_chiffrage || jsonb_build_object('code', (v_avec -> 'code') || '{"applique": false, "raison": "numero"}'::jsonb);
  end if;
  -- La remise fait repasser sous le seuil de la livraison offerte (livraison.seuil_apres_remise) : les
  -- frais de la boutique changent, mais offerte par la direction (même sans effet avant le code), elle le reste.
  if coalesce((v_avec ->> 'livraison_reprise')::boolean, false) then
    v_avec := v_avec || jsonb_build_object('frais_boutique_millimes', (v_avec ->> 'frais_livraison_millimes')::bigint);
    if p_offerte then
      v_avec := v_avec || jsonb_build_object(
        'frais_livraison_millimes', 0,
        'livraison_offerte', true,
        'total_millimes', (v_avec ->> 'total_millimes')::bigint - (v_avec ->> 'frais_livraison_millimes')::bigint);
    end if;
  end if;
  return v_avec || jsonb_build_object('mode', p_chiffrage -> 'mode');
end;
$$;
revoke all on function private.code_a_la_saisie(uuid, jsonb, text, uuid, text, boolean) from public, anon, authenticated;
comment on function private.code_a_la_saisie(uuid, jsonb, text, uuid, text, boolean) is
  'Un avoir ou un code promo sur une commande saisie par l''équipe : les règles du site (applique_code), plus « une fois par client » qui demande un numéro au comptoir.';

select pg_temp.retouche('private.chiffre_saisie(uuid, uuid, jsonb, jsonb, jsonb)',
  $a$  v_offerte   boolean := coalesce(v_ajust -> 'livraison_offerte' = 'true'::jsonb, false);$a$,
  $b$  v_offerte   boolean := coalesce(v_ajust -> 'livraison_offerte' = 'true'::jsonb, false);
  v_code      text := private.code_saisi(v_ajust ->> 'code');$b$,
  $a$  perform set_config('skanecom.saisie_client', coalesce(p_client_id::text, ''), true);$a$,
  $b$  -- Une commande porte une seule remise ; celle d'un avoir est un paiement (private.regle_par_avoir).
  if v_code is not null and v_remise > 0 then
    raise exception 'Un avoir ou un code promo ne s''ajoute pas à une remise : gardez l''un des deux'
      using errcode = 'check_violation', hint = 'code_remise';
  end if;

  perform set_config('skanecom.saisie_client', coalesce(p_client_id::text, ''), true);$b$,
  $a$  return v_devis || jsonb_build_object($a$,
  $b$  v_devis := v_devis || jsonb_build_object($b$,
  $a$    'total_millimes',           (v_devis ->> 'sous_total_millimes')::bigint + v_frais - v_remise);$a$,
  $b$    'total_millimes',           (v_devis ->> 'sous_total_millimes')::bigint + v_frais - v_remise);
  return case when v_code is null then v_devis
              else private.code_a_la_saisie(p_boutique_id, v_devis, v_code, p_client_id, v_ajust ->> 'telephone', v_offerte) end;$b$);

-- Le numéro du client, tel que la base l'a lu (jamais celui que l'écran glisserait dans les ajustements).
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid, text, jsonb, jsonb, jsonb)',
  $a$private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements)$a$,
  $b$private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison,
    case when jsonb_typeof(p_ajustements) = 'object' then p_ajustements else '{}'::jsonb end || jsonb_build_object('telephone', v_tel))$b$);


-- ---------------------------------------------------------------------
-- L'enregistrement : le code verrouillé, jugé, gardé sur la commande
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  v_de_passage boolean;
begin$a$,
  $b$  v_de_passage boolean;
  v_code      text := private.code_saisi(case when jsonb_typeof(p_ajustements) = 'object' then p_ajustements ->> 'code' end);
  v_code_id   uuid;
begin$b$,
  $a$  v_devis := private.chiffre_saisie(p_boutique_id, v_client.id, p_lignes,
                                    jsonb_build_object('mode', v_mode, 'gouvernorat', v_gouv), p_ajustements);$a$,
  $b$  -- Un avoir dépensé au même instant sur le site et au magasin : l'un après l'autre (comme passer_commande).
  if v_code is not null then
    select p.id into v_code_id from public.codes_promo p where p.boutique_id = p_boutique_id and p.code = v_code;
    if v_code_id is not null then
      perform pg_advisory_xact_lock(hashtextextended('code_promo:' || v_code_id::text, 0));
    end if;
  end if;
  v_devis := private.chiffre_saisie(p_boutique_id, v_client.id, p_lignes,
                                    jsonb_build_object('mode', v_mode, 'gouvernorat', v_gouv),
                                    case when jsonb_typeof(p_ajustements) = 'object' then p_ajustements else '{}'::jsonb end
                                      || jsonb_build_object('telephone', v_tel));$b$,
  $a$  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then$a$,
  $b$  -- Le client croit sa remise acquise : un code qui ne vaut plus se dit, la commande ne part pas sans lui.
  if v_code is not null and not (v_devis #>> '{code,applique}')::boolean then
    raise exception '%', private.message_code(v_devis -> 'code')
      using errcode = 'check_violation', hint = 'code', detail = (v_devis -> 'code')::text;
  end if;
  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then$b$,
  $a$remise_millimes, total_millimes, transporteur, note_interne, lieu_id)$a$,
  $b$remise_millimes, total_millimes, code_promo_id, code_promo, transporteur, note_interne, lieu_id)$b$,
  $a$    (v_devis ->> 'remise_millimes')::bigint, (v_devis ->> 'total_millimes')::bigint,$a$,
  $b$    (v_devis ->> 'remise_millimes')::bigint, (v_devis ->> 'total_millimes')::bigint,
    v_code_id, case when v_code_id is not null then v_code end,$b$);


-- La fiche et le reçu disent « réglé avec un avoir », pas « remise ».
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'code_promo', c.code_promo, 'total_millimes', c.total_millimes,$a$,
  $b$'code_promo', c.code_promo, 'par_avoir_millimes', private.regle_par_avoir(c), 'total_millimes', c.total_millimes,$b$);


-- ---------------------------------------------------------------------
-- Ce que l'écran montre : le champ s'il sert, les avoirs du client reconnu
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_saisie(uuid)',
  $a$    'direction', private.est_membre(p_boutique_id, '{proprietaire,admin}'),$a$,
  $b$    'direction', private.est_membre(p_boutique_id, '{proprietaire,admin}'),
    'codes', jsonb_build_object('promo', private.promotions_actif(p_boutique_id), 'avoir', public.vitrine_avoirs_ouverts(p_boutique_id)),$b$);

create or replace function private.codes_du_client(p_boutique_id uuid, p_client_id uuid, p_telephone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.vu order by x.rang, x.fin nulls last, x.code), '[]'::jsonb) from (
    -- Ses avoirs : rendus sur ses commandes, avec un solde.
    select 1 as rang, p.fin, p.code, jsonb_build_object('genre', 'avoir', 'code', p.code, 'solde_millimes', private.avoir_solde(p.boutique_id, p.id),
                                                        'fin', p.fin, 'commande', c.numero) as vu
      from public.commandes c
      join public.commande_remboursements r on r.boutique_id = c.boutique_id and r.commande_id = c.id
      join public.codes_promo p on p.boutique_id = r.boutique_id and p.id = r.code_promo_id
     where c.boutique_id = p_boutique_id and (c.client_id = p_client_id or c.contact_telephone = p_telephone)
       and p.avoir and p.actif and (p.fin is null or p.fin > now()) and private.avoir_solde(p.boutique_id, p.id) > 0
    union all
    -- Ses bons de fidélité, pas encore pris.
    select 2, p.fin, p.code, jsonb_build_object('genre', 'fidelite', 'code', p.code, 'pourcentage', p.valeur, 'fin', p.fin)
      from public.fidelite_bons b
      join public.codes_promo p on p.boutique_id = b.boutique_id and p.id = b.code_promo_id
     where b.boutique_id = p_boutique_id and b.client_id = p_client_id and private.promotions_actif(p_boutique_id)
       and p.actif and p.type = 'pourcentage' and (p.debut is null or p.debut <= now()) and (p.fin is null or p.fin > now())
       and (p.limite_utilisations is null or private.utilisations_code(p.boutique_id, p.id) < p.limite_utilisations)
  ) x;
$$;
revoke all on function private.codes_du_client(uuid, uuid, text) from public, anon, authenticated;
comment on function private.codes_du_client(uuid, uuid, text) is
  'Les avoirs et les bons de fidélité qu''un client peut encore dépenser : l''équipe les lui propose à la saisie d''une commande.';

select pg_temp.retouche('public.gestion_saisie_client(uuid, text)',
  $a$    'du', private.du_par_client(p_boutique_id, v_client.id),$a$,
  $b$    'du', private.du_par_client(p_boutique_id, v_client.id),
    'codes', private.codes_du_client(p_boutique_id, v_client.id, v_tel),$b$);
