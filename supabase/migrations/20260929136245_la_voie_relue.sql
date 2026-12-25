-- =====================================================================
-- La voie d'une demande, relue pour la casser (clients N079, N082 ; suite de
-- …_la_voie_se_dit_partout). Joué contre la base, au suivi, avec un numéro
-- de commande et un téléphone qui n'étaient pas à lui, un inconnu pouvait :
--
--  · se dire connecté : « (Depuis le compte) », tapé avec une espace
--    insécable, ou emboîté trois fois, passait le nettoyage ;
--  · faire taire le vrai client : quatre messages de 500 lettres au suivi
--    remplissaient la case, et « Ce n'est pas moi », écrit du compte, était
--    refusé (« La boutique n'a pas encore lu vos messages précédents ») ;
--  · inonder la boutique et le client : « Je n'en veux plus », « Finalement,
--    je la garde », « Je n'en veux plus »… un e-mail à chacun, sans fin.
--
-- Et sans mauvaise intention :
--  · « Finalement, je la garde » s'ajoutait sans bruit à un message pas
--    encore lu : la boutique avait reçu « il n'en veut plus » par e-mail, et
--    jamais la suite. Sur une case pleine, le mot se perdait même tout à fait ;
--  · demandée, retirée, puis redemandée : la boutique lisait « Ne corrigez
--    rien » sous la correction à appliquer ;
--  · une adresse corrigée sur une demande du suivi se lisait « à votre
--    demande », comme l'annulation avant.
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
-- 1. Personne n'écrit la provenance à la place de la base
-- ---------------------------------------------------------------------
-- Toutes les espaces (l'insécable, la fine, l'invisible) et toutes les parenthèses ; tant qu'il en reste.
create or replace function private.sans_provenance(p_texte text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_vide constant text := '[\s\u00a0\u00ad\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u3000\ufeff]';
  v_motif constant text := replace('[(\[{\uff08]_*(au_+suivi_*,?_*sans_+se_+connecter|depuis_+(le|son|mon)_+compte)_*[)\]}\uff09]', '_', c_vide);
  v_texte text := p_texte;
  v_avant text;
begin
  loop
    v_avant := v_texte;
    v_texte := regexp_replace(v_texte, v_motif, '', 'gi');
    exit when v_texte is not distinct from v_avant;
  end loop;
  return btrim(v_texte);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Le compte se fait toujours entendre ; un retrait se dit toujours
-- ---------------------------------------------------------------------
-- `p_a_dire` : la phrase d'un retrait. Elle trouve sa place, et la boutique en est prévenue : on lui avait dit le contraire.
drop function private.mot_du_client(public.commandes, text, text);
create function private.mot_du_client(p_c public.commandes, p_mot text, p_voie text, p_a_dire boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d     public.commande_demandes;
  v_mot   text := nullif(private.sans_provenance(p_mot), '');
  v_suite text;
  v_fin   text;
begin
  if v_mot is null then return 'mot'; end if;
  select * into v_d from public.commande_demandes d
   where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = 'message' and d.traitee_le is null for update;
  if not found then
    insert into public.commande_demandes (boutique_id, commande_id, genre, message, voie) values (p_c.boutique_id, p_c.id, 'message', v_mot, p_voie)
    on conflict (commande_id, genre) where traitee_le is null do nothing;
    return null;
  end if;
  v_fin := private.voie_du_dernier_mot(v_d.message, v_d.voie);
  v_suite := private.mots_a_la_suite(v_d.message, v_d.voie, v_mot, p_voie);
  if char_length(v_suite) > 2000 then
    -- Remplie au suivi, par un autre peut-être : « Ce n'est pas moi » passe devant, les plus vieux mots s'effacent.
    if not (p_a_dire or (p_voie = 'compte' and v_d.voie = 'suivi')) then return 'long'; end if;
    v_suite := private.mots_a_la_suite('… ' || right(v_d.message, 1900 - char_length(v_mot)), v_fin, v_mot, p_voie);
  end if;
  -- Une part écrite au suivi : tout le message se vérifie avant de s'y fier.
  update public.commande_demandes d set message = v_suite, voie = case when p_voie = 'suivi' then 'suivi' else d.voie end
   where d.boutique_id = p_c.boutique_id and d.id = v_d.id;
  -- La suite vient d'ailleurs (« Ce n'est pas moi »), ou dit le contraire (« je la garde ») : on prévient la boutique de nouveau.
  if p_a_dire or v_fin is distinct from p_voie then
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
revoke all on function private.mot_du_client(public.commandes, text, text, boolean) from public, anon, authenticated, service_role;

-- La phrase d'un retrait, écrite une fois : elle se dit au retrait, et s'efface quand il redemande.
create function private.mot_du_retrait(p_genre text)
returns text language sql immutable set search_path = '' as $$
  select case p_genre
    when 'plus_voulue' then 'Je garde ma commande : ne tenez plus compte de « Je n''en veux plus ».'
    when 'a_annuler'   then 'Je garde ma commande : ne tenez plus compte de la demande d''annulation.'
    when 'a_corriger'  then 'Ne corrigez rien : ma commande reste comme elle est.'
    when 'echange'     then 'Je garde ma pièce : ne tenez plus compte de la demande d''échange.' end
$$;
revoke all on function private.mot_du_retrait(text) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.demande_retiree(public.commandes, text, text)',
  $a$  v_dit text := case p_genre
    when 'plus_voulue' then 'Je garde ma commande : ne tenez plus compte de « Je n''en veux plus ».'
    when 'a_annuler'   then 'Je garde ma commande : ne tenez plus compte de la demande d''annulation.'
    when 'a_corriger'  then 'Ne corrigez rien : ma commande reste comme elle est.'
    when 'echange'     then 'Je garde ma pièce : ne tenez plus compte de la demande d''échange.' end;$a$,
  $b$  v_dit text := private.mot_du_retrait(p_genre);$b$,
  $a$perform private.mot_du_client(p_c, v_dit, p_voie);$a$, $b$perform private.mot_du_client(p_c, v_dit, p_voie, true);$b$);

-- Il redemande ce qu'il venait de retirer : « Ne corrigez rien », pas encore lu, dirait le contraire de sa demande. La demande retirée, elle, reste écrite.
-- Au suivi, on n'efface pas ce qui vient du compte : « Ce n'est pas moi » reste, quoi qu'un autre redemande.
create function private.oublie_le_retrait(p_d public.commande_demandes)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dit   text := private.mot_du_retrait(p_d.genre);
  v_m     public.commande_demandes;
  v_reste text;
begin
  if v_dit is null then return; end if;
  select * into v_m from public.commande_demandes d
   where d.boutique_id = p_d.boutique_id and d.commande_id = p_d.commande_id and d.genre = 'message' and d.traitee_le is null for update;
  if not found or right(v_m.message, char_length(v_dit)) <> v_dit then return; end if;
  if p_d.voie = 'suivi' and private.voie_du_dernier_mot(v_m.message, v_m.voie) = 'compte' then return; end if;
  v_reste := regexp_replace(left(v_m.message, -char_length(v_dit)), E'\\n(\\((Au suivi, sans se connecter|Depuis le compte)\\) )?$', '');
  if v_reste = '' then
    delete from public.commande_demandes d where d.boutique_id = v_m.boutique_id and d.id = v_m.id;
  else
    update public.commande_demandes d set message = v_reste where d.boutique_id = v_m.boutique_id and d.id = v_m.id;
  end if;
end;
$$;
revoke all on function private.oublie_le_retrait(public.commande_demandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.demande_previent()',
  $a$  perform private.demande_dite_a_l_equipe(new);$a$,
  $b$  perform private.oublie_le_retrait(new);
  perform private.demande_dite_a_l_equipe(new);$b$);

-- ---------------------------------------------------------------------
-- 3. On change d'avis, pas dix fois par jour
-- ---------------------------------------------------------------------
-- La même demande, déjà faite et retirée deux fois dans la journée : la troisième se dit au téléphone.
create function private.change_trop_d_avis(p_c public.commandes, p_genre text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 2 from public.commande_demandes d
   where d.boutique_id = p_c.boutique_id and d.commande_id = p_c.id and d.genre = p_genre and d.issue = 'retiree' and d.traitee_le > now() - interval '1 day'
$$;
revoke all on function private.change_trop_d_avis(public.commandes, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
  $a$    when p_genre = 'non_recue' then case$a$,
  $b$    when p_genre in ('plus_voulue', 'echange') and private.change_trop_d_avis(p_c, p_genre) then 'change_avis'
    when p_genre = 'non_recue' then case$b$);
select pg_temp.retouche('public.annuler_suivie(uuid, text, text)',
  $a$  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;$a$,
  $b$  if v_raison is null and private.change_trop_d_avis(v_c, 'a_annuler') then v_raison := 'change_avis'; end if;
  if v_raison is not null then return jsonb_build_object('ok', false, 'raison', v_raison); end if;$b$);
select pg_temp.retouche('public.corriger_commande_suivie(uuid, text, text, jsonb, boolean, bigint)',
  $a$  if private.commande_a_compte(v_c) then return jsonb_build_object('ok', false, 'raison', 'connexion'); end if;$a$,
  $b$  if private.commande_a_compte(v_c) then return jsonb_build_object('ok', false, 'raison', 'connexion'); end if;
  if private.change_trop_d_avis(v_c, 'a_corriger') then return jsonb_build_object('ok', false, 'raison', 'change_avis'); end if;$b$);

-- Le client : un e-mail par heure pour une même demande, même retirée puis refaite.
select pg_temp.retouche('private.demande_dite_au_client(public.commande_demandes, boolean)',
  $a$     and not (p_suite and exists$a$,
  $b$     and not exists (select 1 from public.commande_demandes d where d.commande_id = v_c.id and d.genre = p_d.genre and d.voie = 'suivi' and d.id <> p_d.id and d.cree_le > now() - interval '1 hour')
     and not (p_suite and exists$b$);

-- « retirer » ne se lit que d'un oui franc : autre chose ne fait pas une erreur.
select pg_temp.retouche('private.demande_client(public.commandes, jsonb)',
  $a$if coalesce((p_champs ->> 'retirer')::boolean, false) then$a$, $b$if p_champs ->> 'retirer' = 'true' then$b$);

-- ---------------------------------------------------------------------
-- 4. Corrigée sur une demande du suivi : pas « à votre demande »
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.changements_pour_acheteur(public.commandes, boolean)',
  $a$'par', e.detail ->> 'par',$a$,
  $b$'par', e.detail ->> 'par', 'au_suivi', case when e.detail ->> 'voie' in ('demande', 'suivi') then true end,$b$);
