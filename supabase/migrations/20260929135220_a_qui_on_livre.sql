-- =====================================================================
-- À QUI ON LIVRE : LE NOM, LE TÉLÉPHONE, ET CELUI QUI REÇOIT
-- =====================================================================
-- Bêta (Slim S015 S018, Hajer H007 H016 H019 H033) : un chiffre faux dans
-- le téléphone, et ni la boutique ni la cliente ne pouvaient le corriger ;
-- l'appel, le message tout écrit, le bordereau et la tournée partaient
-- chez un inconnu. Un cadeau pour la belle-mère, et « Appeler Zohra »
-- appelait celle qui l'offrait.
--
--   · commandes.livraison_nom, livraison_telephone : qui reçoit le colis,
--     quand ce n'est pas qui l'a commandé. contact_* reste qui commande
--     (l'appel de confirmation, le suivi) ; le livreur a l'autre ;
--   · la boutique corrige les deux, jusqu'à ce que le colis soit livré
--     (gestion_modifier_contact) ; la fiche du client suit ;
--   · le client aussi, tant que rien n'est confirmé : depuis son compte,
--     ou de la page qui suit sa commande (corriger_commande_passee, le
--     jeton de son navigateur). Pas depuis le suivi par numéro : on y
--     entre avec ce téléphone ;
--   · corrigée d'où que ce soit, elle le lui dit par e-mail : qui connaît
--     son téléphone et devine un numéro ne détourne plus un colis en
--     silence ;
--   · son carnet d'adresses ne change plus sans qu'il l'ait demandé.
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

alter table public.commandes
  add column livraison_nom text,
  add column livraison_telephone text,
  add constraint commandes_livraison_nom_check check (char_length(livraison_nom) between 2 and 80),
  add constraint commandes_livraison_telephone_check check (livraison_telephone ~ '^\+216[0-9]{8}$');
comment on column public.commandes.livraison_nom is 'Qui reçoit le colis, si ce n''est pas qui l''a commandé (contact_nom). Null : la même personne.';
comment on column public.commandes.livraison_telephone is 'Le téléphone que le livreur appelle, si ce n''est pas celui de la commande (contact_telephone). Null : le même.';

-- ---------------------------------------------------------------------
-- 1. Lire et vérifier ce qui est écrit de celui qui reçoit
-- ---------------------------------------------------------------------
-- { nom, telephone } propres ; null si c'est la même personne ; « raison » si c'est illisible.
create function private.qui_recoit(p_nom text, p_telephone text, p_contact_nom text, p_contact_telephone text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when char_length(x.nom) not between 2 and 80 then '{"raison": "recoit_nom"}'::jsonb
    when x.brut is not null and x.tel is null then '{"raison": "recoit_telephone"}'::jsonb
    else jsonb_strip_nulls(jsonb_build_object(
      'nom', nullif(x.nom, btrim(coalesce(p_contact_nom, ''))), 'telephone', nullif(x.tel, p_contact_telephone)))
  end
  from (select nullif(btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g')), '') as nom, nullif(btrim(coalesce(p_telephone, '')), '') as brut,
               private.telephone_tunisien(p_telephone) as tel) x;
$$;
revoke execute on function private.qui_recoit(text, text, text, text) from public, anon, authenticated, service_role;

-- « +216 98 204 517 », comme on le lit.
create function private.telephone_lisible(p_telephone text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(regexp_replace(p_telephone, '^\+216([0-9]{2})([0-9]{3})([0-9]{3})$', '+216 \1 \2 \3'), ''); $$;
revoke execute on function private.telephone_lisible(text) from public, anon, authenticated, service_role;

-- « Hajer M., +216 98 204 517 (reçoit : Zohra M., +216 55 310 882) »
create function private.contact_lisible(p_c public.commandes)
returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws(', ', p_c.contact_nom, private.telephone_lisible(p_c.contact_telephone))
         || coalesce(' (reçoit : ' || nullif(concat_ws(', ', p_c.livraison_nom, private.telephone_lisible(p_c.livraison_telephone)), '') || ')', '');
$$;
revoke execute on function private.contact_lisible(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Un autre téléphone : la commande, et la fiche du client
-- ---------------------------------------------------------------------
-- La fiche d'un compte ne bouge pas (il s'y connecte). Une fiche sans compte : la commande rejoint
-- celle du bon numéro s'il en a une ; sinon la fiche est corrigée quand elle n'a que cette commande,
-- et une neuve naît quand elle en a d'autres (l'ancien numéro est peut-être vraiment à quelqu'un).
create function private.change_telephone(p_c public.commandes, p_telephone text, p_boutique boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fiche  public.clients;
  v_autre  uuid;
  v_figee  boolean := p_c.mode_paiement = 'echeance' or exists (select 1 from public.skanfact_envois s
                        where s.boutique_id = p_c.boutique_id and s.commande_id = p_c.id and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null));
begin
  perform pg_advisory_xact_lock(hashtextextended('commande:' || p_c.boutique_id::text || ':' || p_telephone, 0));
  update public.commandes set contact_telephone = p_telephone where boutique_id = p_c.boutique_id and id = p_c.id;
  select * into v_fiche from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id for update;
  if v_fiche.id is null or v_fiche.user_id is not null or v_fiche.telephone = p_telephone then return; end if;

  -- De lui-même, un client ne rejoint que la fiche d'un numéro sans compte : personne ne met une commande dans le compte d'un autre.
  v_autre := case when p_boutique then private.fiche_du_numero(p_c.boutique_id, p_telephone)
                  else (select cl.id from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.user_id is null and cl.telephone = p_telephone order by cl.created_at limit 1) end;
  if v_autre is null and not exists (select 1 from public.commandes o where o.boutique_id = p_c.boutique_id and o.client_id = v_fiche.id and o.id <> p_c.id)
     and not exists (select 1 from public.devis d where d.boutique_id = p_c.boutique_id and d.client_id = v_fiche.id) then
    update public.clients set telephone = p_telephone where boutique_id = p_c.boutique_id and id = v_fiche.id;
    return;
  end if;
  -- Facturée, ou à régler plus tard : son compte chez la boutique est déjà écrit, elle y reste.
  if v_figee then return; end if;
  if v_autre is null then
    insert into public.clients (boutique_id, nom, telephone, email) values (p_c.boutique_id, p_c.contact_nom, p_telephone, p_c.contact_email) returning id into v_autre;
  end if;
  update public.commandes set client_id = v_autre where boutique_id = p_c.boutique_id and id = p_c.id;
  if p_c.echange_de is null then
    update public.clients set nb_commandes = greatest(0, nb_commandes - 1) where boutique_id = p_c.boutique_id and id = v_fiche.id;
    update public.clients set nb_commandes = nb_commandes + 1 where boutique_id = p_c.boutique_id and id = v_autre;
  end if;
end;
$$;
revoke execute on function private.change_telephone(public.commandes, text, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. La boutique corrige
-- ---------------------------------------------------------------------
create function public.gestion_modifier_contact(p_boutique_id uuid, p_numero text, p_contact jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_ap    public.commandes;
  v_nom   text := nullif(btrim(regexp_replace(coalesce(p_contact ->> 'nom', ''), '\s+', ' ', 'g')), '');
  v_tel   text := private.telephone_tunisien(p_contact ->> 'telephone');
  v_qui   jsonb;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Corriger le contact revient à qui confirme la commande' using errcode = 'insufficient_privilege', hint = 'role';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) for update;
  if not found then raise exception 'Commande introuvable' using errcode = 'no_data_found'; end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee', 'expediee') then return jsonb_build_object('ok', false, 'raison', 'finie'); end if;
  if v_c.sur_place then return jsonb_build_object('ok', false, 'raison', 'comptoir'); end if;
  if v_nom is null or char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;
  if v_tel is null then return jsonb_build_object('ok', false, 'raison', 'telephone'); end if;
  if v_nom <> v_c.contact_nom and exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
       and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  v_qui := case when v_c.mode_livraison = 'domicile' then private.qui_recoit(p_contact ->> 'recoit_nom', p_contact ->> 'recoit_telephone', v_nom, v_tel) else '{}'::jsonb end;
  if v_qui ? 'raison' then return jsonb_build_object('ok', false, 'raison', v_qui ->> 'raison'); end if;
  if (v_nom, v_tel, v_qui ->> 'nom', v_qui ->> 'telephone') is not distinct from (v_c.contact_nom, v_c.contact_telephone, v_c.livraison_nom, v_c.livraison_telephone) then
    return jsonb_build_object('ok', true, 'inchangee', true);
  end if;

  if v_tel <> v_c.contact_telephone then perform private.change_telephone(v_c, v_tel, true); end if;
  update public.commandes set contact_nom = v_nom, livraison_nom = v_qui ->> 'nom', livraison_telephone = v_qui ->> 'telephone'
   where boutique_id = p_boutique_id and id = v_c.id returning * into v_ap;
  -- Le même nom mal écrit sur sa fiche, s'il n'a pas de compte : corrigé aussi.
  update public.clients cl set nom = v_nom where cl.boutique_id = p_boutique_id and cl.id = v_ap.client_id and cl.user_id is null and cl.nom = v_c.contact_nom;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Contact corrigé : ' || private.contact_lisible(v_c) || ' → ' || private.contact_lisible(v_ap), private.auteur(),
          jsonb_build_object('quoi', 'contact', 'avant', private.contact_lisible(v_c), 'apres', private.contact_lisible(v_ap)));
  return jsonb_build_object('ok', true, 'inchangee', false, 'colis_cree', v_c.colis_reference is not null, 'partie', v_c.statut = 'expediee');
end;
$$;
comment on function public.gestion_modifier_contact(uuid, text, jsonb) is
  'Corrige qui commande (nom, telephone) et qui reçoit (recoit_nom, recoit_telephone ; vides : la même personne), jusqu''à la livraison. Le client est prévenu comme d''un changement d''adresse.';
revoke execute on function public.gestion_modifier_contact(uuid, text, jsonb) from public, anon;
grant  execute on function public.gestion_modifier_contact(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Le client corrige : le téléphone et celui qui reçoit aussi, et il en est prévenu
-- ---------------------------------------------------------------------
-- p_champs : « telephone » absent ou vide, il ne change pas ; « recoit_nom » et « recoit_telephone » absents, celui
-- qui reçoit non plus. « voie » (posée par la fonction qui appelle, jamais par le client) : compte, passee, suivi.
select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
  $a$  v_avant   text;
  v_apres   text;
begin
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  if char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;
$a$,
  $b$  v_avant   text;
  v_apres   text;
  v_voie    text := coalesce(p_champs ->> 'voie', 'compte');
  v_brut    text := nullif(btrim(coalesce(p_champs ->> 'telephone', '')), '');
  v_tel     text := p_c.contact_telephone;
  v_qui     jsonb := jsonb_strip_nulls(jsonb_build_object('nom', p_c.livraison_nom, 'telephone', p_c.livraison_telephone));
  v_ap      public.commandes;
  v_lieu    boolean;
begin
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  if char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;
  if v_brut is not null then
    v_tel := private.telephone_tunisien(v_brut);
    if v_tel is null then return jsonb_build_object('ok', false, 'raison', 'telephone'); end if;
    if v_tel <> p_c.contact_telephone then
      -- Au suivi par numéro, on est entré avec ce téléphone : il ne s'y change pas.
      if v_voie = 'suivi' then return jsonb_build_object('ok', false, 'raison', 'telephone_suivi'); end if;
      if exists (select 1 from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.telephone = v_tel and cl.niveau_risque = 'bloque') then
        return jsonb_build_object('ok', false, 'raison', 'telephone_refuse');
      end if;
    end if;
  end if;
  if p_c.mode_livraison = 'domicile' and (p_champs ? 'recoit_nom' or p_champs ? 'recoit_telephone') then
    v_qui := private.qui_recoit(p_champs ->> 'recoit_nom', p_champs ->> 'recoit_telephone', v_nom, v_tel);
    if v_qui ? 'raison' then return jsonb_build_object('ok', false, 'raison', v_qui ->> 'raison'); end if;
  end if;
$b$,
  $a$  if (v_nom, v_ligne1, v_ligne2, v_ville, v_gouv, v_cp)
     is not distinct from (p_c.contact_nom, p_c.livraison_ligne1,$a$,
  $b$  v_lieu := (v_ligne1, v_ligne2, v_ville, v_gouv, v_cp)
     is distinct from (p_c.livraison_ligne1, p_c.livraison_ligne2, p_c.livraison_ville, p_c.livraison_gouvernorat, p_c.livraison_code_postal);
  if (v_nom, v_tel, v_qui ->> 'nom', v_qui ->> 'telephone', v_ligne1, v_ligne2, v_ville, v_gouv, v_cp)
     is not distinct from (p_c.contact_nom, p_c.contact_telephone, p_c.livraison_nom, p_c.livraison_telephone, p_c.livraison_ligne1,$b$,
  $a$  v_avant := concat_ws(', ', p_c.contact_nom, p_c.livraison_ligne1,$a$,
  $b$  if v_tel <> p_c.contact_telephone then perform private.change_telephone(p_c, v_tel, false); end if;
  v_avant := concat_ws(', ', p_c.contact_nom, p_c.livraison_ligne1,$b$,
  $a$     set contact_nom = v_nom, livraison_ligne1$a$,
  $b$     set contact_nom = v_nom, livraison_nom = v_qui ->> 'nom', livraison_telephone = v_qui ->> 'telephone', livraison_ligne1$b$,
  $a$   where boutique_id = p_c.boutique_id and id = p_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
$a$,
  $b$   where boutique_id = p_c.boutique_id and id = p_c.id
  returning * into v_ap;
  -- Le téléphone, ou celui qui reçoit : écrits aussi ; rien que le contact, sans l'adresse qui n'a pas bougé.
  if not v_lieu or (v_ap.contact_telephone, v_ap.livraison_nom, v_ap.livraison_telephone) is distinct from (p_c.contact_telephone, p_c.livraison_nom, p_c.livraison_telephone) then
    v_avant := concat_ws(', ', private.contact_lisible(p_c), case when v_lieu then substr(v_avant, char_length(p_c.contact_nom) + 3) end);
    v_apres := concat_ws(', ', private.contact_lisible(v_ap), case when v_lieu then substr(v_apres, char_length(v_nom) + 3) end);
  end if;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
$b$,
  $a$|| ' → ' || private.montant_lisible(v_total) || ')' else '' end, null);$a$,
  $b$|| ' → ' || private.montant_lisible(v_total) || ')' else '' end, null,
          -- Il en est prévenu lui aussi (…_client_prevenu) : ce n'est pas toujours lui, au suivi par numéro.
          jsonb_build_object('quoi', case when v_lieu then 'adresse' else 'contact' end, 'par', 'client', 'voie', v_voie, 'avant', v_avant, 'apres', v_apres,
            'lieu_avant', case when v_lieu then concat_ws(', ', p_c.livraison_ville, (select nullif(g.nom_fr, p_c.livraison_ville) from public.gouvernorats g where g.code = p_c.livraison_gouvernorat)) end,
            'lieu_apres', case when v_lieu then concat_ws(', ', v_ville, (select nullif(g.nom_fr, v_ville) from public.gouvernorats g where g.code = v_gouv)) end,
            'total_avant', p_c.total_millimes, 'total_apres', v_total));$b$);

-- Le compte : la voie, et le carnet d'adresses seulement s'il l'a demandé (« carnet »).
select pg_temp.retouche('public.corriger_ma_commande(uuid, text, jsonb, boolean, bigint)',
  $a$private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb), p_simuler, p_total_attendu)$a$,
  $b$private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb) || '{"voie": "compte"}'::jsonb, p_simuler, p_total_attendu)$b$,
  $a$    -- Le carnet gardait l'adresse fausse, que la prochaine commande aurait reprise ; le nom du compte aussi.
$a$,
  $b$    -- Le carnet gardait l'adresse fausse, que la prochaine commande aurait reprise : corrigé avec elle s'il le demande
    -- (H033 : une seule commande livrée ailleurs, et son adresse à lui disparaissait). Le nom du compte aussi.
$b$,
  $a$     set nom_destinataire = v_ap.contact_nom, ligne1$a$,
  $b$     set nom_destinataire = coalesce(v_ap.livraison_nom, v_ap.contact_nom), ligne1$b$,
  $a$     where v_c.mode_livraison = 'domicile' and a.boutique_id$a$,
  $b$     where coalesce(p_champs ->> 'carnet', '') = 'oui' and v_c.mode_livraison = 'domicile' and a.boutique_id$b$,
  $a$and a.nom_destinataire = v_c.contact_nom and$a$,
  $b$and a.nom_destinataire = coalesce(v_c.livraison_nom, v_c.contact_nom) and$b$);

select pg_temp.retouche('public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint)',
  $a$private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb), p_simuler, p_total_attendu)$a$,
  $b$private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb) || '{"voie": "suivi"}'::jsonb, p_simuler, p_total_attendu)$b$);

