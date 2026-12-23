-- =====================================================================
-- SkanEcom · ce que la boutique change, le client l'apprend ; prête, il est prévenu
-- (testeurs du 28/12 : clients N038, N040, N013)
-- =====================================================================
-- Karim commande pour Gabès. La boutique corrige l'adresse (Akouda, Sousse)
-- et le prix (67 → 64), puis la dit livrée. Il ne l'apprend qu'en ouvrant son
-- compte, où rien ne dit que l'adresse a changé, ni quand, ni par qui.
-- L'inverse existait (…_corriger_commande : le client corrige, l'équipe le
-- voit). Hichem, connecté par SMS, n'a pas su que sa commande l'attendait au
-- magasin depuis des jours : l'e-mail part à qui a une adresse ; à lui, rien,
-- et personne à la boutique ne le savait.
--
--   · une adresse, des articles ou un magasin de retrait changés par
--     l'équipe : le client reçoit l'e-mail « Votre commande a changé » et, si
--     la boutique en envoie, le SMS ou le message WhatsApp ; sa commande dit
--     ce qui a changé, quand, et que c'est la boutique ;
--   · la fiche dit à la boutique si CE client a été prévenu, et par quoi. Rien
--     ne part vers lui ? Elle le dit, propose le message tout prêt, et retient
--     qui l'a prévenu, quand, comment (commande_prevenances).
-- Aucune promesse au client d'un message qui ne partirait pas : ce qui n'est
-- pas automatique est écrit pour l'équipe, pas pour lui.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Un changement, écrit pour être relu
-- ---------------------------------------------------------------------
alter table public.commande_evenements add column detail jsonb;
comment on column public.commande_evenements.detail is 'Un changement fait par l''équipe : quoi (adresse, articles, magasin), avant, après, et le total des deux côtés. Le client le lit sur sa commande.';

alter table public.messages_commandes drop constraint messages_commandes_evenement_check;
alter table public.messages_commandes add constraint messages_commandes_evenement_check
  check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee'));

-- L'équipe a changé quelque chose : le client est prévenu, par ce que la boutique envoie.
create function private.changement_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c     public.commandes;
  v_canal text;
