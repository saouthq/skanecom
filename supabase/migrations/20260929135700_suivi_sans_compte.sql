-- =====================================================================
-- Le suivi sans compte ne change plus rien, et ne lit plus ce qui est privé
-- (alpha, clients N062). Les numéros de commande se suivent, et le téléphone
-- d'un proche se connaît : avec les deux, un inconnu a envoyé le colis de
-- Moncef à Sousse, et Moncef, sans e-mail, n'en a rien su. Il a aussi lu la
-- réponse de la boutique, qui citait sa rue.
--
-- 1. La commande d'un compte se corrige et s'annule connecté, avec un code :
--    au suivi, la base répond « connexion ».
-- 2. Sans compte (invité, commande prise au téléphone), corriger ou annuler
--    devient une DEMANDE, que la boutique applique d'un geste après avoir
--    rappelé le numéro qu'elle connaît. Rien ne change d'ici là.
-- 3. Qui reçoit le colis ne se change jamais au suivi : c'est la personne que
--    le livreur appelle.
-- 4. Le suivi dit qu'on a écrit et que la boutique a répondu, jamais quoi ; ni
--    le motif écrit d'une annulation, ni le code d'un avoir, qui se dépense.
-- 5. Ce qui est écrit au suivi se lit comme tel dans le backoffice : on
--    rappelle avant de s'y fier.
--
-- Le navigateur qui vient de commander garde ses droits
-- (public.corriger_commande_passee) ; relancer et laisser un message aussi.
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

-- ---------------------------------------------------------------------
-- Deux demandes de plus : corriger, annuler ; et d'où chacune vient
-- ---------------------------------------------------------------------
alter table public.commande_demandes drop constraint commande_demandes_genre_check;
alter table public.commande_demandes add constraint commande_demandes_genre_check
  check (genre in ('non_recue', 'retard', 'echange', 'relance', 'message', 'correction', 'a_corriger', 'a_annuler'));
alter table public.commande_demandes
  add column voie text check (voie in ('compte', 'suivi')),
  add column champs jsonb,
  add constraint commande_demandes_champs_check check ((champs is not null) = (genre = 'a_corriger'));
comment on column public.commande_demandes.voie is 'D''où il l''a dit : connecté (compte), ou au suivi avec le numéro et le téléphone (suivi), que d''autres peuvent connaître. Vide : avant cette migration.';
comment on column public.commande_demandes.champs is 'a_corriger : ce qu''il demande de corriger (nom, adresse, mode), appliqué par public.gestion_appliquer_demande.';

