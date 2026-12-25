-- =====================================================================
-- Ce qui s'écrit au suivi, sans se connecter, ne s'écrit plus au nom du
-- client (alpha, clients N079 ; Nadia N114).
--
-- Un inconnu a le numéro de commande de Ridha et son téléphone. Au suivi, il
-- écrit « Finalement annulez tout, merci. » Le compte de Ridha disait « vous
-- avez écrit à la boutique », l'e-mail reçu par la commerçante ne disait pas
-- d'où venait le mot, et l'avertissement de la fiche s'effaçait une fois la
-- réponse donnée. Un cadeau de l'Aïd a failli être perdu.
--
-- La base savait (commande_demandes.voie), et ne le disait qu'à la fiche :
--  · la voie part maintenant avec la demande : dans le compte du client, au
--    suivi, dans l'e-mail et la notification de l'équipe, dans l'e-mail qui
--    porte la réponse, dans les listes, avant et après la réponse ;
--  · deux voies dans un même message ne se mélangent plus : la suite dit d'où
--    elle vient, et la boutique est prévenue de nouveau ;
--  · annulée sur une demande du suivi, on ne lui écrit plus « à votre
--    demande » ni « annulée par vous » ;
--  · le client en est prévenu tout de suite, sans les mots écrits (réglage
--    commande.prevenir_demande, ÉTEINT dans les boutiques d'aujourd'hui,
--    allumé dans celles qu'on ouvrira) ;
--  · et ce qu'il a demandé (ou qu'un autre a demandé pour lui) se retire :
--    « Je n'en veux plus » ne se reprenait que par un message (clients N082).
--
-- Un code par SMS avant d'écrire réglerait tout : il attend un vrai
-- fournisseur de SMS.
-- Les clés s'ajoutent : une application d'avant ne les lit pas.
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
-- 1. Le réglage, et les files
-- ---------------------------------------------------------------------
insert into plateforme.reglages_catalogue (cle, type_valeur, defaut, groupe, public, position, libelle_fr, description_fr) values
  ('commande.prevenir_demande', 'booleen', 'false', 'commande', false, 12, 'Prévenir d''une demande faite sans se connecter',
   'Oui = quand quelqu''un écrit, demande une annulation ou une correction depuis « Suivre ma commande », sans se connecter, le client reçoit aussitôt un message : « Une demande vient d''être faite sur votre commande. Ce n''est pas vous ? » Les mots écrits n''y sont pas. Il part par les voies allumées au-dessus (e-mail, SMS, WhatsApp ; un SMS par jour au plus). Non = rien ne part : sa page et votre fiche le disent.');

alter table public.courriels_commandes drop constraint courriels_commandes_evenement_check;
alter table public.courriels_commandes add constraint courriels_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'avoir', 'appel_manque', 'rendu', 'sav',
                       'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande', 'retard', 'refusee', 'retour_annule', 'echeance_bientot', 'echeance_passee',
                       'demande_suivi'));
alter table public.messages_commandes drop constraint messages_commandes_evenement_check;
alter table public.messages_commandes add constraint messages_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'appel_manque', 'retard', 'refusee', 'reponse', 'demande_suivi'));

