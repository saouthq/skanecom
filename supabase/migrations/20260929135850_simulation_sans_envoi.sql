-- =====================================================================
-- Une démonstration n'écrit à personne (alpha, console N092). « Simuler
-- l'activité » de Linge de Souad a créé 155 commandes, et chacune a mis en
-- file ses e-mails : 725 lignes. Aucune adresse, donc rien n'est parti ;
-- mais un prospect invité dans la démonstration aurait reçu 140 « Nouvelle
-- commande », et des SMS allumés seraient partis à des numéros au hasard.
--
-- Et la file de toutes les boutiques prenait les dix plus vieilles lignes,
-- les classait « sans adresse » et rendait une liste vide : le passage de
-- l'heure s'arrêtait là. L'e-mail d'une vraie boutique, derrière, attendait
-- 66 heures.
--
-- 1. pendant une simulation, aucune file ne prend rien ;
-- 2. ce qui attendait pour une démonstration est retiré ;
-- 3. une ligne sans destinataire ne compte plus dans les dix : la file
--    continue jusqu'à dix vrais envois, ou dix mille lignes lues (au-delà,
--    l'appel serait trop long ; la suite est lue au tour suivant).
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
-- 1. Pendant une simulation, rien n'entre dans une file
-- ---------------------------------------------------------------------
-- Posé sur les files, pas sur ce qui y écrit : un avis ajouté demain est couvert d'avance.
create function private.simulation_sans_envoi()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  return null;
end;
$$;
revoke execute on function private.simulation_sans_envoi() from public, anon, authenticated, service_role;

create trigger courriels_commandes_simulation before insert on public.courriels_commandes
  for each row when (current_setting('skanecom.simulation', true) = 'on') execute function private.simulation_sans_envoi();
create trigger courriels_equipe_simulation before insert on public.courriels_equipe
  for each row when (current_setting('skanecom.simulation', true) = 'on') execute function private.simulation_sans_envoi();
create trigger messages_commandes_simulation before insert on public.messages_commandes
  for each row when (current_setting('skanecom.simulation', true) = 'on') execute function private.simulation_sans_envoi();
create trigger notifications_simulation before insert on plateforme.notifications
  for each row when (current_setting('skanecom.simulation', true) = 'on') execute function private.simulation_sans_envoi();
create trigger skanfact_envois_simulation before insert on public.skanfact_envois
  for each row when (current_setting('skanecom.simulation', true) = 'on') execute function private.simulation_sans_envoi();

-- Les jeux de démonstration appellent aussi private.simuler_activite toute seule : la garde est dans les deux.
select pg_temp.retouche('private.simuler_activite(uuid, integer)',
  $a$  v_var      record;
begin
$a$, $b$  v_var      record;
  v_simulation text := current_setting('skanecom.simulation', true);
begin
$b$,
  $a$  -- Le même tirage pour la même boutique : la démonstration se rejoue à l'identique.
$a$, $b$  -- Des commandes inventées : ni e-mail, ni SMS, ni notification, ni facture.
  perform set_config('skanecom.simulation', 'on', true);

  -- Le même tirage pour la même boutique : la démonstration se rejoue à l'identique.
$b$,
  $a$  return jsonb_build_object('commandes', v_creees, 'clients', v_nb, 'jours', p_jours);$a$,
  $b$  perform set_config('skanecom.simulation', coalesce(v_simulation, ''), true);
  return jsonb_build_object('commandes', v_creees, 'clients', v_nb, 'jours', p_jours);$b$);

select pg_temp.retouche('private.simuler_activite_complete(uuid, integer)',
  $a$  v record;
begin
$a$, $b$  v record;
  v_simulation text := current_setting('skanecom.simulation', true);
begin
$b$,
  $a$  -- L'arrivage : large d'abord, ramené ensuite à ce qui s'est vraiment vendu.
$a$, $b$  perform set_config('skanecom.simulation', 'on', true);

  -- L'arrivage : large d'abord, ramené ensuite à ce qui s'est vraiment vendu.
$b$,
  $a$  return v_resultat || private.simuler_suites(p_boutique_id);$a$,
  $b$  v_resultat := v_resultat || private.simuler_suites(p_boutique_id);
  perform set_config('skanecom.simulation', coalesce(v_simulation, ''), true);
  return v_resultat;$b$);

-- ---------------------------------------------------------------------
-- 2. Ce qui attendait pour une démonstration
-- ---------------------------------------------------------------------
delete from public.courriels_commandes e using plateforme.boutiques b where b.id = e.boutique_id and b.demonstration and e.etat = 'a_envoyer';
delete from public.courriels_equipe e using plateforme.boutiques b where b.id = e.boutique_id and b.demonstration and e.etat = 'a_envoyer';
delete from public.messages_commandes e using plateforme.boutiques b where b.id = e.boutique_id and b.demonstration and e.etat = 'a_envoyer';
delete from plateforme.notifications e using plateforme.boutiques b where b.id = e.boutique_id and b.demonstration and e.etat = 'a_envoyer';

-- ---------------------------------------------------------------------
-- 3. Une ligne sans destinataire ne prend plus la place d'un envoi
-- ---------------------------------------------------------------------
-- Chaque ligne n'est lue qu'une fois par appel, et celle qu'on rend n'est plus due avant deux minutes.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$     order by e.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
$a$, $b$     order by e.id
     limit 10000
     for update skip locked
  loop
    exit when jsonb_array_length(v_sortie) >= least(greatest(coalesce(p_limite, 10), 1), 50);
$b$);
select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$     order by m.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
$a$, $b$     order by m.id
     limit 10000
     for update skip locked
  loop
    exit when jsonb_array_length(v_sortie) >= least(greatest(coalesce(p_limite, 10), 1), 50);
$b$);
select pg_temp.retouche('public.courriels_equipe_file(uuid, integer)',
  $a$     order by e.id
     limit least(greatest(coalesce(p_limite, 10), 1), 50)
     for update skip locked
  loop
$a$, $b$     order by e.id
     limit 10000
     for update skip locked
  loop
    exit when jsonb_array_length(v_sortie) >= least(greatest(coalesce(p_limite, 10), 1), 50);
$b$);
select pg_temp.retouche('public.push_file(uuid, integer)',
  $a$     order by n.id limit least(greatest(coalesce(p_limite, 10), 1), 20)
     for update skip locked
  loop
$a$, $b$     order by n.id limit 10000
     for update skip locked
  loop
    exit when jsonb_array_length(v_sortie) >= least(greatest(coalesce(p_limite, 10), 1), 20);
$b$);