-- Cette commande est-elle à quelqu'un qui peut se connecter ?
create function private.commande_a_compte(p_c public.commandes)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.clients cl where cl.boutique_id = p_c.boutique_id and cl.id = p_c.client_id and cl.user_id is not null);
end;
$$;
revoke execute on function private.commande_a_compte(public.commandes) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Ce que le suivi montre
-- ---------------------------------------------------------------------
create function private.vue_du_suivi(p_boutique_id uuid, p_commande_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_c      public.commandes;
  v        jsonb := private.sans_lien_de_facture(private.commande_pour_acheteur(p_boutique_id, p_commande_id));
  v_compte boolean;
begin
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id;
  v_compte := private.commande_a_compte(v_c);
  v := (v - 'retractation_reponse' - 'retractation_reponses') || jsonb_build_object(
    -- Elle se corrige et s'annule connecté ; sans compte, on le demande à la boutique.
    'compte', v_compte,
    -- Où sa réponse se lit : son compte, l'e-mail reçu, sinon il l'appelle.
    'reponse_ou', case when v_compte then 'compte' when private.courriel_du_client(v_c) is not null then 'courriel' else 'boutique' end,
    -- Qu'il a écrit, qu'on lui a répondu : jamais les mots (une réponse citait sa rue).
    'demandes', coalesce((select jsonb_agg(d.x || jsonb_build_object('message', null, 'reponse', null, 'repondue', d.x ->> 'reponse' is not null) order by d.n)
                            from jsonb_array_elements(v -> 'demandes') with ordinality d(x, n)), '[]'::jsonb));
  if jsonb_typeof(v -> 'annulation') = 'object' then v := v #- '{annulation,motif}'; end if;
  -- Le code d'un avoir se dépense : il n'est pas à qui connaît un numéro.
  if jsonb_typeof(v -> 'rendu') = 'object' then v := v #- '{rendu,code}'; end if;
  if not v_compte then
    -- Il ne l'annule pas lui-même : « vous pourrez annuler à partir de… » serait faux.
    v := v || '{"annulable_des": null, "annulable_apres_relance": false}'::jsonb;
  end if;
  return v;
end;
$$;
revoke execute on function private.vue_du_suivi(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.suivre_commande(uuid, text, text)',
  $a$  return private.sans_lien_de_facture(private.commande_pour_acheteur(p_boutique_id, v_id));$a$,
  $b$  return private.vue_du_suivi(p_boutique_id, v_id);$b$);

-- ---------------------------------------------------------------------
-- Corriger : par le suivi, jamais qui reçoit ; par la boutique, à sa demande
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
  $a$  v_raison  text := private.commande_incorrigeable(p_c);$a$,
  -- Demandée au suivi, appliquée par la boutique : elle le peut jusqu'au départ, comme l'adresse qu'elle change elle-même.
  $b$  v_raison  text := case when p_champs ->> 'voie' is distinct from 'demande' then private.commande_incorrigeable(p_c)
                              when p_c.sur_place or p_c.statut not in ('recue', 'a_arbitrer', 'confirmee') then 'partie'
                              when private.deja_facturee(p_c.boutique_id, p_c.id) then 'facturee' end;$b$,
  $a$  if char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;$a$,
  $b$  if char_length(v_nom) not between 2 and 80 then return jsonb_build_object('ok', false, 'raison', 'nom'); end if;
  -- Celui que le livreur appelle ne se change pas avec un numéro et un téléphone (N062).
  if v_voie in ('suivi', 'demande') and (p_champs ? 'recoit_nom' or p_champs ? 'recoit_telephone') then return jsonb_build_object('ok', false, 'raison', 'recoit_suivi'); end if;$b$,
  $a$          'Corrigée par le client : ' || v_avant || ' → ' || v_apres$a$,
  $b$          case when v_voie = 'demande' then 'Corrigée à la demande du client : ' else 'Corrigée par le client : ' end || v_avant || ' → ' || v_apres$b$,
  $a$(total ' || private.montant_lisible(p_c.total_millimes) || ' → ' || private.montant_lisible(v_total) || ')' else '' end, null,$a$,
  $b$(total ' || private.montant_lisible(p_c.total_millimes) || ' → ' || private.montant_lisible(v_total) || ')' else '' end, case when v_voie = 'demande' then private.auteur() end,$b$,
  $a$  if v_livrer then perform private.lieu_des_livraisons(p_c.boutique_id, p_c.id); end if;$a$,
  $b$  if v_livrer then perform private.lieu_des_livraisons(p_c.boutique_id, p_c.id); end if;
  -- Appliquée par la boutique : elle n'a pas à se prévenir elle-même.
  if v_voie = 'demande' then return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes', v_total, 'frais_livraison_millimes', v_frais); end if;$b$);

-- Le client prévenu sur son téléphone, quand la boutique écrit des SMS : corrigée au suivi avant, à sa demande maintenant.
select pg_temp.retouche('private.changement_previent()',
  $a$coalesce(new.detail ->> 'voie', 'suivi') = 'suivi'$a$, $b$coalesce(new.detail ->> 'voie', 'suivi') in ('suivi', 'demande')$b$);

-- « Moncef Ayari, à livrer : 27 rue Ibn El Jazzar, 3100 Kairouan » : la demande, en une phrase.
create function private.correction_lisible(p_champs jsonb)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  return concat_ws(', ', nullif(btrim(coalesce(p_champs ->> 'nom', '')), ''),
    case when p_champs ->> 'mode' = 'domicile' then 'à livrer, au lieu du retrait' end,
    nullif(btrim(coalesce(p_champs ->> 'ligne1', '')), ''), nullif(btrim(coalesce(p_champs ->> 'ligne2', '')), ''),
    nullif(concat_ws(' ', nullif(btrim(coalesce(p_champs ->> 'code_postal', '')), ''), nullif(btrim(coalesce(p_champs ->> 'ville', '')), '')), ''),
    (select nullif(g.nom_fr, btrim(coalesce(p_champs ->> 'ville', ''))) from public.gouvernorats g where g.code = p_champs ->> 'gouvernorat'));
end;
$$;
revoke execute on function private.correction_lisible(jsonb) from public, anon, authenticated, service_role;

create or replace function public.corriger_commande_suivie(p_boutique_id uuid, p_numero text, p_telephone text, p_champs jsonb, p_simuler boolean default true, p_total_attendu bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Le même contrôle que le suivi, ses essais manqués compris (il lève « essais » au-delà).
  v_suivie jsonb := public.suivre_commande(p_boutique_id, p_numero, p_telephone);
  v_c      public.commandes;
  v_champs jsonb;
  v_res    jsonb;
begin
  if v_suivie is null then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select * into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = v_suivie ->> 'numero' for update;
  if private.commande_a_compte(v_c) then return jsonb_build_object('ok', false, 'raison', 'connexion'); end if;
  -- Sans compte : les mêmes contrôles, le même nouveau total, et rien d'écrit sur la commande.
  v_res := private.corrige_commande(v_c, coalesce(p_champs, '{}'::jsonb) || '{"voie": "suivi"}'::jsonb, true, null);
  if not (v_res ->> 'ok')::boolean or coalesce((v_res ->> 'inchangee')::boolean, false) then return v_res; end if;
  if p_simuler or p_total_attendu is distinct from (v_res ->> 'total_millimes')::bigint then return v_res || '{"demande": true}'::jsonb; end if;
  select coalesce(jsonb_object_agg(x.key, btrim(x.value)), '{}'::jsonb) into v_champs
    from jsonb_each_text(coalesce(p_champs, '{}'::jsonb)) x
   where x.key in ('nom', 'ligne1', 'ligne2', 'ville', 'gouvernorat', 'code_postal', 'mode') and btrim(x.value) <> '';
  -- Demandée deux fois : la dernière remplace l'autre, et la boutique n'est dérangée qu'une fois.
  insert into public.commande_demandes (boutique_id, commande_id, genre, message, champs, voie)
  values (p_boutique_id, v_c.id, 'a_corriger', left(private.correction_lisible(v_champs), 500), v_champs, 'suivi')
  on conflict (commande_id, genre) where traitee_le is null do update set message = excluded.message, champs = excluded.champs, cree_le = clock_timestamp();
  return jsonb_build_object('ok', true, 'enregistree', true, 'demande', true, 'total_millimes', v_c.total_millimes);
end;
$$;

-- ---------------------------------------------------------------------
-- Annuler : la même règle
-- ---------------------------------------------------------------------
create function private.refus_d_annulation(p_c public.commandes)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  return case when p_c.statut not in ('recue', 'a_arbitrer') then 'confirmee'
              when not private.annulable_en_principe(p_c) then 'payee'
              when coalesce(private.annulable_des(p_c), 'infinity'::timestamptz) > now() then 'reglage' end;
end;
$$;
revoke execute on function private.refus_d_annulation(public.commandes) from public, anon, authenticated, service_role;

create or replace function private.annuler_par_client(p_c public.commandes, p_motif text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raison text := private.refus_d_annulation(p_c);
begin
  if p_c.statut = 'annulee' then return jsonb_build_object('ok', true, 'deja', true); end if;
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  update public.commandes set statut = 'annulee', motif_annulation = p_motif where boutique_id = p_c.boutique_id and id = p_c.id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.annuler_suivie(p_boutique_id uuid, p_numero text, p_telephone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Le même contrôle que le suivi, ses essais manqués compris (il lève « essais » au-delà).
  v_suivie jsonb := public.suivre_commande(p_boutique_id, p_numero, p_telephone);
  v_c      public.commandes;
  v_raison text;
begin
  if v_suivie is null then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_suivie ->> 'numero' for update;
  if v_c.statut = 'annulee' then return jsonb_build_object('ok', true, 'deja', true); end if;
  if private.commande_a_compte(v_c) then return jsonb_build_object('ok', false, 'raison', 'connexion'); end if;
  v_raison := private.refus_d_annulation(v_c);
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  insert into public.commande_demandes (boutique_id, commande_id, genre, voie) values (p_boutique_id, v_c.id, 'a_annuler', 'suivi')
  on conflict (commande_id, genre) where traitee_le is null do nothing;
  return jsonb_build_object('ok', true, 'demande', true);
end;
$$;

-- ---------------------------------------------------------------------
-- Les autres demandes gardent d'où elles viennent
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.demander_suivie(uuid, text, text, jsonb)',
  $a$private.demande_client(v_c, coalesce(p_champs, '{}'::jsonb))$a$, $b$private.demande_client(v_c, coalesce(p_champs, '{}'::jsonb) || '{"voie": "suivi"}'::jsonb)$b$);
select pg_temp.retouche('private.demande_client(public.commandes, jsonb)',
  $a$    update public.commande_demandes d set message = d.message || E'\n' || v_mot$a$,
  -- Une suite écrite au suivi, sous un message de son compte : l'ensemble se vérifie.
  $b$    update public.commande_demandes d set message = d.message || E'\n' || v_mot, voie = case when p_champs ->> 'voie' = 'suivi' then 'suivi' else d.voie end$b$,
  $a$  insert into public.commande_demandes (boutique_id, commande_id, genre, ligne_id, variante_id, quantite, message)
  values (p_c.boutique_id, p_c.id, v_genre, v_ligne, v_voulue, v_quantite, v_mot)$a$,
  $b$  insert into public.commande_demandes (boutique_id, commande_id, genre, ligne_id, variante_id, quantite, message, voie)
  values (p_c.boutique_id, p_c.id, v_genre, v_ligne, v_voulue, v_quantite, v_mot, case when p_champs ->> 'voie' = 'suivi' then 'suivi' else 'compte' end)$b$);

-- Il s'est manifesté : la commande revient dans « le prochain appel ».
select pg_temp.retouche('private.s_est_manifeste(uuid, uuid, timestamptz)',
  $a$('relance', 'message', 'correction')$a$, $b$('relance', 'message', 'correction', 'a_corriger', 'a_annuler')$b$);
-- Livrée, refusée ou annulée : il n'y a plus rien à corriger ni à annuler.
select pg_temp.retouche('private.relance_servie()',
  $a$    v_genres := v_genres || '{message}'::text[];
  end if;$a$, $b$    v_genres := v_genres || '{message}'::text[];
    if to_jsonb(new) ->> 'statut' <> 'confirmee' then v_genres := v_genres || '{a_corriger,a_annuler}'::text[]; end if;
  end if;$b$);
-- Lue sans l'appliquer (« ce n'était pas lui ») : elle se referme sans un mot au client.
select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
  $a$v_d.genre not in ('message', 'correction')$a$, $b$v_d.genre not in ('message', 'correction', 'a_corriger', 'a_annuler')$b$);

-- Sans compte, « il la lit sur sa commande » serait faux : l'écran dit où elle se lit.
select pg_temp.retouche('public.gestion_repondre_demande(uuid, uuid, text, text)',
  $a$'courriel', v_a is not null)$a$, $b$'courriel', v_a is not null, 'compte', private.commande_a_compte(v_c))$b$);

