-- =====================================================================
-- Les mêmes coupures pour chaque message au client, par e-mail et par SMS.
--
-- Trois chantiers réunis écrivent dans les mêmes files (la demande faite
-- au suivi, le rappel d'échéance, le retard), chacun avec ses coupures :
--
-- · Boutique suspendue ou fermée : l'équipe finit ses commandes, le client
--   garde son suivi. Le SMS de l'étape partait, l'e-mail non : la file le
--   prenait, l'application ne savait plus lire la boutique, et cinq essais
--   plus tard il était « refusé », pendant que le suivi disait « elle vous
--   a répondu par e-mail ». Les deux partent maintenant (l'application lit
--   la boutique fermée).
-- · Suspendue pour fraude : on ne renvoie personne vers elle
--   (public.boutique_non_servie). Rien ne part plus en son nom à un
--   client, ni e-mail ni SMS : la fiche dit à l'équipe que ce n'est pas parti.
-- · Une relance d'office (retard, échéance) en file quand la boutique
--   ferme n'est plus à envoyer : une boutique suspendue ne relance personne.
-- · Une boutique de démonstration n'a que des clients inventés, au numéro
--   tiré au hasard : les tâches d'office ne leur écrivent jamais, comme
--   le rappel au commerçant (…_rappel_au_commercant).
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

-- Rien ne part en son nom à un client : suspendue pour fraude ; ou, pour une relance d'office, dès qu'elle n'est plus ouverte.
create function private.message_coupe(p_boutique_id uuid, p_evenement text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from plateforme.boutiques b
                  where b.id = p_boutique_id and b.statut <> 'active' and p_evenement not in ('equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande')
                    and (b.suspension_motif = 'securite' or p_evenement in ('retard', 'echeance_bientot', 'echeance_passee')));
$$;
comment on function private.message_coupe(uuid, text) is 'Les deux files (e-mails, SMS) la lisent au moment d''envoyer : ce message ne part pas au nom de cette boutique.';
revoke all on function private.message_coupe(uuid, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$       and not private.echeance_a_rappeler(v_c, v_e.evenement, (v_e.detail -> -1 ->> 'echeance')::date, private.jour_tunis()) then$a$,
  $b$       and (private.message_coupe(v_e.boutique_id, v_e.evenement)
            or not private.echeance_a_rappeler(v_c, v_e.evenement, (v_e.detail -> -1 ->> 'echeance')::date, private.jour_tunis())) then$b$,
  $a$    if v_e.evenement in ('equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande') then
      select array_agg$a$,
  $b$    if private.message_coupe(v_e.boutique_id, v_e.evenement) then
      update public.courriels_commandes set etat = 'refuse', fait_le = now(), erreur = 'Boutique fermée : ce message ne part pas en son nom.' where id = v_e.id;
      continue;
    end if;
    if v_e.evenement in ('equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande') then
      select array_agg$b$);

select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$    if coalesce(v_c.contact_telephone, '') !~ '^\+?[0-9 ]{8,16}$' then$a$,
  $b$    if private.message_coupe(v_m.boutique_id, v_m.evenement) then
      update public.messages_commandes set etat = 'refuse', fait_le = now(), erreur = 'Boutique fermée : ce message ne part pas en son nom.' where id = v_m.id;
      continue;
    end if;
    if coalesce(v_c.contact_telephone, '') !~ '^\+?[0-9 ]{8,16}$' then$b$);

select pg_temp.retouche('public.commandes_echeances_rappeler(integer, timestamp with time zone)',
  $a$where b.statut = 'active' and exists$a$, $b$where b.statut = 'active' and not b.demonstration and exists$b$);
select pg_temp.retouche('public.commandes_retards_prevenir(integer, timestamp with time zone)',
  $a$where b.statut = 'active' and exists$a$, $b$where b.statut = 'active' and not b.demonstration and exists$b$);
