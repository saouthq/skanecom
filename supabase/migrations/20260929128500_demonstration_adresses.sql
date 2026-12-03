-- =====================================================================
-- LES ADRESSES DANS UNE BOUTIQUE DE DÉMONSTRATION — son backoffice s'ouvre
-- avec un compte commun, donné à tout visiteur : l'adresse e-mail (ou le
-- numéro) des autres membres n'a pas à s'y lire. Dans une boutique de
-- démonstration seulement, l'équipe, les historiques et l'assistance
-- montrent le nom que le membre s'est donné, sinon son adresse masquée
-- (« s•••@exemple.tn ») ; chacun lit toujours la sienne en clair. Rien ne
-- change pour les boutiques clientes.
-- =====================================================================

-- Le nom d'un membre tel qu'on le lit dans une boutique : celui qu'il s'est
-- donné, sinon son adresse — masquée dans une démonstration, sauf la sienne.
create function private.nom_dans_boutique(p_boutique_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.nom from plateforme.profils p where p.user_id = p_user_id),
    (select case when p_user_id is distinct from auth.uid()
                  and coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false)
                 then private.masquer_adresse(u.email::text) else u.email::text end
       from auth.users u where u.id = p_user_id));
$$;
revoke execute on function private.nom_dans_boutique(uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.gestion_equipe(p_boutique_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_demo boolean := coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false);
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', m.user_id,
             -- (dans une boutique de démonstration, ouverte à tout visiteur : l'adresse des autres est masquée)
             'email', case when v_demo and m.user_id <> auth.uid() then private.masquer_adresse(u.email::text) else u.email::text end,
             'telephone', case when v_demo and m.user_id <> auth.uid() then private.masquer_adresse(u.phone::text) else u.phone::text end, 'role', m.role, 'actif', m.actif,
             'depuis', m.created_at, 'derniere_connexion', u.last_sign_in_at,
             'en_attente', u.email_confirmed_at is null,
             'double_auth', exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status::text = 'verified'),
             'vous', m.user_id = auth.uid(),
             'lien_possible', private.compte_de_la_seule_boutique(p_boutique_id, m.user_id))
           order by m.actif desc, m.role, u.email)
      from plateforme.membres m
      join auth.users u on u.id = m.user_id
     where m.boutique_id = p_boutique_id), '[]'::jsonb);
end;
$function$;

-- Les noms de l'équipe par adresse (pour les historiques) : dans une
-- démonstration, un membre sans nom y figure par son adresse masquée.
create or replace function public.gestion_noms_equipe(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_demo boolean := coalesce((select b.demonstration from plateforme.boutiques b where b.id = p_boutique_id), false);
begin
  perform private.catalogue_exige(p_boutique_id);
  return coalesce((
    select jsonb_object_agg(lower(u.email::text), coalesce(p.nom, private.masquer_adresse(u.email::text)))
      from plateforme.membres m
      join auth.users u on u.id = m.user_id
      left join plateforme.profils p on p.user_id = m.user_id
     where m.boutique_id = p_boutique_id and u.email is not null
       and (p.nom is not null or (v_demo and m.user_id <> auth.uid()))
  ), '{}'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION private.ticket_resume(t plateforme.tickets, p_console boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'numero', t.numero, 'sujet', t.sujet, 'categorie', t.categorie, 'bloquant', t.bloquant, 'etat', t.etat,
    'origine', t.origine, 'ouvert_le', t.ouvert_le,
    'ouvert_par', case when t.origine = 'skanecom' and not p_console then null when p_console then private.nom_affiche(t.ouvert_par)
                       else private.nom_dans_boutique(t.boutique_id, t.ouvert_par) end,
    'dernier_le', t.dernier_le, 'dernier_cote', t.dernier_cote, 'resolu_le', t.resolu_le,
    'non_lu', case when p_console then t.dernier_cote = 'boutique' and (t.vu_skanecom_le is null or t.vu_skanecom_le < t.dernier_le)
                   else t.dernier_cote = 'skanecom' and (t.vu_boutique_le is null or t.vu_boutique_le < t.dernier_le) end,
    'messages', (select count(*) from plateforme.ticket_messages m
                  where m.ticket_id = t.id and m.evenement is null and (p_console or not m.interne)),
    'extrait', (select left(regexp_replace(coalesce(m.texte, 'Capture d''écran'), '\s+', ' ', 'g'), 160)
                  from plateforme.ticket_messages m
                 where m.ticket_id = t.id and m.evenement is null and not m.interne
                 order by m.cree_le desc limit 1));
$function$;

CREATE OR REPLACE FUNCTION public.gestion_ticket(p_boutique_id uuid, p_numero integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_t plateforme.tickets;
  v_membre boolean;
begin
  perform private.catalogue_exige(p_boutique_id);
  v_t := private.ticket_de(p_boutique_id, p_numero);
  v_membre := exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif);
  if v_membre then
    update plateforme.tickets set vu_boutique_le = clock_timestamp() where id = v_t.id;
  end if;
  return jsonb_build_object(
    'ticket', private.ticket_resume(v_t, false) || jsonb_build_object('page', v_t.page, 'pris', v_t.pris_par is not null),
    'peut_ecrire', v_membre,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'cote', m.cote,
               'auteur', case when m.cote = 'skanecom' then null else coalesce(private.nom_dans_boutique(p_boutique_id, m.auteur), 'Un ancien membre') end,
               'moi', m.auteur = auth.uid(), 'texte', m.texte, 'capture', m.capture, 'evenement', m.evenement, 'cree_le', m.cree_le)
             order by m.cree_le, m.id)
        from plateforme.ticket_messages m where m.ticket_id = v_t.id and not m.interne), '[]'::jsonb));
end;
$function$;
