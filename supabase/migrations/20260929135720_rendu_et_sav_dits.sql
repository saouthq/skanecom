-- =====================================================================
-- Un remboursement et une demande de SAV qui avance se disent au client
-- (alpha, clients N068d et N050).
--
-- N068d (KHE-2026-00001) : 15 dinars rendus en espèces, sortis de la caisse de
-- Sfax le 4 janvier. Walid ne les avait jamais reçus ; il l'a découvert quatorze
-- jours plus tard. private.avoir_previent n'écrivait que pour un avoir.
--   · Des espèces ou un virement notés rendus mettent « rendu » en file :
--     combien, comment, quel jour, « pas reçu ? dites-le-nous ». Un échange se
--     dit déjà dans les siens. Un retour annulé avant l'envoi retire l'e-mail.
--
-- N050 (SAV-00001) : prise en charge, puis résolue, sans un message au client ;
-- « 2 disjoncteurs neufs l'attendent au magasin » était une note de l'équipe.
--   · Un changement d'étape met « sav » en file (l'article, l'étape, l'issue).
--   · Un mot au client, facultatif, distinct de la note interne
--     (sav_evenements.mot) : il part avec l'e-mail et se relit dans son compte
--     (mes_sav), avec le jour de la dernière étape. Il s'envoie aussi seul.
--   · Résolue en remboursant : un seul e-mail dit les deux.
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
-- 1. L'argent rendu
-- ---------------------------------------------------------------------
create function private.rendu_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  if not coalesce((private.reglage(new.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) then return null; end if;
  select * into v_c from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  if private.courriel_du_client(v_c) is null then return null; end if;
  perform private.courriel_commande(new.boutique_id, new.commande_id, 'rendu',
    jsonb_build_object('rendu', new.id, 'montant_millimes', new.montant_millimes - new.deduit_millimes, 'deduit_millimes', new.deduit_millimes, 'mode', new.mode, 'le', new.created_at));
  return null;
end;
$$;

create function private.rendu_retire_courriel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.courriels_commandes e
     set detail = coalesce((select jsonb_agg(d.v order by d.n) from jsonb_array_elements(e.detail) with ordinality as d(v, n) where d.v ->> 'rendu' is distinct from old.id::text), '[]'::jsonb)
   where e.boutique_id = old.boutique_id and e.commande_id = old.commande_id and e.evenement = 'rendu' and e.etat = 'a_envoyer';
  delete from public.courriels_commandes e
   where e.boutique_id = old.boutique_id and e.commande_id = old.commande_id and e.evenement = 'rendu' and e.etat = 'a_envoyer' and e.detail = '[]'::jsonb;
  return old;
end;
$$;
revoke execute on function private.rendu_previent(), private.rendu_retire_courriel() from public, anon, authenticated, service_role;

create trigger commande_remboursements_rendu_previent after insert on public.commande_remboursements
  for each row when (new.mode in ('especes', 'virement') and new.echange_id is null and new.montant_millimes > new.deduit_millimes)
  execute function private.rendu_previent();
create trigger commande_remboursements_rendu_retire_courriel before delete on public.commande_remboursements
  for each row when (old.mode in ('especes', 'virement') and old.echange_id is null)
  execute function private.rendu_retire_courriel();

-- ---------------------------------------------------------------------
-- 2. La demande de SAV : l'étape, et un mot au client
-- ---------------------------------------------------------------------
alter table public.sav_evenements add column mot text
  constraint sav_evenements_mot_check check (mot is null or char_length(mot) between 1 and 1000);
comment on column public.sav_evenements.mot is 'Le mot écrit au client avec cette étape : il le lit dans son compte et le reçoit par e-mail. La note, elle, reste à l''équipe.';

create function private.sav_previent(p_sav uuid, p_boutique_id uuid, p_avant public.statut_sav, p_mot text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.sav_demandes;
  v_c public.commandes;
  v_d jsonb;
begin
  if not coalesce((private.reglage(p_boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) then return; end if;
  select * into v_s from public.sav_demandes s where s.boutique_id = p_boutique_id and s.id = p_sav;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.id = v_s.commande_id;
  if private.courriel_du_client(v_c) is null then return; end if;
  v_d := jsonb_build_object('sav', v_s.numero, 'piece', concat_ws(' · ', v_s.produit_nom, nullif(v_s.variante_libelle, '')), 'statut', v_s.statut, 'avant', p_avant, 'issue', v_s.issue, 'mot', p_mot);
  -- Remboursée du même geste : l'e-mail qui dit la somme (ou l'avoir) dit aussi la demande.
  update public.courriels_commandes e set detail = jsonb_set(e.detail, '{-1}', e.detail -> -1 || (v_d - 'piece' - 'avant'))
   where e.boutique_id = p_boutique_id and e.commande_id = v_c.id and e.evenement in ('rendu', 'avoir') and e.etat = 'a_envoyer' and e.cree_le = now()
     and v_s.issue = 'remboursement' and p_avant <> v_s.statut;
  if not found then
    perform private.courriel_commande(p_boutique_id, v_c.id, 'sav', v_d);
  end if;
end;
$$;
revoke execute on function private.sav_previent(uuid, uuid, public.statut_sav, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb)',
  $a$p_remboursement jsonb DEFAULT NULL::jsonb)$a$, $b$p_remboursement jsonb DEFAULT NULL::jsonb, p_mot text DEFAULT NULL::text)$b$,
  $a$  v_note text := nullif(btrim(coalesce(p_note, '')), '');
$a$, $b$  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_mot  text := nullif(btrim(coalesce(p_mot, '')), '');
$b$,
  $a$  if p_vers = v_s.statut then
    -- Une note, sans changer d'étape.
    if v_note is null then$a$, $b$  if char_length(v_mot) > 1000 then
    raise exception 'Mot au client trop long (1 000 caractères au plus)' using errcode = 'check_violation', hint = 'mot';
  end if;

  if p_vers = v_s.statut then
    -- Une note, ou un mot au client, sans changer d'étape.
    if v_note is null and v_mot is null then$b$,
  $a$statut_apres, issue, note, auteur_id)$a$, $b$statut_apres, issue, note, mot, auteur_id)$b$,
  $a$          v_note, auth.uid());