-- Une boutique neuve : le client est prévenu d'office, comme de ses étapes (…_premiers_pas).
select pg_temp.retouche('public.console_creer_boutique(uuid, text, text, text, text, text, text)',
  $a$array['commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client']$a$,
  $b$array['commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client', 'commande.prevenir_demande']$b$,
  $a$  -- peut annuler tant que la boutique n'a pas confirmé.$a$,
  $b$  -- peut annuler tant que la boutique n'a pas confirmé ; et ce qui s'écrit à sa place au suivi, elle l'apprend.$b$);

-- Une demande retirée par qui l'a faite, ou par le client dont on se servait.
alter table public.commande_demandes drop constraint commande_demandes_issue_check;
alter table public.commande_demandes add constraint commande_demandes_issue_check check (issue in ('acceptee', 'refusee', 'retiree'));

-- ---------------------------------------------------------------------
-- 2. Un message, deux voies
-- ---------------------------------------------------------------------
-- La suite d'un message pas encore lu s'ajoute au même. D'une autre voie, elle le dit : « annulez tout », écrit au suivi sous
-- « Appelez-moi à 17 h », ne se lit pas comme écrit du compte. Ce que quelqu'un taperait lui-même de semblable est retiré.
create function private.sans_provenance(p_texte text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(p_texte, '\(\s*(au\s+suivi,?\s+sans\s+se\s+connecter|depuis\s+(le|son|mon)\s+compte)\s*\)', '', 'gi'))
$$;
revoke all on function private.sans_provenance(text) from public, anon, authenticated, service_role;

create function private.voie_du_dernier_mot(p_message text, p_voie text)
returns text language sql immutable set search_path = '' as $$
  select coalesce((select case x.m[1] when 'Depuis le compte' then 'compte' else 'suivi' end
                     from regexp_matches(p_message, E'\\n\\((Au suivi, sans se connecter|Depuis le compte)\\) ', 'g') with ordinality x(m, n)
                    order by x.n desc limit 1), p_voie, 'compte')
$$;
revoke all on function private.voie_du_dernier_mot(text, text) from public, anon, authenticated, service_role;

-- (un message déjà mêlé : la première marque dit où l'on passe, donc d'où l'on vient)
create function private.voie_du_premier_mot(p_message text, p_voie text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(case (regexp_match(p_message, E'\\n\\((Au suivi, sans se connecter|Depuis le compte)\\) '))[1]
                    when 'Depuis le compte' then 'suivi' when 'Au suivi, sans se connecter' then 'compte' end, p_voie, 'compte')
$$;
revoke all on function private.voie_du_premier_mot(text, text) from public, anon, authenticated, service_role;

create function private.mots_a_la_suite(p_message text, p_voie text, p_ajout text, p_voie_ajout text)
returns text language sql immutable set search_path = '' as $$
  select case
    when nullif(btrim(p_message), '') is null then p_ajout
    when nullif(btrim(p_ajout), '') is null then p_message
    when private.voie_du_dernier_mot(p_message, p_voie) = coalesce(p_voie_ajout, 'compte') then p_message || E'\n' || p_ajout
    else p_message || E'\n(' || case when p_voie_ajout = 'suivi' then 'Au suivi, sans se connecter' else 'Depuis le compte' end || ') ' || p_ajout end
$$;
revoke all on function private.mots_a_la_suite(text, text, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. L'équipe et le client prévenus
-- ---------------------------------------------------------------------
create function private.demande_dite_a_l_equipe(p_d public.commande_demandes)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from plateforme.appareils a where a.boutique_id = p_d.boutique_id) then
    insert into plateforme.notifications (boutique_id, genre, cible) values (p_d.boutique_id, 'demande', p_d.id);
  end if;
  if p_d.genre <> 'correction' and coalesce((private.reglage(p_d.boutique_id, 'commande.courriel_equipe') #>> '{}')::boolean, false) then
    perform private.courriel_commande(p_d.boutique_id, p_d.commande_id, 'equipe_demande', jsonb_build_object('genre', p_d.genre, 'message', p_d.message, 'voie', p_d.voie,
      'piece', (select concat_ws(' · ', l.produit_nom, nullif(l.variante_libelle, '')) from public.commande_lignes l where l.boutique_id = p_d.boutique_id and l.id = p_d.ligne_id),
      'voulue', (select private.libelle_variante(v.boutique_id, v.produit_id, v.options) from public.variantes v where v.boutique_id = p_d.boutique_id and v.id = p_d.variante_id)));
  end if;
end;
$$;
revoke all on function private.demande_dite_a_l_equipe(public.commande_demandes) from public, anon, authenticated, service_role;

-- Ce qu'on a demandé, jamais les mots : l'e-mail peut être lu par un autre que lui.
-- `p_suite` : ajouté à un message qui attend déjà ; il vient d'être prévenu, on ne l'inonde pas.
create function private.demande_dite_au_client(p_d public.commande_demandes, p_suite boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if p_d.voie is distinct from 'suivi' or not coalesce((private.reglage(p_d.boutique_id, 'commande.prevenir_demande') #>> '{}')::boolean, false) then return; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_d.boutique_id and c.id = p_d.commande_id;
  if private.courriels_allumes(v_c)
     and not (p_suite and exists (select 1 from public.courriels_commandes e where e.commande_id = v_c.id and e.evenement = 'demande_suivi' and e.cree_le > now() - interval '1 hour')) then
    perform private.courriel_commande(v_c.boutique_id, v_c.id, 'demande_suivi', jsonb_build_object('genre', p_d.genre));
  end if;
  -- Chaque SMS se paie : un par jour et par commande, quoi qu'on écrive au suivi.
  if not exists (select 1 from public.messages_commandes m where m.commande_id = v_c.id and m.evenement = 'demande_suivi' and m.cree_le > now() - interval '1 day') then
    perform private.message_commande(v_c, 'demande_suivi');
  end if;
end;
$$;
revoke all on function private.demande_dite_au_client(public.commande_demandes, boolean) from public, anon, authenticated, service_role;

create or replace function private.demande_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.demande_dite_a_l_equipe(new);
  perform private.demande_dite_au_client(new);
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Écrire, et retirer ce qu'on a demandé
-- ---------------------------------------------------------------------
-- Ses mots, à la suite de ceux que la boutique n'a pas encore lus. null : écrit ; sinon pourquoi non.
create function private.mot_du_client(p_c public.commandes, p_mot text, p_voie text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d     public.commande_demandes;
  v_mot   text := nullif(private.sans_provenance(p_mot), '');
  v_suite text;
begin
  if v_mot is null then return 'mot'; end if;
  select * into v_d from public.commande_demandes d
   where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null for update;
  if not found then
    insert into public.commande_demandes (boutique_id, commande_id, genre, message, voie) values (p_c.boutique_id, p_c.id, 'message', v_mot, p_voie)
    on conflict (commande_id, genre) where traitee_le is null do nothing;
    return null;
  end if;
  v_suite := private.mots_a_la_suite(v_d.message, v_d.voie, v_mot, p_voie);
  if char_length(v_suite) > 2000 then return 'long'; end if;
  -- Une part écrite au suivi : tout le message se vérifie avant de s'y fier.
  update public.commande_demandes d set message = v_suite, voie = case when p_voie = 'suivi' then 'suivi' else d.voie end
   where d.boutique_id = p_c.boutique_id and d.id = v_d.id;
  -- La suite vient d'ailleurs (« Ce n'est pas moi ») : la boutique ne l'attend pas, on la prévient de nouveau.
  if private.voie_du_dernier_mot(v_d.message, v_d.voie) is distinct from p_voie then
    select * into v_d from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.id = v_d.id;
    perform private.demande_dite_a_l_equipe(v_d);
  end if;
  if p_voie = 'suivi' then
    v_d.voie := 'suivi';
    perform private.demande_dite_au_client(v_d, true);
  end if;
  return null;
end;
$$;
revoke all on function private.mot_du_client(public.commandes, text, text) from public, anon, authenticated, service_role;

-- Il change d'avis : la demande se ferme, et la boutique le lit comme un message, parce qu'elle a peut-être déjà arrêté le colis.
create function private.demande_retiree(p_c public.commandes, p_genre text, p_voie text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dit text := case p_genre
    when 'plus_voulue' then 'Je garde ma commande : ne tenez plus compte de « Je n''en veux plus ».'
    when 'a_annuler'   then 'Je garde ma commande : ne tenez plus compte de la demande d''annulation.'
    when 'a_corriger'  then 'Ne corrigez rien : ma commande reste comme elle est.'
    when 'echange'     then 'Je garde ma pièce : ne tenez plus compte de la demande d''échange.' end;
begin
  if v_dit is null then return jsonb_build_object('ok', false, 'raison', 'genre'); end if;
  -- La commande d'un compte : ce que son client y a demandé ne se retire que connecté.
  if p_voie = 'suivi' and private.commande_a_compte(p_c) then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  update public.commande_demandes d set traitee_le = now(), issue = 'retiree'
   where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = p_genre and d.traitee_le is null;
  if not found then
    -- Deux clics : c'est déjà fait. Sinon, la boutique s'en est occupée entre-temps.
    return case when exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = p_genre
                               and d.issue = 'retiree' and d.traitee_le > now() - interval '5 minutes')
                then jsonb_build_object('ok', true, 'deja', true) else jsonb_build_object('ok', false, 'raison', 'etape') end;
  end if;
  perform private.mot_du_client(p_c, v_dit, p_voie);
  return jsonb_build_object('ok', true, 'retiree', true);
end;
$$;
revoke all on function private.demande_retiree(public.commandes, text, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.demande_client(public.commandes, jsonb)',
  $a$  v_reste    integer;
begin$a$,
  $b$  v_reste    integer;
  v_voie     text := case when p_champs ->> 'voie' = 'suivi' then 'suivi' else 'compte' end;
begin
  if coalesce((p_champs ->> 'retirer')::boolean, false) then return private.demande_retiree(p_c, v_genre, v_voie); end if;
  v_mot := nullif(private.sans_provenance(v_mot), '');$b$,
  $a$    if v_mot is null then return jsonb_build_object('ok', false, 'raison', 'mot'); end if;
    -- Pas encore lu : la suite s'ajoute au même message.
    update public.commande_demandes d set message = d.message || E'\n' || v_mot, voie = case when p_champs ->> 'voie' = 'suivi' then 'suivi' else d.voie end
     where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null
       and char_length(d.message) + char_length(v_mot) < 2000;
    if found then return jsonb_build_object('ok', true); end if;
    if exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null) then
      return jsonb_build_object('ok', false, 'raison', 'long');
    end if;
  end if;$a$,
  $b$    v_raison := private.mot_du_client(p_c, v_mot, v_voie);
    return case when v_raison is null then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'raison', v_raison) end;
  end if;$b$,
  $a$v_quantite, v_mot, case when p_champs ->> 'voie' = 'suivi' then 'suivi' else 'compte' end)$a$,
  $b$v_quantite, v_mot, v_voie)$b$);

-- Ses mots gardés quand sa relance se ferme : la voie les suit dans le message.
select pg_temp.retouche('private.demandes_servies(uuid, uuid, text[], text[], uuid)',
  $a$       set message = left(case when d.cree_le < v_d.cree_le then concat_ws(E'\n', d.message, v_d.message) else concat_ws(E'\n', v_d.message, d.message) end, 2000)$a$,
  $b$       set message = left(case when d.cree_le < v_d.cree_le then private.mots_a_la_suite(d.message, d.voie, v_d.message, v_d.voie)
                                 else private.mots_a_la_suite(v_d.message, v_d.voie, d.message, private.voie_du_premier_mot(d.message, d.voie)) end, 2000),
           voie = case when 'suivi' in (d.voie, v_d.voie) then 'suivi' else coalesce(d.voie, v_d.voie) end$b$);

-- Une correction redemandée autrement remplace la première sans rouvrir de demande : le client l'apprend aussi.
select pg_temp.retouche('public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint)',
  $a$champs = excluded.champs, cree_le = clock_timestamp();$a$,
  $b$champs = excluded.champs, cree_le = clock_timestamp();
  perform private.demande_dite_au_client(d, true) from public.commande_demandes d
   where d.boutique_id = p_boutique_id and d.commande_id = v_c.id and d.genre = 'a_corriger' and d.traitee_le is null;$b$);

-- « Ce n'est pas moi » se dit toujours : sur un colis qui tarde, seul « Mon colis tarde » s'offrait, et le mot libre attendait.
select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  $a$when private.demande_refusee(p_c, 'relance') is null or private.demande_refusee(p_c, 'retard') is null then 'autre' end$a$,
  $b$when (private.demande_refusee(p_c, 'relance') is null or private.demande_refusee(p_c, 'retard') is null)
        and not exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.voie = 'suivi' and d.issue is distinct from 'retiree') then 'autre' end$b$);

-- ---------------------------------------------------------------------
-- 5. Ce que chacun lit
-- ---------------------------------------------------------------------
-- Le client, dans son compte : d'où elle vient, et si elle se retire encore.
select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  $a$'issue', d.issue, 'reponse', d.reponse,$a$,
  $b$'issue', d.issue, 'reponse', d.reponse, 'voie', d.voie,
                    'retirable', d.traitee_le is null and d.genre in ('plus_voulue', 'a_annuler', 'a_corriger', 'echange'),$b$);
-- Au suivi, la commande d'un compte : connecté seulement.
select pg_temp.retouche('private.vue_du_suivi(uuid, uuid)',
  $a$'repondue', d.x ->> 'reponse' is not null)$a$,
  $b$'repondue', d.x ->> 'reponse' is not null, 'retirable', not v_compte and coalesce((d.x ->> 'retirable')::boolean, false))$b$);

