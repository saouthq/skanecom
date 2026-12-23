-- =====================================================================
-- SkanEcom · répondre à un client, et garder ce qu'on lui a répondu
--             (bêta, Slim S028 et S031, Hajer H034 et H037)
-- =====================================================================
-- 1. Une demande de contact n'avait qu'un lien vers la messagerie du
--    téléphone : la réponse de Slim est partie de là, rien ne l'a gardée,
--    et Riadh a relancé. La réponse s'écrit maintenant ici, part par
--    e-mail à celui qui a écrit, et reste sous son message.
-- 2. Répondre à une rétractation, c'était la clore : l'article n'était pas
--    revenu, elle quittait « à faire ». Et la rouvrir effaçait ce qu'on
--    avait promis. On répond sans clore, autant de fois qu'il faut ; la
--    boutique et le client lisent toutes les réponses, avec leur date.
--
-- Une réponse à une demande de contact est gardée AVANT de partir : un
-- e-mail refusé ne perd pas le texte, l'écran dit « pas partie » et la
-- renvoie (`partie_le` se pose quand l'envoi a réussi).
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

alter table public.demandes_contact
  add column reponses jsonb not null default '[]'::jsonb
    constraint demandes_reponses_check check (jsonb_typeof(reponses) = 'array' and jsonb_array_length(reponses) <= 20);
comment on column public.demandes_contact.reponses is 'Ce que la boutique a répondu : [{cle, le, par, texte, partie_le}], la plus ancienne d''abord. partie_le null : l''e-mail n''est pas parti.';

alter table public.commandes
  add column retractation_reponses jsonb not null default '[]'::jsonb
    constraint commandes_retractation_reponses_check check (jsonb_typeof(retractation_reponses) = 'array' and jsonb_array_length(retractation_reponses) <= 20);
comment on column public.commandes.retractation_reponses is 'Les réponses de la boutique à la rétractation : [{le, par, texte}], la plus ancienne d''abord. retractation_reponse reste la dernière.';

update public.commandes c
   set retractation_reponses = jsonb_build_array(jsonb_build_object('le', coalesce(c.retractation_traitee_le, c.retractation_demandee_le), 'par', c.retractation_traitee_par, 'texte', c.retractation_reponse))
 where c.retractation_reponse is not null;

-- ---------------------------------------------------------------------
-- 1. La demande de contact
-- ---------------------------------------------------------------------
create function public.gestion_ecrire_a_la_demande(p_boutique_id uuid, p_numero text, p_reponse text, p_traitee boolean default false, p_cle uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d     public.demandes_contact;
  v_texte text := nullif(btrim(coalesce(p_reponse, '')), '');
  v_cle   uuid := p_cle;
  r       jsonb;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur,preparateur}');
  perform private.exige_fichier_clients(p_boutique_id);
  select * into v_d from public.demandes_contact d where d.boutique_id = p_boutique_id and d.numero = p_numero for update;
  if not found then
    raise exception 'Demande introuvable' using errcode = 'check_violation', hint = 'demande';
  end if;
  if v_d.email is null then
    raise exception 'Cette personne n''a pas laissé d''adresse e-mail : appelez-la, ou écrivez-lui sur WhatsApp' using errcode = 'check_violation', hint = 'adresse';
  end if;

  if p_cle is not null then
    -- Renvoyer celle qui n'est pas partie : le même texte, sans la recopier.
    select x into r from jsonb_array_elements(v_d.reponses) x where x ->> 'cle' = p_cle::text and x ->> 'partie_le' is null;
    if r is null then
      raise exception 'Cette réponse est déjà partie' using errcode = 'check_violation', hint = 'partie';
    end if;
    v_texte := r ->> 'texte';
  else
    if v_texte is null then
      raise exception 'Écrivez votre réponse : elle part à %', v_d.email using errcode = 'check_violation', hint = 'reponse';
    end if;
    if char_length(v_texte) > 2000 then
      raise exception 'La réponse compte 2 000 caractères au plus' using errcode = 'check_violation', hint = 'reponse';
    end if;
    if jsonb_array_length(v_d.reponses) >= 20 then
      raise exception 'Vingt réponses déjà : continuez depuis votre messagerie' using errcode = 'check_violation', hint = 'reponse';
    end if;
    -- Deux clics sur « Envoyer » : une seule réponse.
    if v_d.reponses -> -1 ->> 'texte' = v_texte and (v_d.reponses -> -1 ->> 'le')::timestamptz > now() - interval '1 minute' then
      raise exception 'Cette réponse vient d''être envoyée' using errcode = 'check_violation', hint = 'partie';
    end if;
    v_cle := gen_random_uuid();
    update public.demandes_contact d
       set reponses = d.reponses || jsonb_build_object('cle', v_cle, 'le', now(), 'par', auth.uid(), 'texte', v_texte, 'partie_le', null)
     where d.id = v_d.id;
  end if;

  -- Lui répondre, c'est s'en occuper ; et, si on le dit, en avoir fini.
  update public.demandes_contact d
     set statut = case when coalesce(p_traitee, false) then 'traitee' when d.statut = 'nouvelle' then 'en_cours' else d.statut end,
         traitee_at = case when coalesce(p_traitee, false) then coalesce(d.traitee_at, now()) else d.traitee_at end
   where d.id = v_d.id
  returning * into v_d;
  return jsonb_build_object('numero', v_d.numero, 'cle', v_cle, 'statut', v_d.statut, 'nom', v_d.nom, 'email', v_d.email,
                            'message', v_d.message, 'reponse', v_texte);
end;
$$;
revoke execute on function public.gestion_ecrire_a_la_demande(uuid, text, text, boolean, uuid) from public, anon;
grant execute on function public.gestion_ecrire_a_la_demande(uuid, text, text, boolean, uuid) to authenticated;

-- L'e-mail est parti : seul le serveur le dit.
create function public.demande_reponse_partie(p_boutique_id uuid, p_numero text, p_cle uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.demandes_contact d
     set reponses = (select jsonb_agg(case when x ->> 'cle' = p_cle::text then x || jsonb_build_object('partie_le', now()) else x end order by n)
                       from jsonb_array_elements(d.reponses) with ordinality t(x, n))
   where d.boutique_id = p_boutique_id and d.numero = p_numero and d.reponses @> jsonb_build_array(jsonb_build_object('cle', p_cle));
$$;
revoke execute on function public.demande_reponse_partie(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.demande_reponse_partie(uuid, text, uuid) to service_role;

select pg_temp.retouche('public.gestion_liste_demandes(uuid, text, integer, integer)',
  $a$'traitee_le', d.traitee_at,$a$,
  $b$'traitee_le', d.traitee_at,
                 'reponses', coalesce((select jsonb_agg((x - 'par') || jsonb_build_object('auteur', (select u.email from auth.users u where u.id = (x ->> 'par')::uuid)) order by n)
                                         from jsonb_array_elements(d.reponses) with ordinality t(x, n)), '[]'::jsonb),$b$);

-- ---------------------------------------------------------------------
-- 2. La rétractation
-- ---------------------------------------------------------------------
create function public.gestion_repondre_retractation(p_boutique_id uuid, p_numero text, p_reponse text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c       public.commandes;
  v_reponse text := nullif(btrim(coalesce(p_reponse, '')), '');
  v_a       text;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) and c.retractation_demandee_le is not null
   for update;
  if v_c.id is null then
    raise exception 'Aucune rétractation demandée sur cette commande' using errcode = 'no_data_found', hint = 'retractation';
  end if;
  if v_reponse is null then
    raise exception 'Écrivez votre réponse : le client la lit sur sa commande' using errcode = 'check_violation', hint = 'reponse';
  end if;
  if char_length(v_reponse) > 1000 then
    raise exception 'La réponse compte 1 000 caractères au plus' using errcode = 'check_violation', hint = 'reponse';
  end if;
  update public.commandes c
     set retractation_reponse = v_reponse,
         retractation_reponses = private.reponse_de_plus(c.retractation_reponses, v_reponse)
   where c.boutique_id = p_boutique_id and c.id = v_c.id;
  v_a := private.courriel_du_client(v_c);
  if v_a is not null then
    perform private.courriel_commande(p_boutique_id, v_c.id, 'reponse', jsonb_build_object('genre', 'retractation', 'message', v_c.retractation_message, 'reponse', v_reponse));
  end if;
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.retractation_repondue', p_numero, null, jsonb_build_object('reponse', left(v_reponse, 200)));
  return jsonb_build_object('ok', true, 'courriel', v_a is not null);
end;
$$;

-- Une réponse de plus ; au-delà de vingt, la plus ancienne s'en va.
create function private.reponse_de_plus(p_reponses jsonb, p_texte text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select (case when jsonb_array_length(p_reponses) >= 20 then p_reponses - 0 else p_reponses end)
         || jsonb_build_object('le', now(), 'par', auth.uid(), 'texte', p_texte);
$$;
revoke execute on function private.reponse_de_plus(jsonb, text) from public;
revoke execute on function public.gestion_repondre_retractation(uuid, text, text) from public, anon;
grant execute on function public.gestion_repondre_retractation(uuid, text, text) to authenticated;

select pg_temp.retouche('public.gestion_retractation_traitee(uuid, text, boolean, text)',
  $a$    -- Rouverte, la réponse d'avant ne vaut plus.
    retractation_reponse     = v_reponse
$a$,
  $b$    -- Ce qui a été répondu reste, rouverte ou non : le client l'a lu.
    retractation_reponse     = coalesce(v_reponse, retractation_reponse),
    retractation_reponses    = case when v_reponse is null then retractation_reponses else private.reponse_de_plus(retractation_reponses, v_reponse) end
$b$);

select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  $a$'retractation_reponse', p_c.retractation_reponse,$a$,
  $b$'retractation_reponse', p_c.retractation_reponse,
    'retractation_reponses', coalesce((select jsonb_agg(x - 'par' order by n) from jsonb_array_elements(p_c.retractation_reponses) with ordinality t(x, n)), '[]'::jsonb),$b$);

-- Prévenir le client d'une réponse : à la date où elle a été écrite, close ou non.
select pg_temp.retouche('private.a_dire_au_client(public.commandes)',
  $a$union all select p_c.retractation_traitee_le where p_c.retractation_reponse is not null)$a$,
  $b$union all select (p_c.retractation_reponses -> -1 ->> 'le')::timestamptz)$b$);
