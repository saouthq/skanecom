-- =====================================================================
-- Une boutique suspendue ou fermée garde ses clients (alpha, clients N070,
-- console N106). Karim vient annuler deux commandes de 256 dinars, le jour
-- où on lui avait promis qu'il le pourrait : la vitrine est suspendue, il ne
-- trouve ni bouton, ni compte, ni numéro. Trois semaines enfermé.
--
-- La vitrine ferme, pas ce que le client a déjà : son suivi avec les mêmes
-- droits, son compte (commandes, adresses, données), le SAV, sa facture.
-- Rien ne s'achète : catalogue, panier, devis, compte professionnel restent
-- fermés. Fermée pour de bon, une commande pas encore confirmée s'annule
-- tout de suite : attendre un jour la réponse à une relance n'a plus de sens.
--
-- Ce qui ne se montre pas :
--   · une boutique en préparation, ou jamais ouverte et sans commande : rien ;
--   · suspendue pour fraude (« securite ») : ni son numéro, ni son logo ;
--     c'est SkanEcom qu'on appelle. La raison reste
--     écrite quand elle ferme ensuite pour de bon (elle s'effaçait).
-- Une boutique en pause (maintenance) après avoir ouvert : la même chose.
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

-- Ses clients y ont encore leurs droits : ouverte, ou fermée après avoir servi.
create function private.boutique_suivie(p_boutique_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from plateforme.boutiques b
                  where b.id = p_boutique_id
                    and (b.statut = 'active'
                         or (b.statut in ('suspendue', 'fermee')
                             and (b.ouverte_le is not null or exists (select 1 from public.commandes c where c.boutique_id = b.id)))));
end;
$$;
revoke execute on function private.boutique_suivie(uuid) from public, anon, authenticated, service_role;
comment on function private.boutique_suivie(uuid) is
  'Un client y retrouve-t-il ses commandes et son compte ? Ouverte, ou suspendue ou fermée après avoir servi. Jamais en préparation.';

-- ---------------------------------------------------------------------
-- Ce qu'un client lit et fait encore, vitrine fermée
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.suivre_commande(uuid, text, text)',
  $a$if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut in ('active', 'suspendue', 'fermee')) then$a$,
  $b$if not private.boutique_suivie(p_boutique_id) then$b$);

select pg_temp.retouche('public.mes_commandes(uuid, integer)',
  $a$
    join plateforme.boutiques b on b.id = c.boutique_id and b.statut = 'active'
    where auth.uid() is not null$a$,
  $b$
    where auth.uid() is not null
      and private.boutique_suivie(p_boutique_id)$b$);

select pg_temp.retouche('public.mes_avoirs(uuid)',
  $a$join plateforme.boutiques b on b.id = cl.boutique_id and b.statut = 'active'$a$,
  $b$join plateforme.boutiques b on b.id = cl.boutique_id and private.boutique_suivie(b.id)$b$);

select pg_temp.retouche('public.mes_messages(uuid)',
  $a$join plateforme.boutiques b on b.id = p_boutique_id and b.statut = 'active'$a$,
  $b$join plateforme.boutiques b on b.id = p_boutique_id and private.boutique_suivie(b.id)$b$);

-- Ses adresses, son nom, son numéro (et la demande de compte pro, qui revérifie elle-même que la boutique est ouverte).
select pg_temp.retouche('private.mon_client(uuid, text)',
  $a$if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active') then$a$,
  $b$if not private.boutique_suivie(p_boutique_id) then$b$);

-- Une panne sur un article livré avant la fermeture : la garantie court toujours.
select pg_temp.retouche('public.sav_demander(uuid, text, uuid, text, text, integer, text)',
  $a$if not exists (select 1 from plateforme.boutiques b where b.id = p_boutique_id and b.statut = 'active')$a$,
  $b$if not private.boutique_suivie(p_boutique_id)$b$);