-- Annulée sur une demande du suivi : ce n'est peut-être pas « à votre demande ».
create function private.demandee_au_suivi(p_c public.commandes)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(bool_and(d.voie = 'suivi'), false) from public.commande_demandes d
   where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre in ('plus_voulue', 'a_annuler')
     and d.traitee_le is not null and d.voie is not null and d.issue is distinct from 'retiree' and d.issue is distinct from 'refusee'
$$;
revoke all on function private.demandee_au_suivi(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.annulation_dite(public.commandes)',
  $a$'partie', true, 'motif', p_c.motif_annulation, 'revenu', p_c.stock_reintegre,$a$,
  $b$'partie', true, 'motif', p_c.motif_annulation, 'revenu', p_c.stock_reintegre,
      'au_suivi', p_c.motif_annulation like 'Annulée à la demande du client%' and private.demandee_au_suivi(p_c),$b$,
  $a$    when p_c.motif_annulation like 'Annulée par le client%' then '{"par": "client"}'::jsonb
    when p_c.motif_annulation like 'Annulée à la demande du client%' then '{"par": "demande"}'::jsonb$a$,
  $b$    -- (public.gestion_appliquer_demande : la boutique l'a annulée, sur ce qu'on lui demandait au suivi)
    when p_c.motif_annulation like 'Annulée par le client, au suivi%' then '{"par": "demande", "au_suivi": true}'::jsonb
    when p_c.motif_annulation like 'Annulée par le client%' then '{"par": "client"}'::jsonb
    when p_c.motif_annulation like 'Annulée à la demande du client%' then jsonb_build_object('par', 'demande', 'au_suivi', private.demandee_au_suivi(p_c))$b$);

