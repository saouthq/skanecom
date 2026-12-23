-- =====================================================================
-- LA CLIENTE ÉCRIT, LA BOUTIQUE LE VOIT (alpha, nadia N078, N088)
-- =====================================================================
-- Leïla attendait depuis douze jours, appelée trois fois sans réponse. Elle a
-- écrit sa question dans la case « adresse » : seule case qu'on lui laissait,
-- sauf WhatsApp, avant que le colis tarde. La liste disait toujours
-- « injoignable », Aujourd'hui rien, et le bordereau partait avec sa phrase.
-- Yosra, malvoyante, a écrit « appelez avant de venir » après sa commande : la
-- tournée du livreur n'en disait rien, et la boutique n'avait pas de case.
--
--   · « message » : écrire à la boutique dès le premier jour, à propos de sa
--     commande. Une relance ou un retard, quand l'heure est venue, gardent
--     leur bouton à eux. Un second message s'ajoute au premier.
--   · « correction » : le nom ou l'adresse corrigés par le client arrivent
--     dans Aujourd'hui et sur la liste, jusqu'à « C'est vu », un appel ou
--     l'étape suivante.
--   · qui s'est manifesté après un appel manqué n'est plus « injoignable », et
--     repasse devant dans les appels à faire.
--   · la consigne au livreur : ce que la boutique lui dit de cette commande,
--     sur le bordereau et la tournée ; un message s'y recopie d'une case.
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

alter table public.commande_demandes drop constraint commande_demandes_genre_check;
alter table public.commande_demandes add constraint commande_demandes_genre_check
  check (genre in ('non_recue', 'retard', 'echange', 'relance', 'message', 'correction'));
-- Deux messages à la suite se lisent ensemble.
alter table public.commande_demandes drop constraint commande_demandes_message_check;
alter table public.commande_demandes add constraint commande_demandes_message_check check (char_length(message) <= 2000);

alter table public.commandes add column consigne_livreur text
  constraint commandes_consigne_livreur_check check (char_length(consigne_livreur) between 1 and 300);
comment on column public.commandes.consigne_livreur is
  'Ce que la boutique dit au livreur de cette commande (« sonner deux fois ») : imprimé sur le bordereau et la tournée, avec la note du client.';

-- ---------------------------------------------------------------------
-- 1. Écrire, corriger
-- ---------------------------------------------------------------------

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  'when exists (select 1 from public.commande_demandes d', 'when p_genre <> ''message'' and exists (select 1 from public.commande_demandes d',
  $x$    else 'genre' end;$x$,
  $x$    -- Un message : tant que la commande est en cours, et le mois qui suit sa livraison, si aucun bouton ne le dit mieux.
    when p_genre = 'message' then case
      when p_c.sur_place or p_c.statut in ('refusee', 'annulee') or (p_c.statut = 'livree' and coalesce(p_c.livree_at, '-infinity') < now() - interval '30 days') then 'etape'
      when private.demande_refusee(p_c, 'relance') is null or private.demande_refusee(p_c, 'retard') is null then 'autre' end
    else 'genre' end;$x$);

select pg_temp.retouche('private.demande_client(public.commandes, jsonb)',
  $x$  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;$x$,
  $x$  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;
  if v_genre = 'message' then
    if v_mot is null then return jsonb_build_object('ok', false, 'raison', 'mot'); end if;
    -- Pas encore lu : la suite s'ajoute au même message.
    update public.commande_demandes d set message = d.message || E'\n' || v_mot
     where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null
       and char_length(d.message) + char_length(v_mot) < 2000;
    if found then return jsonb_build_object('ok', true); end if;
    if exists (select 1 from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null) then
      return jsonb_build_object('ok', false, 'raison', 'long');
    end if;
  end if;$x$);

select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  'unnest(''{relance,non_recue,retard,echange}''::text[])', 'unnest(''{relance,non_recue,retard,message,echange}''::text[])',
  'from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id), ''[]''::jsonb),',
  -- Sa propre correction ne lui est redite que si la boutique y répond.
  'from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and (d.genre <> ''correction'' or d.reponse is not null)), ''[]''::jsonb),');

