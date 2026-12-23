-- =====================================================================
-- SkanEcom — LA BOUTIQUE NE RÉPOND PAS : LE CLIENT LA RELANCE, PUIS ANNULE
-- (testeurs du 4/01 : clients N053)
-- =====================================================================
--
-- Une commande « reçue » depuis douze jours répétait « La boutique vous appelle pour la confirmer »,
-- sans rien à cliquer : « Mon colis tarde » n'existe que pour un colis parti, et l'annulation par le
-- client est un réglage, éteint d'origine. Six commandes, cinq personnes ; l'une a fini par écrire
-- « JE VEUX ANNULER » dans son adresse.
--
--   · relance : deux jours sans confirmation ni appel (ou trois jours confirmée sans partir), le client
--     relance la boutique, avec un mot s'il veut. Elle le voit comme les autres demandes : sur la
--     commande, dans « Aujourd'hui », par e-mail et notification.
--   · Un jour après la relance, toujours rien : il annule lui-même, que la boutique ait allumé
--     l'annulation par le client ou non. Rien n'est parti, rien n'est payé. Une commande payée ne
--     s'annule pas seule : il y a de l'argent à rendre.
--   · Un appel essayé, une réponse, une confirmation : la relance est servie, le délai repart. Et le
--     client lit que la boutique a essayé de l'appeler : jusqu'ici, il croyait à un silence.
--   · Le suivi sans compte annule aussi, avec le numéro de commande et le téléphone.
--   · La console compte les clients qui relancent, à côté des commandes qui attendent.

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



alter table public.commande_demandes drop constraint commande_demandes_genre_check;
alter table public.commande_demandes add constraint commande_demandes_genre_check
  check (genre in ('non_recue', 'retard', 'echange', 'relance'));

-- ---------------------------------------------------------------------
-- 1. Quand relancer, quand annuler
-- ---------------------------------------------------------------------
-- La dernière fois que la boutique a donné signe de vie sur cette commande : un appel essayé, une réponse.
create function private.dernier_signe(p_c public.commandes)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(p_c.created_at,
    case when p_c.statut = 'confirmee' then p_c.confirmee_at end,
    (select max(z.created_at) from public.confirmations z where z.boutique_id = p_c.boutique_id and z.commande_id = p_c.id),
    (select max(d.traitee_le) from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id));
$$;
revoke execute on function private.dernier_signe(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  '    else ''genre'' end;',
  $n$    -- Sans nouvelles : deux jours avant de la confirmer, trois avant de l'envoyer (pas celle qui attend un arrivage).
    when p_genre = 'relance' then case
      when p_c.sur_place or p_c.statut not in ('recue', 'a_arbitrer', 'confirmee') then 'etape'
      when p_c.statut = 'confirmee' and p_c.en_attente_arrivage then 'etape'
      when private.dernier_signe(p_c) > now() - case when p_c.statut = 'confirmee' then interval '72 hours' else interval '48 hours' end then 'tot' end
    else 'genre' end;$n$);

-- Rien n'est confirmé, rien n'est payé (de l'argent entré, c'est la boutique qui le rend).
create function private.annulable_en_principe(p_c public.commandes)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_c.statut in ('recue', 'a_arbitrer') and not (p_c.mode_paiement <> 'cod' and p_c.statut_paiement = 'paye') and p_c.regle_millimes = 0;
$$;
revoke execute on function private.annulable_en_principe(public.commandes) from public, anon, authenticated, service_role;