-- Fermée pour de bon : il n'attend plus un jour que sa relance reste sans réponse.
select pg_temp.retouche('private.annulable_des(public.commandes)',
  $a$    when coalesce((private.reglage(p_c.boutique_id, 'commande.annulation_client') #>> '{}')::boolean, false) then p_c.created_at$a$,
  $b$    when coalesce((private.reglage(p_c.boutique_id, 'commande.annulation_client') #>> '{}')::boolean, false)
      or exists (select 1 from plateforme.boutiques b where b.id = p_c.boutique_id and b.statut = 'fermee') then p_c.created_at$b$);

-- ---------------------------------------------------------------------
-- Son code de connexion part encore, pour qui a une fiche ici
-- ---------------------------------------------------------------------
create function private.client_connu(p_boutique_id uuid, p_telephone text, p_email text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_tel   text := private.telephone_tunisien(p_telephone);
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), ''));
begin
  return (v_tel is not null and (exists (select 1 from public.clients c where c.boutique_id = p_boutique_id and c.telephone = v_tel)
                                 or exists (select 1 from public.commandes o where o.boutique_id = p_boutique_id and o.contact_telephone = v_tel)))
      or (v_email is not null and (exists (select 1 from public.clients c where c.boutique_id = p_boutique_id and lower(c.email) = v_email)
                                   or exists (select 1 from public.clients c join auth.users u on u.id = c.user_id where c.boutique_id = p_boutique_id and lower(u.email) = v_email)
                                   or exists (select 1 from public.commandes o where o.boutique_id = p_boutique_id and lower(o.contact_email) = v_email)));
end;
$$;
revoke execute on function private.client_connu(uuid, text, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.vitrine_annoncer_sms(uuid, text, boolean)',
  $a$b.statut <> 'fermee') then$a$,
  $b$(b.statut <> 'fermee' or (private.boutique_suivie(b.id) and private.client_connu(b.id, p_telephone, null)))) then$b$);
select pg_temp.retouche('public.vitrine_annoncer_courriel(uuid, text, boolean, text)',
  $a$b.statut <> 'fermee') then$a$,
  $b$(b.statut <> 'fermee' or (private.boutique_suivie(b.id) and private.client_connu(b.id, null, p_email)))) then$b$);

-- ---------------------------------------------------------------------
-- La raison d'une suspension reste quand la boutique ferme
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.console_changer_statut(uuid, uuid, text)',
  $a$suspension_motif   = case when p_statut = 'suspendue' then suspension_motif end,$a$,
  $b$suspension_motif   = case when p_statut in ('suspendue', 'fermee') then suspension_motif end,$b$);