$a$, $b$          v_note, v_mot, auth.uid());
  if p_vers <> v_s.statut or v_mot is not null then
    perform private.sav_previent(v_s.id, p_boutique_id, v_s.statut, v_mot);
  end if;
$b$);
drop function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb);
revoke execute on function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb, text) from public, anon;
grant execute on function public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text, jsonb, text) to authenticated, service_role;

select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$'issue', e.issue, 'note', e.note,$a$, $b$'issue', e.issue, 'note', e.note, 'mot', e.mot,$b$,
  $a$'compte', cl.user_id is not null,$a$, $b$'compte', cl.user_id is not null,
                                         -- Comment il saura : l'e-mail part, ou pourquoi il ne part pas.
                                         'courriel', case when private.courriel_du_client(v_c) is null then 'sans_adresse'
                                                          when coalesce((private.reglage(p_boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) then 'part' else 'eteint' end,$b$);

select pg_temp.retouche('public.mes_sav(uuid)',
  $a$'cloturee_le', s.cloturee_at)$a$,
  $b$'cloturee_le', s.cloturee_at,
           'change_le', (select max(e.created_at) from public.sav_evenements e where e.boutique_id = s.boutique_id and e.sav_id = s.id and e.statut_avant is distinct from e.statut_apres),
           -- Ce que la boutique lui a écrit ; ses notes à elle n'en sortent jamais.
           'mots', coalesce((select jsonb_agg(jsonb_build_object('le', e.created_at, 'mot', e.mot) order by e.created_at, e.id)
                               from public.sav_evenements e where e.boutique_id = s.boutique_id and e.sav_id = s.id and e.mot is not null), '[]'::jsonb))$b$);