-- À partir de quand le client annule lui-même ; null : il voit avec la boutique.
create function private.annulable_des(p_c public.commandes)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not private.annulable_en_principe(p_c) then null
    when coalesce((private.reglage(p_c.boutique_id, 'commande.annulation_client') #>> '{}')::boolean, false) then p_c.created_at
    else (select d.cree_le + interval '24 hours' from public.commande_demandes d
           where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'relance' and d.traitee_le is null) end;
$$;
revoke execute on function private.annulable_des(public.commandes) from public, anon, authenticated, service_role;

create function private.annuler_par_client(p_c public.commandes, p_motif text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_c.statut = 'annulee' then return jsonb_build_object('ok', true, 'deja', true); end if;
  if p_c.statut not in ('recue', 'a_arbitrer') then return jsonb_build_object('ok', false, 'raison', 'confirmee'); end if;
  if (p_c.mode_paiement <> 'cod' and p_c.statut_paiement = 'paye') or p_c.regle_millimes > 0 then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
  if coalesce(private.annulable_des(p_c), 'infinity'::timestamptz) > now() then return jsonb_build_object('ok', false, 'raison', 'reglage'); end if;
  update public.commandes set statut = 'annulee', motif_annulation = p_motif where boutique_id = p_c.boutique_id and id = p_c.id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function private.annuler_par_client(public.commandes, text) from public, anon, authenticated, service_role;

create or replace function public.annuler_ma_commande(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'raison', 'anonyme'); end if;
  select c.* into v_c from public.commandes c
   where c.boutique_id = p_boutique_id and c.numero = p_numero
     and c.client_id in (select cl.id from public.clients cl where cl.boutique_id = p_boutique_id and cl.user_id = auth.uid())
   for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  return private.annuler_par_client(v_c, 'Annulée par le client, depuis son compte');
end;
$$;
comment on function public.annuler_ma_commande(uuid, text) is
  'Le client connecté annule sa commande tant qu''elle n''est pas confirmée : si la boutique l''a permis (réglage commande.annulation_client), ou si elle laisse une relance un jour sans réponse. Le stock revient par le chemin habituel.';

create function public.annuler_suivie(p_boutique_id uuid, p_numero text, p_telephone text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Le même contrôle que le suivi, ses essais manqués compris (il lève « essais » au-delà).
  v_suivie jsonb := public.suivre_commande(p_boutique_id, p_numero, p_telephone);
  v_c      public.commandes;
begin
  if v_suivie is null then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = v_suivie ->> 'numero' for update;
  return private.annuler_par_client(v_c, 'Annulée par le client, depuis le suivi');
end;
$$;
comment on function public.annuler_suivie(uuid, text, text) is 'La même annulation, sans compte : le numéro de la commande et le téléphone qui l''a passée. Réservée au serveur de la vitrine.';
revoke execute on function public.annuler_suivie(uuid, text, text) from public, anon, authenticated;
grant  execute on function public.annuler_suivie(uuid, text, text) to service_role;

select pg_temp.retouche('private.courriels_suivre_commande()',
  '  -- Le client l''a annulée lui-même (réglage commande.annulation_client) : l''équipe le sait aussi.', '  -- Le client l''a annulée lui-même (son compte, ou le suivi sans compte) : l''équipe le sait aussi.',
  'and new.motif_annulation = ''Annulée par le client, depuis son compte''', 'and new.motif_annulation in (''Annulée par le client, depuis son compte'', ''Annulée par le client, depuis le suivi'')');

drop trigger commandes_notifie_annulation on public.commandes;
create trigger commandes_notifie_annulation after update of statut on public.commandes
  for each row when (new.statut = 'annulee' and old.statut in ('recue', 'a_arbitrer')
                     and new.motif_annulation in ('Annulée par le client, depuis son compte', 'Annulée par le client, depuis le suivi'))
  execute function private.notifie_equipe('annulation');

-- ---------------------------------------------------------------------
-- 2. Ce que le client en lit
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  'unnest(''{non_recue,retard,echange}''::text[])', 'unnest(''{relance,non_recue,retard,echange}''::text[])',
  '    ''retractation_reponse'', p_c.retractation_reponse,',
  $n$    'retractation_reponse', p_c.retractation_reponse,
    -- Peut-il l'annuler lui-même : maintenant, ou à partir de quand (une relance restée sans réponse).
    'annulable', coalesce(private.annulable_des(p_c) <= now(), false), 'annulable_des', private.annulable_des(p_c),
    'annulable_apres_relance', private.annulable_en_principe(p_c),
    -- La boutique a essayé de l'appeler, sans le joindre : il croyait à un silence.
    'appel_manque', case when p_c.statut in ('recue', 'a_arbitrer') then (
      select case when z.resultat = 'injoignable' and z.canal = 'appel' then z.created_at end from public.confirmations z
       where z.boutique_id = p_c.boutique_id and z.commande_id = p_c.id order by z.created_at desc limit 1) end,$n$);

-- ---------------------------------------------------------------------
-- 3. La relance est servie : un appel essayé, ou la commande avance
-- ---------------------------------------------------------------------
create function private.relance_servie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_commande uuid := case when tg_table_name = 'commandes' then new.id else (to_jsonb(new) ->> 'commande_id')::uuid end;
begin
  update public.commande_demandes d
     set traitee_le = now(),
         traitee_par = (select m.user_id from plateforme.membres m where m.boutique_id = new.boutique_id and m.user_id = auth.uid())
   where d.boutique_id = new.boutique_id and d.commande_id = v_commande and d.genre = 'relance' and d.traitee_le is null;
  return null;
end;
$$;
revoke execute on function private.relance_servie() from public, anon, authenticated, service_role;
create trigger commandes_relance_servie after update of statut on public.commandes
  for each row when (old.statut is distinct from new.statut and new.statut not in ('recue', 'a_arbitrer')) execute function private.relance_servie();
create trigger confirmations_relance_servie after insert on public.confirmations
  for each row execute function private.relance_servie();

-- ---------------------------------------------------------------------
-- 4. La console les compte
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.commandes_en_attente(uuid)',
  '    -- Le dernier geste de quelqu''un sur une commande',
  $n$    -- Les clients qui ont relancé la boutique, et attendent encore.
    'relances', (select count(*) from public.commande_demandes d where d.boutique_id = p_boutique_id and d.genre = 'relance' and d.traitee_le is null),
    -- Le dernier geste de quelqu'un sur une commande$n$);