-- ---------------------------------------------------------------------
-- La page « fermée », et le cadre des pages qui restent
-- ---------------------------------------------------------------------
create or replace function public.boutique_non_servie(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_b      plateforme.boutiques;
  v_fraude boolean;
begin
  select * into v_b from plateforme.boutiques b where b.slug = lower(btrim(p_slug));
  if v_b.id is null or v_b.statut not in ('suspendue', 'fermee') or not private.boutique_suivie(v_b.id) then return null; end if;
  -- Suspendue pour fraude : on ne renvoie personne vers son numéro.
  v_fraude := coalesce(v_b.suspension_motif = 'securite', false);
  return jsonb_build_object(
    'id', v_b.id, 'slug', v_b.slug, 'nom', v_b.nom, 'statut', v_b.statut::text, 'fraude', v_fraude,
    'telephone', case when not v_fraude then nullif(btrim(coalesce(private.reglage(v_b.id, 'contact.telephone') #>> '{}', '')), '') end,
    'whatsapp', case when not v_fraude then nullif(btrim(coalesce(private.reglage(v_b.id, 'contact.whatsapp') #>> '{}', '')), '') end,
    'email', case when not v_fraude then nullif(btrim(coalesce(private.reglage(v_b.id, 'legal.email') #>> '{}', '')), '') end,
    -- Des comptes, ou seulement le suivi par numéro (« commander sans compte »).
    'comptes', coalesce((private.reglage(v_b.id, 'compte.obligatoire') #>> '{}')::boolean, true),
    'en_cours', exists (select 1 from public.commandes c
                          where c.boutique_id = v_b.id and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')));
end;
$$;
comment on function public.boutique_non_servie(text) is
  'La page d''une boutique suspendue ou fermée : de quoi la joindre (jamais si c''est pour fraude), et s''il reste des commandes à suivre. Rien pour une boutique jamais ouverte.';

-- Ce que les pages du client (suivi, compte, facture, conditions) savent d'une boutique fermée ou en pause : son nom, ses
-- couleurs, ses règles de commande et de retour. Ni rayons, ni accueil, ni annonce, ni pixel : rien ne s'y vend.
create function public.boutique_fermee_cadre(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_b       plateforme.boutiques;
  v_config  jsonb;
  v_fraude  boolean;
  v_etat    text;
begin
  select * into v_b from plateforme.boutiques b where b.slug = lower(btrim(p_slug));
  if v_b.id is null or not private.boutique_suivie(v_b.id) then return null; end if;
  v_etat := case when v_b.statut <> 'active' then v_b.statut::text
                 when v_b.ouverte_le is not null and exists (select 1 from plateforme.maintenances m where m.boutique_id = v_b.id) then 'pause' end;
  if v_etat is null then return null; end if;
  v_fraude := coalesce(v_b.suspension_motif = 'securite', false);
  v_config := private.configuration_boutique(v_b.id);
  return private.cadre_boutique(v_b.id) || jsonb_build_object(
    'fermee', jsonb_build_object('etat', v_etat, 'fraude', v_fraude),
    'configuration', jsonb_build_object(
      'reglages', coalesce((select jsonb_object_agg(r.key, r.value) from jsonb_each(v_config -> 'reglages') r
                             where r.key ~ '^(compte|commande|livraison|paiement|retrait|sav)\.' or (not v_fraude and r.key ~ '^(contact|legal)\.')), '{}'::jsonb),
      'modules', coalesce((select jsonb_agg(m) from jsonb_array_elements_text(v_config -> 'modules') m where m in ('sav', 'retrait_magasin')), '[]'::jsonb)),
    -- Le logo peut être ce qui l'a fait suspendre.
    'theme', (select to_jsonb(t) - 'boutique_id' - 'updated_by' - 'sections' - 'textes'
                     || case when v_b.suspension_motif in ('securite', 'contenu') then '{"logo_chemin": null, "monogramme_chemin": null, "favicon_chemin": null}'::jsonb else '{}'::jsonb end
                from public.themes t where t.boutique_id = v_b.id),
    'categories', '[]'::jsonb, 'pages', '[]'::jsonb, 'conseils', 0, 'demonstration', false)
    || case when v_fraude then '{"magasins": []}'::jsonb else '{}'::jsonb end;
end;
$$;
comment on function public.boutique_fermee_cadre(text) is
  'Le cadre des pages qu''un client garde quand la vitrine est suspendue, fermée ou en pause. null : ouverte, en préparation, ou jamais ouverte.';
revoke execute on function public.boutique_fermee_cadre(text) from public;
grant  execute on function public.boutique_fermee_cadre(text) to anon, authenticated, service_role;

-- En pause : une boutique qui avait déjà ouvert laisse ses clients entrer.
select pg_temp.retouche('public.maintenance_etat()',
  $a$'message', x.message, 'depuis', x.depuis,$a$, $b$'message', x.message, 'depuis', x.depuis, 'ouverte', b.ouverte_le is not null,$b$);

-- Le lien d'une facture s'ouvre de nouveau : le commerçant suspendu, qui finit ses commandes, peut l'envoyer.
select pg_temp.retouche('public.gestion_facture(uuid, text)',
  $a$(select b.statut = 'active' from plateforme.boutiques b where b.id = p_boutique_id)$a$, $b$private.boutique_suivie(p_boutique_id)$b$);
select pg_temp.retouche('public.facture_courriel(uuid, text)', $a$'ouverte', b.statut = 'active'$a$, $b$'ouverte', private.boutique_suivie(b.id)$b$);