-- De la page « Merci » : le jeton que son navigateur garde (celui de commande_suivie) vaut preuve.
create function public.corriger_commande_passee(p_boutique_id uuid, p_numero text, p_jeton text, p_champs jsonb, p_simuler boolean default true, p_total_attendu bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if coalesce(p_jeton, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select c.* into v_c from public.commandes c join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
   where c.boutique_id = p_boutique_id and c.numero = p_numero and c.jeton_suivi_hash = sha256(convert_to(p_jeton, 'UTF8')) for update of c;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  return private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb) || '{"voie": "passee"}'::jsonb, p_simuler, p_total_attendu);
end;
$$;
comment on function public.corriger_commande_passee(uuid, text, text, jsonb, boolean, bigint) is
  'Le client corrige sa commande juste après l''avoir passée, sans compte : le jeton de son navigateur fait foi. Appelée par le serveur de la vitrine.';
revoke execute on function public.corriger_commande_passee(uuid, text, text, jsonb, boolean, bigint) from public, anon, authenticated;
grant  execute on function public.corriger_commande_passee(uuid, text, text, jsonb, boolean, bigint) to service_role;

-- La boutique n'a pas à prévenir le client de ce qu'il a corrigé lui-même.
select pg_temp.retouche('private.a_dire_au_client(public.commandes)',
  $a$and e.detail ->> 'quoi' is not null
$a$,
  $b$and e.detail ->> 'quoi' is not null and e.detail ->> 'par' is distinct from 'client'
$b$);
-- Un SMS seulement quand ce n'est peut-être pas lui : une correction de son compte ne coûte rien à la boutique.
select pg_temp.retouche('private.changement_previent()',
  $a$  if v_canal in ('sms', 'whatsapp') then$a$,
  $b$  if v_canal in ('sms', 'whatsapp') and coalesce(new.detail ->> 'voie', 'suivi') = 'suivi' then$b$);