begin
  select * into v_c from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  -- Au comptoir, le client est là. Un changement de lieu ne le regarde que s'il vient y retirer sa commande.
  if v_c.sur_place or (new.detail ->> 'quoi' = 'magasin' and v_c.mode_livraison <> 'retrait') then return null; end if;
  if coalesce((private.reglage(new.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) and private.courriel_du_client(v_c) is not null then
    perform private.courriel_commande(new.boutique_id, new.commande_id, 'modifiee', new.detail);
  end if;
  v_canal := coalesce(private.reglage(new.boutique_id, 'commande.messages_client') #>> '{}', 'aucun');
  if v_canal in ('sms', 'whatsapp') then
    insert into public.messages_commandes (boutique_id, commande_id, evenement, canal) values (new.boutique_id, new.commande_id, 'modifiee', v_canal)
    on conflict (commande_id, evenement) do update set canal = excluded.canal, etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now();
  end if;
  return null;
end;
$$;
revoke execute on function private.changement_previent() from public, anon, authenticated, service_role;
create trigger commande_evenements_previent after insert on public.commande_evenements
  for each row when (new.detail ->> 'quoi' is not null) execute function private.changement_previent();

-- Le magasin où retirer sa commande a changé (gestion_changer_lieu_commande écrit « Lieu changé : A → B »).
create function private.magasin_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id and c.mode_livraison = 'retrait' and not c.sur_place) then
    new.detail := jsonb_build_object('quoi', 'magasin', 'avant', split_part(substr(new.commentaire, 15), ' → ', 1), 'apres', split_part(split_part(substr(new.commentaire, 15), ' → ', 2), ' (', 1));
  end if;
  return new;
end;
$$;
revoke execute on function private.magasin_change() from public, anon, authenticated, service_role;
create trigger commande_evenements_magasin before insert on public.commande_evenements
  for each row when (new.commentaire like 'Lieu changé : %' and new.detail is null) execute function private.magasin_change();

-- Ce que le client en lit. p_complet : son compte (la rue) ; sinon le suivi par numéro, qui ne montre jamais l'adresse.
create function private.changements_pour_acheteur(p_c public.commandes, p_complet boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'le', e.created_at, 'quoi', x.quoi,
           'avant', case when x.quoi <> 'adresse' or p_complet then x.avant else e.detail ->> 'lieu_avant' end,
           'apres', case when x.quoi <> 'adresse' or p_complet then x.apres else e.detail ->> 'lieu_apres' end,
           'total_avant', (e.detail ->> 'total_avant')::bigint, 'total_apres', (e.detail ->> 'total_apres')::bigint)) order by e.created_at), '[]'::jsonb)
    from public.commande_evenements e
   cross join lateral (select
     -- Celles d'avant cette migration n'ont que leur phrase : « Adresse changée : A → B ».
     coalesce(e.detail ->> 'quoi', case when e.commentaire like 'Adresse changée : %' then 'adresse' when e.commentaire like 'Modifiée : %' then 'articles' end) as quoi,
     coalesce(e.detail ->> 'avant', split_part(substr(e.commentaire, case when e.commentaire like 'Adresse%' then 19 else 12 end), ' → ', 1)) as avant,
     coalesce(e.detail ->> 'apres', split_part(substr(e.commentaire, case when e.commentaire like 'Adresse%' then 19 else 12 end), ' → ', 2)) as apres) x
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.statut_avant = e.statut_apres and x.quoi is not null and not p_c.sur_place;
$$;
revoke execute on function private.changements_pour_acheteur(public.commandes, boolean) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Prévenu, ou pas : la boutique le sait, et le note
-- ---------------------------------------------------------------------
create table public.commande_prevenances (
  id           uuid primary key default gen_random_uuid(),
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id  uuid not null,
  sujet        text not null check (sujet in ('prete', 'modifiee', 'reponse')),
  canal        text not null check (canal in ('whatsapp', 'appel', 'sms')),
  le           timestamptz not null default clock_timestamp(),
  auteur_id    uuid references auth.users (id) on delete set null,
  unique (boutique_id, id),
  constraint commande_prevenances_commande_fk foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade
);
comment on table public.commande_prevenances is 'Un client que l''équipe a prévenu elle-même (un message WhatsApp, un appel) : de quoi, quand, par qui.';
create index commande_prevenances_commande on public.commande_prevenances (commande_id, sujet, le);
create trigger commande_prevenances_boutique_immuable before update of boutique_id on public.commande_prevenances
  for each row execute function private.boutique_immuable();
alter table public.commande_prevenances enable row level security;
-- Aucune règle : elle se lit et s'écrit par les fonctions seules.
revoke insert, update, delete, truncate on public.commande_prevenances from public, anon, authenticated;

