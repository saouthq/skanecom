-- =====================================================================
-- SkanEcom · on ne promet pas une livraison un jour férié
-- (testeurs du 28/12 : nadia N054, clients N042)
-- =====================================================================
-- « Commandé aujourd'hui, livré entre le mar. 29 déc. et le ven. 1er janv. » :
-- le 1er janvier est férié en Tunisie, le livreur ne roule pas. La vitrine
-- comptait les jours ouvrés du lundi au vendredi, sans aucun jour férié.
--
-- Les fêtes à date fixe (les huit que la rétractation saute déjà) ne comptent
-- plus. Celles du calendrier lunaire (l'Aïd el-Fitr, l'Aïd el-Idha, le Nouvel
-- An de l'hégire, le Mouled) se fixent à la lune, quelques jours avant : la
-- boutique les ajoute elle-même, l'écran lui propose les prochaines ; elle y
-- met aussi ses propres fermetures (l'inventaire, les vacances).
--
--   · livraison.jours_feries (oui d'origine) : une boutique dont le livreur
--     roule les jours fériés l'éteint ;
--   · livraison.jours_fermes : un jour ou une période par ligne,
--     « 2027-03-10/2027-03-11 Aïd el-Fitr ».
-- Le délai légal de rétractation, lui, ne bouge pas : il n'est pas à la main
-- de la boutique (private.fin_retractation).
-- =====================================================================

insert into plateforme.reglages_catalogue (cle, type_valeur, choix_possibles, defaut, groupe, module, public, libelle_fr, description_fr, position) values
  ('livraison.jours_feries', 'booleen', null, 'true', 'livraison', null, true, 'Pas de livraison les jours fériés',
   'Oui = les dates de livraison annoncées sautent les jours fériés à date fixe (1er janvier, 20 mars, 9 avril, 1er mai, 25 juillet, 13 août, 15 octobre, 17 décembre). Non = votre livreur roule ces jours-là.', 11),
  ('livraison.jours_fermes', 'texte', null, '""', 'livraison', null, true, 'Vos jours sans livraison',
   'Les fêtes dont la date dépend de la lune, vos fermetures : un jour ou une période par ligne. Les dates de livraison annoncées les sautent.', 11);

create function private.valide_reglages_jours_fermes()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ligne text;
  v_n     integer := 0;
begin
  if coalesce(new.valeur #>> '{}', '') = '' then return new; end if;
  foreach v_ligne in array string_to_array(new.valeur #>> '{}', E'\n') loop
    v_n := v_n + 1;
    begin
      if v_ligne !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9]{4}-[0-9]{2}-[0-9]{2}( [^\n]{1,40})?$'
         or substr(v_ligne, 12, 10)::date < left(v_ligne, 10)::date or substr(v_ligne, 12, 10)::date - left(v_ligne, 10)::date > 60 then
        raise exception 'illisible' using errcode = 'invalid_datetime_format';
      end if;
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Jour sans livraison illisible : un premier jour, un dernier, soixante jours au plus' using errcode = 'check_violation', hint = 'jours';
    end;
  end loop;
  if v_n > 30 then
    raise exception 'Trente jours ou périodes au plus : retirez ceux qui sont passés' using errcode = 'check_violation', hint = 'jours';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_jours_fermes() from public, anon, authenticated;
create trigger reglages_valide_jours_fermes before insert or update on public.reglages
  for each row when (new.cle = 'livraison.jours_fermes') execute function private.valide_reglages_jours_fermes();

-- Le nombre de jours après lequel « demander un échange en ligne » n'aurait plus de sens.
create function private.valide_reglages_echange_client()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.valeur #>> '{}')::integer not between 0 and 60 then
    raise exception 'Échange demandé en ligne : de 0 à 60 jours' using errcode = 'check_violation', hint = 'echange';
  end if;
  return new;
end;
$$;
revoke execute on function private.valide_reglages_echange_client() from public, anon, authenticated;
create trigger reglages_valide_echange_client before insert or update on public.reglages
  for each row when (new.cle = 'commande.echange_client_jours') execute function private.valide_reglages_echange_client();