-- Qui l'a changé, et à quoi ça ressemble maintenant ; un contact ne se lit que dans son compte.
select pg_temp.retouche('private.changements_pour_acheteur(public.commandes, boolean)',
  $a$'le', e.created_at, 'quoi', x.quoi,$a$, $b$'le', e.created_at, 'quoi', x.quoi, 'par', e.detail ->> 'par',$b$,
  $a$'avant', case when x.quoi <> 'adresse' or p_complet$a$, $b$'avant', case when x.quoi not in ('adresse', 'contact') or p_complet$b$,
  $a$'apres', case when x.quoi <> 'adresse' or p_complet$a$, $b$'apres', case when x.quoi not in ('adresse', 'contact') or p_complet$b$);

-- ---------------------------------------------------------------------
-- 5. Commander pour quelqu'un d'autre : la vitrine, la saisie, l'échange
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)',
  $a$  v_magasin   uuid;
begin$a$,
  $b$  v_magasin   uuid;
  v_qui       jsonb := '{}'::jsonb;
begin$b$,
  $a$    if v_ville is null or char_length(v_ville) not between 2 and 80 then$a$,
  $b$    -- Celui qui reçoit, si ce n'est pas celui qui commande : le livreur l'appelle, lui.
    v_qui := private.qui_recoit(v_adresse ->> 'recoit_nom', v_adresse ->> 'recoit_telephone', v_nom, v_tel);
    if v_qui ? 'raison' then
      raise exception '%', case v_qui ->> 'raison' when 'recoit_nom' then 'Indiquez le nom de la personne qui reçoit' else 'Le téléphone de la personne qui reçoit : 8 chiffres' end
        using errcode = 'check_violation', hint = 'adresse';
    end if;
    if v_ville is null or char_length(v_ville) not between 2 and 80 then$b$,
  $a$    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$a$,
  $b$    livraison_nom, livraison_telephone, livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$b$,
  $a$    v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis$a$,
  $b$    v_qui ->> 'nom', v_qui ->> 'telephone', v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis$b$,
  -- Le carnet : l'adresse, au nom et au téléphone de qui y reçoit.
  $a$    values (p_boutique_id, v_client.id, v_nom, v_tel, v_ligne1,$a$,
  $b$    values (p_boutique_id, v_client.id, coalesce(v_qui ->> 'nom', v_nom), coalesce(v_qui ->> 'telephone', v_tel), v_ligne1,$b$,
  $a$            not exists (select 1 from public.adresses a
                        where$a$,
  $b$            -- L'adresse d'un cadeau n'est jamais la sienne par défaut.
            v_qui = '{}'::jsonb and not exists (select 1 from public.adresses a
                        where$b$);

select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  v_mode      text := coalesce(nullif(btrim(v_adresse ->> 'mode'), ''), 'domicile');$a$,
  $b$  v_mode      text := coalesce(nullif(btrim(v_adresse ->> 'mode'), ''), 'domicile');
  v_qui       jsonb := '{}'::jsonb;$b$,
  $a$    if v_ville is null or char_length(v_ville) not between 2 and 80 then$a$,
  $b$    v_qui := private.qui_recoit(v_adresse ->> 'recoit_nom', v_adresse ->> 'recoit_telephone', v_nom, v_tel);
    if v_qui ? 'raison' then
      raise exception '%', case v_qui ->> 'raison' when 'recoit_nom' then 'Indiquez le nom de la personne qui reçoit' else 'Le téléphone de la personne qui reçoit : 8 chiffres' end
        using errcode = 'check_violation', hint = 'recoit';
    end if;
    if v_ville is null or char_length(v_ville) not between 2 and 80 then$b$,
  $a$    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$a$,
  $b$    livraison_nom, livraison_telephone, livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$b$,
  $a$    v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis$a$,
  $b$    v_qui ->> 'nom', v_qui ->> 'telephone', v_ligne1, v_ligne2, v_ville, v_gouv, v_cp, coalesce(v_devis$b$);

-- L'échange part au même endroit, chez la même personne, avec le mot au livreur (Slim S014 : « appeler après 14 h »
-- restait sur la première commande) ; la note de l'échange se lit sur lui aussi (S023).
do $$
declare v_f text := (select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'gestion_echanger');
begin
  perform pg_temp.retouche(v_f,
    $a$    livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$a$,
    $b$    livraison_nom, livraison_telephone, note_client, consigne_livreur, note_interne, livraison_ligne1, livraison_ligne2, livraison_ville, livraison_gouvernorat, livraison_code_postal, livraison_zone_nom,
$b$,
    $a$         case when v_mode = 'envoi' then v_c.livraison_ligne1 end,$a$,
    $b$         case when v_mode = 'envoi' then v_c.livraison_nom end, case when v_mode = 'envoi' then v_c.livraison_telephone end,
         case when v_mode = 'envoi' then v_c.note_client end, case when v_mode = 'envoi' then v_c.consigne_livreur end, v_note,
         case when v_mode = 'envoi' then v_c.livraison_ligne1 end,$b$);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Ce qui se lit : le colis porte qui le reçoit
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  $a$'nom', c.contact_nom, 'telephone', c.contact_telephone,$a$,
  $b$'nom', coalesce(c.livraison_nom, c.contact_nom), 'telephone', coalesce(c.livraison_telephone, c.contact_telephone),
               -- Commandé par quelqu'un d'autre : le livreur sait qui appeler si personne n'ouvre.
               'commande_par', case when coalesce(c.livraison_nom, c.livraison_telephone) is not null then jsonb_build_object('nom', c.contact_nom, 'telephone', c.contact_telephone) end,$b$);

select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$    'livraison', jsonb_build_object(
      'ligne1', c.livraison_ligne1,$a$,
  $b$    'livraison', jsonb_build_object(
      'nom', c.livraison_nom, 'telephone', c.livraison_telephone, 'ligne1', c.livraison_ligne1,$b$);

select pg_temp.retouche('public.commande_suivie(uuid, text, text)',
  $a$    'livraison',     jsonb_build_object(
$a$,
  $b$    'corrigeable',   private.commande_incorrigeable(c) is null,
    'livraison',     jsonb_build_object(
                       'nom', c.livraison_nom, 'telephone', c.livraison_telephone, 'gouvernorat_code', c.livraison_gouvernorat,
$b$);

select pg_temp.retouche('public.mes_commandes(uuid, integer)',
  $a$jsonb_build_object('nom', c.contact_nom, 'ligne1'$a$,
  $b$jsonb_build_object('nom', c.contact_nom, 'telephone', c.contact_telephone, 'recoit_nom', c.livraison_nom, 'recoit_telephone', c.livraison_telephone, 'ligne1'$b$);

select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$        'livraison', jsonb_build_object('ligne1',$a$,
  $b$        'livraison', jsonb_build_object('nom', v_c.livraison_nom, 'telephone', v_c.livraison_telephone, 'ligne1',$b$);

-- Chercher « Zohra » : le livreur donne le nom et le numéro du colis.
select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $a$          or public.sans_accents(c.contact_nom) ilike '%' || public.sans_accents(v_q) || '%'$a$,
  $b$          or public.sans_accents(c.contact_nom) ilike '%' || public.sans_accents(v_q) || '%'
           or public.sans_accents(c.livraison_nom) ilike '%' || public.sans_accents(v_q) || '%'
           or (char_length(v_chiffres) >= 3 and c.livraison_telephone like '%' || v_chiffres || '%')$b$);
select pg_temp.retouche('public.gestion_encaissements(uuid, uuid)',
  $a$'numero', c.numero, 'client', c.contact_nom, 'ville'$a$,
  $b$'numero', c.numero, 'client', coalesce(c.livraison_nom, c.contact_nom), 'ville'$b$);