select pg_temp.retouche('private.corrige_commande(public.commandes, jsonb, boolean, bigint)',
  $x$  -- L'équipe, prévenue comme d'une nouvelle commande ; corrigée deux fois, elle l'est deux fois.$x$,
  $x$  -- Dans Aujourd'hui et sur la liste, jusqu'à ce que la boutique l'ait vu.
  insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (p_c.boutique_id, p_c.id, 'correction', left(v_apres, 500))
  on conflict (commande_id, genre) where traitee_le is null do update set message = excluded.message, cree_le = now();
  -- L'équipe, prévenue comme d'une nouvelle commande ; corrigée deux fois, elle l'est deux fois.$x$);

-- La correction a déjà son e-mail à l'équipe (equipe_corrigee) : pas un second.
select pg_temp.retouche('private.demande_previent()',
  'if coalesce((private.reglage(new.boutique_id', 'if new.genre <> ''correction'' and coalesce((private.reglage(new.boutique_id');

-- Servies par un geste de l'équipe : la relance et la correction, par un appel ou l'étape suivante ; un message,
-- quand on l'a eue au téléphone (elle confirme) ou que la commande est finie. Partie, il reste à lire : il est
-- souvent pour le livreur.
create or replace function private.relance_servie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande uuid := case when tg_table_name = 'commandes' then new.id else (to_jsonb(new) ->> 'commande_id')::uuid end;
  v_genres   text[] := '{relance,correction}';
begin
  if tg_table_name = 'commandes' and to_jsonb(new) ->> 'statut' in ('confirmee', 'livree', 'refusee', 'annulee') then
    v_genres := v_genres || '{message}'::text[];
  end if;
  update public.commande_demandes d
     set traitee_le = now(),
         traitee_par = (select m.user_id from plateforme.membres m where m.boutique_id = new.boutique_id and m.user_id = auth.uid())
   where d.boutique_id = new.boutique_id and d.commande_id = v_commande and d.genre = any (v_genres) and d.traitee_le is null;
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. « Injoignable » ne dure pas plus longtemps que son silence
-- ---------------------------------------------------------------------

-- Le client a écrit, relancé ou corrigé sa commande depuis ce moment.
create function private.s_est_manifeste(p_boutique_id uuid, p_commande_id uuid, p_depuis timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.commande_demandes d
                  where d.boutique_id = p_boutique_id and d.commande_id = p_commande_id and d.genre in ('relance', 'message', 'correction') and d.cree_le > p_depuis)
$$;

-- Le résultat du dernier appel ; « manifeste » : manqué, mais le client s'est manifesté depuis.
create function private.dernier_appel(p_boutique_id uuid, p_commande_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when k.resultat = 'injoignable' and private.s_est_manifeste(k.boutique_id, k.commande_id, k.created_at) then 'manifeste' else k.resultat::text end
    from public.confirmations k where k.boutique_id = p_boutique_id and k.commande_id = p_commande_id
   order by k.created_at desc limit 1
$$;
revoke execute on function private.s_est_manifeste(uuid, uuid, timestamptz), private.dernier_appel(uuid, uuid) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  $x$'dernier_appel', (select k.resultat from public.confirmations k
                          where k.boutique_id = p.boutique_id and k.commande_id = p.id
                          order by k.created_at desc limit 1),$x$,
  $x$'dernier_appel', private.dernier_appel(p.boutique_id, p.id),$x$);

select pg_temp.retouche('public.gestion_prochain_appel(uuid, text)',
  'select private.rappeler_a_partir(z.resultat::text, z.note, z.created_at) as des',
  'select case when z.resultat <> ''injoignable'' or not private.s_est_manifeste(z.boutique_id, z.commande_id, z.created_at) then private.rappeler_a_partir(z.resultat::text, z.note, z.created_at) end as des');

-- ---------------------------------------------------------------------
-- 3. « C'est vu », et ce qu'on dit au livreur
-- ---------------------------------------------------------------------

create function public.gestion_consigne(p_boutique_id uuid, p_numero text, p_consigne text, p_avant text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  v_consigne text := nullif(btrim(regexp_replace(coalesce(p_consigne, ''), '\s+', ' ', 'g')), '');
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', null);
  if char_length(v_consigne) > 300 then
    raise exception 'La consigne compte 300 caractères au plus : le livreur la lit debout' using errcode = 'check_violation', hint = 'consigne';
  end if;
  if v_consigne is not null and (v_c.mode_livraison <> 'domicile' or v_c.sur_place or v_c.statut in ('livree', 'refusee', 'annulee')) then
    raise exception 'Cette commande n''a plus de livreur à prévenir' using errcode = 'check_violation', hint = 'consigne';
  end if;
  if p_avant is not null and coalesce(v_c.consigne_livreur, '') is distinct from btrim(p_avant) then
    raise exception 'La consigne a été changée entre-temps par quelqu''un d''autre : relisez-la, puis enregistrez de nouveau' using errcode = 'check_violation', hint = 'consigne';
  end if;
  update public.commandes set consigne_livreur = v_consigne where boutique_id = p_boutique_id and id = v_c.id;
end;
$$;
comment on function public.gestion_consigne(uuid, text, text, text) is
  'Ce que la boutique dit au livreur d''une commande à domicile encore en cours : 300 caractères au plus, imprimés sur le bordereau et la tournée. Vide : l''efface. `p_avant`, la consigne lue à l''ouverture : changée depuis, on ne l''écrase pas.';

create function public.gestion_demande_vue(p_boutique_id uuid, p_demande_id uuid, p_au_livreur boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.commande_demandes;
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin,confirmateur}');
  select * into v_d from public.commande_demandes d where d.boutique_id = p_boutique_id and d.id = p_demande_id for update;
  if not found then raise exception 'Demande introuvable' using errcode = 'no_data_found', hint = 'demande'; end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_d.commande_id for update;
  if not private.a_ma_portee(p_boutique_id, v_c.lieu_id) then
    perform private.refuse_autre_lieu(p_boutique_id, 'Cette commande part d''un autre lieu : vous travaillez à {lieu}');
  end if;
  if v_d.genre not in ('message', 'correction') then
    raise exception 'Ce client attend une réponse : écrivez-la, ou enregistrez l''échange' using errcode = 'check_violation', hint = 'reponse';
  end if;
  -- Recopié pour le livreur : à la suite de la consigne, sauf s'il y est déjà.
  if coalesce(p_au_livreur, false) and v_d.genre = 'message' and position(btrim(regexp_replace(v_d.message, '\s+', ' ', 'g')) in coalesce(v_c.consigne_livreur, '')) = 0 then
    perform public.gestion_consigne(p_boutique_id, v_c.numero, concat_ws(' ', v_c.consigne_livreur, v_d.message));
  end if;
  if v_d.traitee_le is null then
    update public.commande_demandes set traitee_le = now(), traitee_par = auth.uid() where boutique_id = p_boutique_id and id = v_d.id;
    perform private.console_trace(auth.uid(), p_boutique_id, 'commande.demande_vue', v_c.numero, null, jsonb_build_object('genre', v_d.genre));
  end if;
  return jsonb_build_object('ok', true, 'numero', v_c.numero);
end;
$$;
comment on function public.gestion_demande_vue(uuid, uuid, boolean) is
  'Un message ou une correction du client, lus sans réponse écrite (la relance, le retard et l''échange en veulent une). `p_au_livreur` : le message s''ajoute à la consigne du livreur ; déjà répondu, seulement cela.';

revoke execute on function public.gestion_consigne(uuid, text, text, text), public.gestion_demande_vue(uuid, uuid, boolean) from public, anon;
grant execute on function public.gestion_consigne(uuid, text, text, text), public.gestion_demande_vue(uuid, uuid, boolean) to authenticated, service_role;

select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  '''note_client'', c.note_client,', '''note_client'', c.note_client, ''consigne'', c.consigne_livreur,');
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  '''note_interne'', c.note_interne,', '''note_interne'', c.note_interne, ''consigne_livreur'', c.consigne_livreur,');
