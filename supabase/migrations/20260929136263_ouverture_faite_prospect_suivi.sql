-- =====================================================================
-- L'OUVERTURE CLÔT SA DEMANDE ; LE MESSAGE DU PROSPECT LE SUIT CHEZ LE CLIENT
-- (alpha, console N128)
--
-- « Ouvrir ma boutique au public » : la commerçante le demande, SkanEcom ouvre
-- la boutique, et le ticket restait « à traiter » pour toujours. C'est
-- l'ouverture elle-même qui le résout, quel que soit le bouton qui l'a faite.
--
-- « L'Aïd est dans dix jours », écrit sur le site par une personne pressée :
-- le message dormait dans la fiche du prospect, repliée, et la boutique créée
-- pour elle n'en gardait rien. La fiche de la boutique le relit.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ouverte au public : sa demande d'ouverture est faite
-- ---------------------------------------------------------------------
-- (le même sujet que private.ouverture_demandee et src/lib/console/ouverture.ts, SUJET_OUVERTURE)
create function private.ouverture_faite(p_boutique_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  t plateforme.tickets;
  n integer := 0;
begin
  for t in select * from plateforme.tickets x
            where x.boutique_id = p_boutique_id and x.origine = 'boutique' and x.sujet = 'Ouvrir ma boutique au public' and x.etat <> 'resolu' for update loop
    update plateforme.tickets set etat = 'resolu', resolu_le = clock_timestamp(), vu_skanecom_le = clock_timestamp() where id = t.id;
    insert into plateforme.ticket_messages (ticket_id, cote, evenement) values (t.id, 'skanecom', 'resolu');
    perform private.console_trace(null, p_boutique_id, 'ticket.resoudre', 'n° ' || t.numero || ' · ' || t.sujet, null,
      jsonb_build_object('numero', t.numero, 'par', 'ouverture'));
    n := n + 1;
  end loop;
  return n;
end;
$$;
create function private.boutique_ouverte_au_public()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.ouverture_faite(new.id);
  return null;
end;
$$;
revoke execute on function private.ouverture_faite(uuid), private.boutique_ouverte_au_public() from public, anon, authenticated, service_role;
-- (ouverte_le est posé par private.boutique_ouvre : à l'ouverture directe, comme à la levée de la page d'attente)
create trigger boutiques_ouverture_faite after update on plateforme.boutiques
  for each row when (old.ouverte_le is null and new.ouverte_le is not null) execute function private.boutique_ouverte_au_public();

-- Celles ouvertes depuis, dont la demande attend encore.
do $$
declare b uuid;
begin
  for b in select distinct t.boutique_id from plateforme.tickets t join plateforme.boutiques x on x.id = t.boutique_id
            where t.origine = 'boutique' and t.sujet = 'Ouvrir ma boutique au public' and t.etat <> 'resolu'
              and x.statut = 'active' and x.ouverte_le > t.ouvert_le and not exists (select 1 from plateforme.maintenances m where m.boutique_id = x.id) loop
    perform private.ouverture_faite(b);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Ce qu'on savait d'elle avant qu'elle soit cliente
-- ---------------------------------------------------------------------
create function public.console_prospect_de(p_acteur uuid, p_boutique_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (select jsonb_build_object('id', p.id, 'nom', p.nom, 'source', p.source, 'note', p.note, 'le', p.cree_le)
            from plateforme.prospects p where p.boutique_id = p_boutique_id order by p.modifie_le desc limit 1);
end;
$$;
revoke execute on function public.console_prospect_de(uuid, uuid) from public, anon, authenticated;
grant execute on function public.console_prospect_de(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
