-- =====================================================================
-- UN CADEAU : le prix ne s'écrit pas sur le colis
-- (alpha, Nadia N106 ; clients N074).
--
-- Karim offre des boucles d'oreilles à sa sœur : « c'est un cadeau, ne lui
-- dites pas le prix ». Le bordereau « à coller sur le colis » portait
-- « À encaisser 30,500 TND », et sa phrase juste au-dessus : Rim lisait tout.
-- À la commande, rien ne lui avait dit non plus que c'est Rim, qui reçoit,
-- que le livreur ferait payer.
--
--   · `commandes.cadeau`, et `cadeau_mot`, un mot à joindre. Coché par le
--     client à la commande (réglage `commande.cadeau`, éteint d'office), ou
--     par l'équipe sur la commande, réglage ou pas : au téléphone, dans une
--     note, on le lui dit (`gestion_cadeau`).
--   · l'étiquette d'un cadeau ne dit ni le montant, ni le contenu, ni la
--     phrase du client ; le livreur, lui, a tout dans sa tournée, avec
--     « Cadeau : ne pas parler du prix ». Le papier du colis n'a pas de prix.
--   · `commandes.note_au_livreur` : la note d'un client est souvent pour la
--     boutique. Les bordereaux la montrent avant d'imprimer, et on peut
--     l'ôter de l'étiquette et de la tournée (`gestion_note_livreur`).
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

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('commande.cadeau', 'booleen', null, 'false', 'commande', null, true, 'Commander pour offrir',
   'Oui = à la commande, le client peut cocher « C''est un cadeau » et écrire un mot à joindre : ni l''étiquette ni le papier du colis ne disent le prix, le livreur a le montant sur sa tournée. Non = la case n''apparaît pas ; vous pouvez quand même marquer une commande « cadeau » vous-même.', 9);

alter table public.commandes
  add column cadeau boolean not null default false,
  add column cadeau_mot text,
  add column note_au_livreur boolean not null default true,
  add constraint commandes_cadeau_mot check (cadeau_mot is null or (cadeau and char_length(cadeau_mot) between 1 and 300));
comment on column public.commandes.cadeau is 'Un cadeau : ni prix, ni contenu, ni phrase du client sur l''étiquette ; le papier du colis n''a pas de prix.';
comment on column public.commandes.cadeau_mot is 'Le mot à joindre, imprimé sur le papier sans prix.';
comment on column public.commandes.note_au_livreur is 'La note du client va au livreur (étiquette, tournée), sauf si l''équipe l''en a ôtée.';

-- ---------------------------------------------------------------------
-- À la commande : la case, si la boutique la propose
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)',
  $a$  v_qui       jsonb := '{}'::jsonb;
$a$, $b$  v_qui       jsonb := '{}'::jsonb;
  -- Un cadeau, si la boutique le propose (…_cadeau) : sinon la case n'existe pas, et rien ne s'en écrit.
  v_cadeau    boolean := coalesce((private.reglage(p_boutique_id, 'commande.cadeau'))::boolean, false) and coalesce(p_livraison ->> 'cadeau' = 'true', false);
  v_mot       text := case when v_cadeau then nullif(btrim(p_livraison ->> 'cadeau_mot'), '') end;
$b$,
  $a$    raise exception 'La note compte 500 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;
$a$, $b$    raise exception 'La note compte 500 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;
  if char_length(coalesce(v_mot, '')) > 300 then
    raise exception 'Le mot à joindre compte 300 caractères au plus' using errcode = 'check_violation', hint = 'contact';
  end if;
$b$,
  $a$    transporteur, note_client, jeton_suivi_hash, conditions_acceptees, lieu_id)
$a$, $b$    transporteur, note_client, cadeau, cadeau_mot, jeton_suivi_hash, conditions_acceptees, lieu_id)
$b$,
  $a$'livraison.transporteur') #>> '{}'), '') end, v_note,
$a$, $b$'livraison.transporteur') #>> '{}'), '') end, v_note, v_cadeau, v_mot,
$b$);

-- Sa page de fin le lui confirme.
select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
  $a$    'note_client',   c.note_client,
$a$, $b$    'note_client',   c.note_client,
    'cadeau',        c.cadeau, 'cadeau_mot', c.cadeau_mot,
$b$);

-- ---------------------------------------------------------------------
-- L'équipe : la fiche, les bordereaux, la liste
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$'consigne_livreur', c.consigne_livreur,
$a$, $b$'consigne_livreur', c.consigne_livreur,
    'cadeau', c.cadeau, 'cadeau_mot', c.cadeau_mot, 'note_au_livreur', c.note_au_livreur,
$b$);
select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  $a$'note_client', c.note_client, 'consigne', c.consigne_livreur,
$a$, $b$'note_client', c.note_client, 'consigne', c.consigne_livreur,
               'cadeau', c.cadeau, 'cadeau_mot', c.cadeau_mot, 'note_au_livreur', c.note_au_livreur,
$b$);
select pg_temp.retouche('public.gestion_signes(uuid, text[])',
  $a$          case when c.echange_de is not null then 'echange' end,
$a$, $b$          case when c.echange_de is not null then 'echange' end,
          case when c.cadeau and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') then 'cadeau' end,
$b$);

-- La pièce échangée part chez la même personne, avec la note du client : elle reste un cadeau. Son mot, lui, est déjà lu.
select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$livraison_telephone, note_client, consigne_livreur, note_interne,$a$, $b$livraison_telephone, note_client, consigne_livreur, cadeau, note_au_livreur, note_interne,$b$,
  $a$then v_c.consigne_livreur end, v_note,$a$, $b$then v_c.consigne_livreur end, v_mode = 'envoi' and v_c.cadeau, v_c.note_au_livreur, v_note,$b$);

-- « C'est un cadeau », dit au téléphone ou dans une note : l'équipe le coche, écrit le mot, ou l'enlève.
create function public.gestion_cadeau(p_boutique_id uuid, p_numero text, p_cadeau boolean, p_mot text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c   public.commandes;
  v_mot text := case when p_cadeau then nullif(btrim(p_mot), '') end;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', null);
  if v_c.statut in ('refusee', 'annulee') then
    raise exception 'Cette commande est close : rien ne part' using errcode = 'check_violation', hint = 'cadeau';
  end if;
  if char_length(coalesce(v_mot, '')) > 300 then
    raise exception 'Le mot à joindre compte 300 caractères au plus' using errcode = 'check_violation', hint = 'cadeau';
  end if;
  update public.commandes set cadeau = coalesce(p_cadeau, false), cadeau_mot = v_mot where boutique_id = p_boutique_id and id = v_c.id;
end;
$$;
revoke execute on function public.gestion_cadeau(uuid, text, boolean, text) from public, anon, service_role;
grant execute on function public.gestion_cadeau(uuid, text, boolean, text) to authenticated;

-- La note du client, pour le livreur ou pour la boutique seulement.
create function public.gestion_note_livreur(p_boutique_id uuid, p_numero text, p_au_livreur boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', null);
  if v_c.note_client is null then
    raise exception 'Cette commande n''a pas de note du client' using errcode = 'check_violation', hint = 'note';
  end if;
  update public.commandes set note_au_livreur = coalesce(p_au_livreur, true) where boutique_id = p_boutique_id and id = v_c.id;
end;
$$;
revoke execute on function public.gestion_note_livreur(uuid, text, boolean) from public, anon, service_role;
grant execute on function public.gestion_note_livreur(uuid, text, boolean) to authenticated;