-- De quoi ce client doit être prévenu en ce moment, et depuis quand.
create function private.a_dire_au_client(p_c public.commandes)
returns table (sujet text, depuis timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select 'prete', p_c.expediee_at where p_c.statut = 'expediee' and p_c.mode_livraison = 'retrait' and not p_c.sur_place and p_c.expediee_at is not null
  union all
  select 'modifiee', max(e.created_at) from public.commande_evenements e
   where e.boutique_id = p_c.boutique_id and e.commande_id = p_c.id and e.detail ->> 'quoi' is not null
     and p_c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee') and not p_c.sur_place
  having max(e.created_at) is not null
  union all
  select 'reponse', max(r.le) from (
      select d.traitee_le as le from public.commande_demandes d where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.reponse is not null
      union all select p_c.retractation_traitee_le where p_c.retractation_reponse is not null) r
  having max(r.le) > now() - interval '7 days';
$$;
revoke execute on function private.a_dire_au_client(public.commandes) from public, anon, authenticated, service_role;

-- Pour un sujet : ce qui est parti tout seul, ce que l'équipe a noté.
create function private.etat_prevenance(p_c public.commandes, p_sujet text, p_depuis timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('sujet', p_sujet, 'depuis', p_depuis,
    'courriel', (select jsonb_build_object('etat', e.etat, 'le', coalesce(e.fait_le, e.cree_le)) from public.courriels_commandes e
                  where e.commande_id = p_c.id and e.evenement = case p_sujet when 'prete' then 'expediee' else p_sujet end and e.etat <> 'sans_adresse'),
    'message', (select jsonb_build_object('etat', m.etat, 'canal', m.canal, 'le', coalesce(m.fait_le, m.cree_le)) from public.messages_commandes m
                 where m.commande_id = p_c.id and m.evenement = case p_sujet when 'prete' then 'expediee' else p_sujet end),
    'note', (select jsonb_build_object('canal', n.canal, 'le', n.le, 'auteur', (select u.email from auth.users u where u.id = n.auteur_id)) from public.commande_prevenances n
              where n.commande_id = p_c.id and n.sujet = p_sujet and n.le >= p_depuis order by n.le desc limit 1));
$$;
revoke execute on function private.etat_prevenance(public.commandes, text, timestamptz) from public, anon, authenticated, service_role;

create function private.reste_a_prevenir(p_c public.commandes, p_sujet text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.a_dire_au_client(p_c) a cross join lateral (select private.etat_prevenance(p_c, a.sujet, a.depuis) as x) s
                  where a.sujet = p_sujet and s.x -> 'note' = 'null'::jsonb
                    and coalesce(s.x #>> '{courriel,etat}', '') not in ('fait', 'a_envoyer') and coalesce(s.x #>> '{message,etat}', '') not in ('fait', 'a_envoyer'));
$$;
revoke execute on function private.reste_a_prevenir(public.commandes, text) from public, anon, authenticated, service_role;

create function public.gestion_prevenir(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id);
  if not found then return null; end if;
  return jsonb_build_object(
    -- Pourquoi rien ne part tout seul : la boutique n'envoie pas d'e-mail, ou ce client n'a pas donné d'adresse.
    'courriels', coalesce((private.reglage(p_boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false),
    'adresse', private.courriel_du_client(v_c) is not null,
    'messages', coalesce(private.reglage(p_boutique_id, 'commande.messages_client') #>> '{}', 'aucun'),
    'sujets', coalesce((select jsonb_agg(private.etat_prevenance(v_c, a.sujet, a.depuis) || jsonb_build_object('reste', private.reste_a_prevenir(v_c, a.sujet)) order by a.depuis)
                          from private.a_dire_au_client(v_c) a), '[]'::jsonb),
    -- Le dernier changement, pour l'écrire dans le message.
    'changements', private.changements_pour_acheteur(v_c, true));
end;
$$;
comment on function public.gestion_prevenir(uuid, text) is 'De quoi ce client doit être prévenu (prête, modifiée, une réponse), ce qui est parti tout seul, et ce que l''équipe a noté.';
revoke execute on function public.gestion_prevenir(uuid, text) from public, anon;
grant  execute on function public.gestion_prevenir(uuid, text) to authenticated;

create function public.gestion_noter_prevenu(p_boutique_id uuid, p_numero text, p_sujet text, p_canal text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_c      public.commandes;
  v_depuis timestamptz;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, '{proprietaire,admin,confirmateur,preparateur,vendeur}', null);
  if p_canal is null or p_canal not in ('whatsapp', 'appel', 'sms') then
    raise exception 'Dites comment le client a été prévenu' using errcode = 'check_violation', hint = 'canal';
  end if;
  select a.depuis into v_depuis from private.a_dire_au_client(v_c) a where a.sujet = p_sujet;
  if v_depuis is null then
    raise exception 'Il n''y a plus rien à lui dire sur cette commande' using errcode = 'check_violation', hint = 'change';
  end if;
  -- Deux clics : une note.
  if exists (select 1 from public.commande_prevenances n where n.commande_id = v_c.id and n.sujet = p_sujet and n.le >= v_depuis and n.canal = p_canal and n.le > now() - interval '1 minute') then return; end if;
  insert into public.commande_prevenances (boutique_id, commande_id, sujet, canal, auteur_id) values (p_boutique_id, v_c.id, p_sujet, p_canal, private.auteur());
end;
$$;
comment on function public.gestion_noter_prevenu(uuid, text, text, text) is 'Note que l''équipe a prévenu ce client elle-même (WhatsApp, un appel, un SMS).';
revoke execute on function public.gestion_noter_prevenu(uuid, text, text, text) from public, anon;
grant  execute on function public.gestion_noter_prevenu(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Les deux gestes qui changent une commande le disent en clair
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.gestion_modifier_livraison(p_boutique_id uuid, p_numero text, p_adresse jsonb, p_simuler boolean DEFAULT true, p_total_attendu bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c       public.commandes;
  v_ligne1  text := nullif(btrim(coalesce(p_adresse ->> 'ligne1', '')), '');
  v_ligne2  text := nullif(btrim(coalesce(p_adresse ->> 'ligne2', '')), '');
  v_ville   text := nullif(btrim(coalesce(p_adresse ->> 'ville', '')), '');
  v_gouv    text := nullif(btrim(coalesce(p_adresse ->> 'gouvernorat', '')), '');
  v_cp      text := nullif(btrim(coalesce(p_adresse ->> 'code_postal', '')), '');
  v_lignes  jsonb;
  v_devis   jsonb;
  v_frais   bigint;
  v_total   bigint;
  v_avant   text;
  v_apres   text;
  v_zone    text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Changer l''adresse revient à qui confirme la commande' using errcode = 'insufficient_privilege';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) for update;
  if not found then raise exception 'Commande introuvable' using errcode = 'no_data_found'; end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then return jsonb_build_object('ok', false, 'raison', 'partie'); end if;
  if v_c.mode_livraison <> 'domicile' or v_c.sur_place then return jsonb_build_object('ok', false, 'raison', 'retrait'); end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then return jsonb_build_object('ok', false, 'raison', 'payee'); end if;
  if exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  if exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'devis');
  end if;

  if v_ligne1 is null or v_ville is null or v_gouv is null then return jsonb_build_object('ok', false, 'raison', 'incomplete'); end if;
  if char_length(v_ligne1) > 200 or char_length(coalesce(v_ligne2, '')) > 200 or char_length(v_ville) > 100 then
    return jsonb_build_object('ok', false, 'raison', 'trop_long');
  end if;
  if v_cp is not null and v_cp !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'raison', 'code_postal'); end if;
  if not exists (select 1 from public.gouvernorats g where g.code = v_gouv and g.actif) then
    return jsonb_build_object('ok', false, 'raison', 'gouvernorat');
  end if;

  -- Les frais du nouveau gouvernorat, par le calcul de la vitrine, sur les articles de la commande.
  select coalesce(jsonb_agg(jsonb_build_object('variante_id', l.variante_id, 'quantite', l.quantite)), '[]'::jsonb) into v_lignes
    from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null;
  perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
  v_devis := private.chiffre_commande(p_boutique_id, v_lignes, v_gouv, false);
  perform set_config('skanecom.saisie_client', '', true);
  if v_devis ? 'frais_livraison_millimes' is false or (v_devis ->> 'frais_livraison_millimes') is null then
    return jsonb_build_object('ok', false, 'raison', 'hors_zone');
  end if;
  -- Un échange : les frais convenus avec le client restent (…_echange_contre).
  v_frais := case when v_c.frais_livraison_millimes = 0 or v_c.echange_de is not null then v_c.frais_livraison_millimes else (v_devis ->> 'frais_livraison_millimes')::bigint end;
  v_total := v_c.sous_total_millimes + v_frais - v_c.remise_millimes;
  v_zone := coalesce(v_devis -> 'zone' ->> 'nom_fr', v_devis -> 'zone' ->> 'nom_ar');

  v_avant := concat_ws(', ', v_c.livraison_ligne1, v_c.livraison_ligne2, concat_ws(' ', v_c.livraison_code_postal, v_c.livraison_ville),
                       (select nullif(g.nom_fr, v_c.livraison_ville) from public.gouvernorats g where g.code = v_c.livraison_gouvernorat));
  -- « Sfax », pas « Sfax, Sfax » : le client relit cette phrase sur sa commande.
  v_apres := concat_ws(', ', v_ligne1, v_ligne2, concat_ws(' ', v_cp, v_ville), (select nullif(g.nom_fr, v_ville) from public.gouvernorats g where g.code = v_gouv));

  if p_simuler or p_total_attendu is distinct from v_total then
    return jsonb_build_object('ok', true, 'enregistree', false, 'total_change', not p_simuler,
      'frais_avant_millimes', v_c.frais_livraison_millimes, 'frais_livraison_millimes', v_frais, 'zone', v_zone,
      'total_avant_millimes', v_c.total_millimes, 'total_millimes', v_total, 'avant', v_avant, 'apres', v_apres);
  end if;

  update public.commandes
     set livraison_ligne1 = v_ligne1, livraison_ligne2 = v_ligne2, livraison_ville = v_ville, livraison_gouvernorat = v_gouv,
         livraison_code_postal = v_cp, livraison_zone_nom = coalesce(v_zone, livraison_zone_nom),
         frais_livraison_millimes = v_frais, total_millimes = v_total
   where boutique_id = p_boutique_id and id = v_c.id;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Adresse changée : ' || coalesce(v_avant, '—') || ' → ' || v_apres, private.auteur(),
          case when v_apres is distinct from v_avant or v_total <> v_c.total_millimes then jsonb_build_object('quoi', 'adresse', 'avant', v_avant, 'apres', v_apres,
            'lieu_avant', concat_ws(', ', v_c.livraison_ville, (select nullif(g.nom_fr, v_c.livraison_ville) from public.gouvernorats g where g.code = v_c.livraison_gouvernorat)),
            'lieu_apres', concat_ws(', ', v_ville, (select nullif(g.nom_fr, v_ville) from public.gouvernorats g where g.code = v_gouv)),
            'total_avant', v_c.total_millimes, 'total_apres', v_total) end);
  return jsonb_build_object('ok', true, 'enregistree', true, 'total_millimes', v_total, 'frais_livraison_millimes', v_frais);
end;
$function$;

CREATE OR REPLACE FUNCTION public.gestion_modifier_commande(p_boutique_id uuid, p_numero text, p_lignes jsonb, p_simuler boolean DEFAULT true, p_total_attendu bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_c        public.commandes;
  v_l        record;
  v_stock    integer;
  v_devis    jsonb;
  v_frais    bigint;
  v_remise   bigint;
  v_total    bigint;
  v_avant    text;
  v_apres    text;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
  v_res      jsonb;
  v_msg      text;
  v_detail   text;
begin
  if not private.est_membre(p_boutique_id, '{proprietaire,admin,confirmateur}') then
    raise exception 'Modifier une commande revient à qui la confirme' using errcode = 'insufficient_privilege';
  end if;
  select * into v_c from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero and private.a_ma_portee(c.boutique_id, c.lieu_id) for update;
  if not found then
    raise exception 'Commande introuvable' using errcode = 'no_data_found';
  end if;
  if v_c.statut not in ('a_arbitrer', 'recue', 'confirmee') then
    return jsonb_build_object('ok', false, 'raison', 'partie');
  end if;
  -- Un échange : ses prix tiennent à la pièce rendue. Il s'annule et se refait (…_echange_contre).
  if v_c.echange_de is not null then
    return jsonb_build_object('ok', false, 'raison', 'echange');
  end if;
  if v_c.mode_paiement not in ('cod', 'echeance') or v_c.statut_paiement = 'paye' or v_c.regle_millimes > 0 then
    return jsonb_build_object('ok', false, 'raison', 'payee');
  end if;
  if v_c.code_promo_id is not null then
    return jsonb_build_object('ok', false, 'raison', 'code_promo');
  end if;
  if exists (select 1 from public.skanfact_envois s where s.boutique_id = p_boutique_id and s.commande_id = v_c.id
              and s.genre = 'facture' and (s.etat = 'fait' or s.corps is not null)) then
    return jsonb_build_object('ok', false, 'raison', 'facturee');
  end if;
  if exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = v_c.id) then
    return jsonb_build_object('ok', false, 'raison', 'devis');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is null) then
    return jsonb_build_object('ok', false, 'raison', 'ligne_retiree');
  end if;
  if exists (select 1 from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.precommande) then
    return jsonb_build_object('ok', false, 'raison', 'precommande');
  end if;
  if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    return jsonb_build_object('ok', false, 'raison', 'vide');
  end if;

  select string_agg(l.quantite || ' × ' || l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', ''), ', ' order by l.created_at)
    into v_avant from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

  begin
    -- Le stock des lignes d'avant revient, puis elles s'effacent.
    for v_l in
      select l.variante_id, l.quantite from public.commande_lignes l
       where l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.variante_id is not null
       order by l.variante_id
    loop
      perform set_config('skanecom.ecriture_stock', 'on', true);
      update public.variantes set stock = stock + v_l.quantite
       where boutique_id = p_boutique_id and id = v_l.variante_id
      returning stock into v_stock;
      perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
      insert into public.stock_mouvements (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
      values (p_boutique_id, v_l.variante_id, v_l.quantite, v_stock, 'annulation', v_c.id, 'Commande ' || v_c.numero || ' — modifiée', private.auteur());
    end loop;
    delete from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

    -- Le nouveau chiffrage : le même que la vitrine (aux prix pro du client s'il en a).
    perform 1 from public.variantes v
     where v.boutique_id = p_boutique_id and v.id in (select d.variante_id from private.lignes_panier(p_lignes) d)
     order by v.id for update;
    perform set_config('skanecom.saisie_client', coalesce(v_c.client_id::text, ''), true);
    v_devis := private.chiffre_commande(p_boutique_id, p_lignes,
                 case when v_c.mode_livraison = 'domicile' then v_c.livraison_gouvernorat end, v_c.mode_livraison = 'retrait');
    perform set_config('skanecom.saisie_client', '', true);
    if not coalesce((v_devis ->> 'complet')::boolean, false) then
      raise exception 'stock' using errcode = 'P0001', detail = (v_devis -> 'lignes')::text;
    end if;

    -- Une livraison offerte le reste ; au comptoir, aucuns frais ; la remise de la saisie, plafonnée.
    v_frais := case when v_c.sur_place or v_c.frais_livraison_millimes = 0 then 0 else (v_devis ->> 'frais_livraison_millimes')::bigint end;
    v_remise := least(v_c.remise_millimes, (v_devis ->> 'sous_total_millimes')::bigint);
    v_total := (v_devis ->> 'sous_total_millimes')::bigint + v_frais - v_remise;

    insert into public.commande_lignes
      (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku,
       prix_unitaire_millimes, quantite, total_ligne_millimes, lot_id, lot_nom, remise_lot_millimes, precommande, precommande_arrivage_id)
    select p_boutique_id, v_c.id, (l ->> 'variante_id')::uuid, l ->> 'produit_nom', l ->> 'variante_libelle',
           l ->> 'sku', (l ->> 'prix_unitaire_millimes')::bigint, (l ->> 'quantite')::integer,
           (l ->> 'total_ligne_millimes')::bigint, (l ->> 'lot_id')::uuid, l ->> 'lot',
           coalesce((l ->> 'remise_lot_millimes')::bigint, 0),
           coalesce(jsonb_typeof(l -> 'precommande') = 'object', false), (l #>> '{precommande,arrivage_id}')::uuid
      from jsonb_array_elements(v_devis -> 'lignes') l;

    select string_agg(l.quantite || ' × ' || l.produit_nom || coalesce(' (' || nullif(l.variante_libelle, '') || ')', ''), ', ' order by l.created_at)
      into v_apres from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id;

    v_res := jsonb_build_object('ok', true,
      'lignes', (select jsonb_agg(jsonb_build_object('produit', l.produit_nom, 'libelle', l.variante_libelle, 'quantite', l.quantite,
                   'prix_unitaire_millimes', l.prix_unitaire_millimes, 'total_ligne_millimes', l.total_ligne_millimes) order by l.created_at)
                   from public.commande_lignes l where l.boutique_id = p_boutique_id and l.commande_id = v_c.id),
      'sous_total_millimes', (v_devis ->> 'sous_total_millimes')::bigint,
      'frais_livraison_millimes', v_frais, 'remise_millimes', v_remise, 'total_millimes', v_total,
      'total_avant_millimes', v_c.total_millimes, 'avant', v_avant, 'apres', v_apres);

    if p_simuler or p_total_attendu is distinct from v_total then
      -- Tout s'annule (le bloc retombe) : l'écran montre, rien n'est écrit.
      raise exception 'simulation' using errcode = 'P0001', detail = v_res::text;
    end if;

    update public.commandes
       set sous_total_millimes = (v_devis ->> 'sous_total_millimes')::bigint, frais_livraison_millimes = v_frais,
           remise_millimes = v_remise, total_millimes = v_total
     where boutique_id = p_boutique_id and id = v_c.id;
    insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id, detail)
    values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, 'Modifiée : ' || coalesce(v_avant, '—') || ' → ' || coalesce(v_apres, '—'), private.auteur(),
            case when v_apres is distinct from v_avant or v_total <> v_c.total_millimes then jsonb_build_object('quoi', 'articles', 'avant', v_avant, 'apres', v_apres,
              'total_avant', v_c.total_millimes, 'total_apres', v_total) end);
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_msg = message_text, v_detail = pg_exception_detail;
    if v_msg = 'simulation' then
      -- Rien n'est écrit : le nouveau chiffrage, et si le total attendu avait changé.
      return v_detail::jsonb || jsonb_build_object('enregistree', false, 'total_change', not p_simuler);
    elsif v_msg = 'stock' then
      return jsonb_build_object('ok', false, 'raison', 'stock', 'lignes', v_detail::jsonb);
    end if;
    raise;
  end;
  return v_res || jsonb_build_object('enregistree', true);
end;
$function$;

-- ---------------------------------------------------------------------
-- 4. Le SMS ou le message d'un échange se dit autrement
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.messages_commandes_file(p_boutique_id uuid DEFAULT NULL::uuid, p_limite integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_m      public.messages_commandes;
  v_c      public.commandes;
  v_sortie jsonb := '[]'::jsonb;
begin
  for v_m in
    select * from public.messages_commandes m
     where m.etat = 'a_envoyer' and m.prochain_essai <= now()
       and (p_boutique_id is null or m.boutique_id = p_boutique_id)
     order by m.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
    select * into v_c from public.commandes c where c.id = v_m.commande_id;
    if coalesce(v_c.contact_telephone, '') !~ '^\+?[0-9 ]{8,16}$' then
      update public.messages_commandes set etat = 'sans_numero', fait_le = now() where id = v_m.id;
      continue;
    end if;
    update public.messages_commandes set essais = essais + 1, prochain_essai = now() + interval '2 minutes' where id = v_m.id;
    v_sortie := v_sortie || jsonb_build_object(
      'id', v_m.id, 'evenement', v_m.evenement, 'canal', v_m.canal, 'a', v_c.contact_telephone,
      'boutique', (select jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom,
                                             'hote', (select d.hote from plateforme.domaines d where d.boutique_id = b.id and d.principal limit 1))
                     from plateforme.boutiques b where b.id = v_m.boutique_id),
      'commande', jsonb_build_object('numero', v_c.numero, 'contact_nom', v_c.contact_nom, 'total_millimes', v_c.total_millimes,
                                     'mode_paiement', v_c.mode_paiement, 'reglement', private.reglement_convenu(v_c), 'mode_livraison', v_c.mode_livraison,
                                     'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi, 'echange', v_c.echange_de is not null,
                                     'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end));
  end loop;
  return v_sortie;
end;
$function$;