-- L'e-mail qui porte la réponse : « Vous nous écriviez » ne se dit pas à qui n'a rien écrit.
select pg_temp.retouche('public.gestion_repondre_demande(uuid, uuid, text, text)',
  $a$'message', v_d.message, 'reponse', v_reponse)$a$, $b$'message', v_d.message, 'reponse', v_reponse, 'voie', v_d.voie)$b$);

-- L'équipe : sur son téléphone, dans ses listes, et avant d'expédier.
select pg_temp.retouche('public.push_file(uuid, integer)',
  $a$jsonb_build_object('numero', c.numero, 'sujet', d.genre), c.lieu_id$a$, $b$jsonb_build_object('numero', c.numero, 'sujet', d.genre, 'voie', d.voie), c.lieu_id$b$);
select pg_temp.retouche('public.gestion_suites(uuid)',
  $a$'numero', (array_agg(numero order by le, numero))[1], 'depuis', min(le)) as j$a$,
  $b$'numero', (array_agg(numero order by le, numero))[1], 'depuis', min(le),
                     -- Combien sans se connecter : à vérifier avant de s'y fier.
                     'au_suivi', (select count(*) from public.commande_demandes d join miennes c on c.id = d.commande_id
                                   where d.boutique_id = p_boutique_id and d.traitee_le is null and d.genre = suites.cle and d.voie = 'suivi')) as j$b$);
select pg_temp.retouche('public.gestion_signes(uuid, text[])',
  $a$d.traitee_le is null order by d.cree_le limit 1),$a$,
  $b$d.traitee_le is null order by d.cree_le limit 1),
          case when exists (select 1 from public.commande_demandes d where d.boutique_id = c.boutique_id and d.commande_id = c.id and d.traitee_le is null and d.voie = 'suivi') then 'sans_se_connecter' end,$b$);
select pg_temp.retouche('public.gestion_avant_de_partir(uuid, text[])',
  $a$d.id::text as cle, d.genre, d.message, d.cree_le as le,$a$, $b$d.id::text as cle, d.genre, d.message, d.cree_le as le, d.voie,$b$,
  $a$'appel:' || a.numero, 'appel', a.texte, a.le,$a$, $b$'appel:' || a.numero, 'appel', a.texte, a.le, null,$b$,
  $a$'message', t.message, 'le', t.le,$a$, $b$'message', t.message, 'le', t.le, 'voie', t.voie,$b$);