-- Ce que l'équipe en lit : d'où elle vient, ce qu'elle changerait, et où il lira la réponse.
select pg_temp.retouche('public.gestion_demandes_commande(uuid, text)',
  $a$             'courriel', private.courriel_du_client(c) is not null)$a$,
  $b$             'courriel', private.courriel_du_client(c) is not null, 'compte', private.commande_a_compte(c), 'voie', d.voie,
             'effet', case when d.genre = 'a_corriger' and d.traitee_le is null
                           then private.corrige_commande(c, d.champs || '{"voie": "demande"}'::jsonb, true, null) end)$b$);

-- ---------------------------------------------------------------------
-- « C'est bien lui : appliquer »
-- ---------------------------------------------------------------------
create function public.gestion_appliquer_demande(p_boutique_id uuid, p_demande_id uuid, p_vue_le timestamptz, p_total_attendu bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d   public.commande_demandes;
  v_c   public.commandes;
  v_res jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id and d.genre in ('a_corriger', 'a_annuler') for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id for update;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
  if v_d.traitee_le is not null then
    raise exception 'Un collègue s''en est déjà occupé' using errcode = 'check_violation', hint = 'deja';
  end if;
  -- Redemandée autrement pendant l'appel : on n'applique que ce qu'on a lu au client.
  if p_vue_le is distinct from v_d.cree_le then
    raise exception 'La demande a changé entre-temps : relisez-la avant de l''appliquer' using errcode = 'check_violation', hint = 'change';
  end if;
  if v_d.genre = 'a_annuler' then
    if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
      raise exception 'Cette commande ne s''annule plus ainsi : regardez où elle en est' using errcode = 'check_violation', hint = 'etape';
    end if;
    update public.commande_demandes set traitee_le = now(), traitee_par = auth.uid(), issue = 'acceptee' where boutique_id = p_boutique_id and id = v_d.id;
    update public.commandes set statut = 'annulee', motif_annulation = 'Annulée par le client, au suivi : vérifié avec lui' where boutique_id = p_boutique_id and id = v_c.id;
  else
    v_res := private.corrige_commande(v_c, v_d.champs || '{"voie": "demande"}'::jsonb, false, p_total_attendu);
    if not (v_res ->> 'ok')::boolean then return v_res; end if;
    if not (v_res ->> 'enregistree')::boolean then
      raise exception 'Le total a changé entre-temps : relisez-le avant d''appliquer' using errcode = 'check_violation', hint = 'change';
    end if;
    update public.commande_demandes set traitee_le = now(), traitee_par = auth.uid(), issue = 'acceptee' where boutique_id = p_boutique_id and id = v_d.id;
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.demande_appliquee', v_c.numero, null, jsonb_build_object('genre', v_d.genre));
  return jsonb_build_object('ok', true, 'numero', v_c.numero, 'genre', v_d.genre);
end;
$$;
comment on function public.gestion_appliquer_demande(uuid, uuid, timestamptz, bigint) is
  'Applique une correction ou une annulation demandée au suivi sans compte, une fois le client rappelé (…_suivi_sans_compte).';
revoke execute on function public.gestion_appliquer_demande(uuid, uuid, timestamptz, bigint) from public, anon;
grant execute on function public.gestion_appliquer_demande(uuid, uuid, timestamptz, bigint) to authenticated, service_role;
