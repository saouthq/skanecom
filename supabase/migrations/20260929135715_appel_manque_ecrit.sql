-- =====================================================================
-- Un appel manqué s'écrit au client, et une note interne ne lui retire plus
-- la relance (alpha, clients N063b et N069).
--
-- N063b : la boutique appelait, tombait sur la messagerie, notait
-- « Injoignable » ; le client ne l'apprenait qu'en rouvrant sa commande. Il
-- croyait à un silence, et la boutique à un client qui ne répond pas.
--   · Un appel noté « injoignable » met « appel_manque » dans la file des SMS et
--     dans celle des e-mails, si la boutique les a allumés. Un par commande et
--     par jour au plus : trois essais dans l'après-midi font un seul message.
--   · Joint entre-temps, ce qui n'est pas encore parti ne part plus.
--   · Les files donnent le téléphone de la boutique : « Rappelez-nous au … ».
--
-- N069 (CHE-2027-00012) : Nadia note « L'appeler ce soir après 17 h ». Personne
-- n'a appelé, le client ne voit rien, et son bouton « relancer » disparaît pour
-- deux jours, avec le chemin vers l'annulation. Une note tous les deux jours
-- repoussait sans fin.
--   · « À rappeler » n'est plus un signe donné au client (dernier_signe), ne
--     ferme plus sa relance (relance_servie) et ne cache plus l'appel manqué
--     d'avant. Le client lit que la boutique a noté de le rappeler
--     (`appel_prevu` : le jour de la note, jamais son texte).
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
alter table public.messages_commandes drop constraint messages_commandes_evenement_check,
  add constraint messages_commandes_evenement_check check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'appel_manque'));
alter table public.courriels_commandes drop constraint courriels_commandes_evenement_check,
  add constraint courriels_commandes_evenement_check check (evenement in ('recue', 'confirmee', 'expediee', 'livree', 'annulee', 'modifiee', 'reponse', 'avoir', 'appel_manque', 'rendu', 'sav',
                                                                          'equipe', 'equipe_annulee', 'equipe_corrigee', 'equipe_demande'));

-- ---------------------------------------------------------------------
-- 1. L'appel manqué
-- ---------------------------------------------------------------------
create function private.appel_manque_previent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canal text;
  v_jour  date := (now() at time zone 'Africa/Tunis')::date;
begin
  -- Joint, ou décidé : « nous n'avons pas pu vous joindre » serait faux.
  if new.resultat in ('confirmee', 'refus') then
    delete from public.messages_commandes m where m.boutique_id = new.boutique_id and m.commande_id = new.commande_id and m.evenement = 'appel_manque' and m.etat = 'a_envoyer';
    delete from public.courriels_commandes e where e.boutique_id = new.boutique_id and e.commande_id = new.commande_id and e.evenement = 'appel_manque' and e.etat = 'a_envoyer';
    return null;
  end if;
  if new.resultat <> 'injoignable' or new.canal <> 'appel' then return null; end if;

  v_canal := private.reglage(new.boutique_id, 'commande.messages_client') #>> '{}';
  if v_canal in ('sms', 'whatsapp') then
    insert into public.messages_commandes as m (boutique_id, commande_id, evenement, canal)
    values (new.boutique_id, new.commande_id, 'appel_manque', v_canal)
    on conflict (commande_id, evenement) do update
       set canal = excluded.canal, etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now()
     where (m.cree_le at time zone 'Africa/Tunis')::date < v_jour;
  end if;
  if coalesce((private.reglage(new.boutique_id, 'commande.courriels_client') #>> '{}')::boolean, false) then
    insert into public.courriels_commandes as e (boutique_id, commande_id, evenement)
    values (new.boutique_id, new.commande_id, 'appel_manque')
    on conflict (commande_id, evenement) do update
       set etat = 'a_envoyer', essais = 0, prochain_essai = now(), erreur = null, fait_le = null, cree_le = now()
     where (e.cree_le at time zone 'Africa/Tunis')::date < v_jour;
  end if;
  return null;
end;
$$;
revoke execute on function private.appel_manque_previent() from public, anon, authenticated, service_role;

create trigger confirmations_appel_manque after insert on public.confirmations
  for each row execute function private.appel_manque_previent();

select pg_temp.retouche('public.messages_commandes_file(uuid, integer)',
  $a$jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom,$a$,
  $b$jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'telephone', nullif(btrim(private.reglage(b.id, 'contact.telephone') #>> '{}'), ''),$b$);
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom)$a$,
  $b$jsonb_build_object('id', b.id, 'slug', b.slug, 'nom', b.nom, 'telephone', nullif(btrim(private.reglage(b.id, 'contact.telephone') #>> '{}'), ''))$b$);

-- ---------------------------------------------------------------------
-- 2. « À rappeler » : une note de l'équipe, pas un signe au client
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.dernier_signe(public.commandes)',
  $a$z.commande_id = p_c.id),$a$,
  $b$z.commande_id = p_c.id and z.resultat <> 'rappeler'),$b$);

select pg_temp.retouche('private.demandes_pour_acheteur(public.commandes)',
  $a$z.commande_id = p_c.id order by z.created_at desc limit 1) end,$a$,
  $b$z.commande_id = p_c.id and z.resultat <> 'rappeler' order by z.created_at desc limit 1) end,
    -- Elle a noté de le rappeler, sans l'avoir encore fait : le jour, jamais le texte de la note.
    'appel_prevu', case when p_c.statut in ('recue', 'a_arbitrer') then (
      select case when z.resultat = 'rappeler' then z.created_at end from public.confirmations z
       where z.boutique_id = p_c.boutique_id and z.commande_id = p_c.id order by z.created_at desc limit 1) end,$b$);

drop trigger confirmations_relance_servie on public.confirmations;
create trigger confirmations_relance_servie after insert on public.confirmations
  for each row when (new.resultat <> 'rappeler') execute function private.relance_servie();
