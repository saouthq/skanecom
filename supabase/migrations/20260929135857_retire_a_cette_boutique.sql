-- =====================================================================
-- « VIENT AVEC LA FORMULE PRO », DIT À UNE BOUTIQUE DÉJÀ EN PRO
-- (console, N103)
-- =====================================================================
-- Un module retiré à une seule boutique (un écart de l'onglet Formule)
-- se disait « Hors formule, vient avec Pro » à une boutique en Pro : la
-- base cherchait la première formule qui l'ouvre, sans regarder celle de
-- la boutique. Elle regarde maintenant : si sa formule l'ouvre déjà, ce
-- n'est pas une affaire de formule, et aucune ne se propose. Les refus de
-- la base le disent aussi.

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

-- La formule à demander pour ouvrir ce droit à cette boutique ; null :
-- aucune ne l'ouvre, ou la sienne l'ouvre déjà et on le lui a fermé.
create or replace function private.formule_a_demander(p_boutique_id uuid, p_droit text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  -- Sans formule (« sur mesure »), tout est ouvert : ce qui est fermé lui a été retiré aussi.
  if exists (select 1 from plateforme.boutiques b left join plateforme.formule_droits fd on fd.formule = b.formule and fd.droit = p_droit
              where b.id = p_boutique_id and (b.formule is null or fd.droit is not null)) then
    return null;
  end if;
  return private.formule_requise(p_droit);
end;
$$;
revoke execute on function private.formule_a_demander(uuid, text) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_formule(uuid)',
  $a$private.formule_requise(d.code)$a$, $b$private.formule_a_demander(p_boutique_id, d.code)$b$);
select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$private.formule_requise(d.code)$a$, $b$private.formule_a_demander(b.id, d.code)$b$);
select pg_temp.retouche('private.reglage_dans_formule()',
  $a$private.formule_requise(new.cle)$a$, $b$private.formule_a_demander(new.boutique_id, new.cle)$b$,
  $a$'« % » n''est pas dans la formule de la boutique%', v_def.libelle_fr,
    case when v_f is null then ''$a$, $b$'« % » n''est pas %', v_def.libelle_fr,
    case when v_f is null then 'ouvert à votre boutique'$b$,
  $a$format(' : elle vient$a$, $b$format('dans la formule de la boutique : elle vient$b$);
select pg_temp.retouche('public.console_changer_module(uuid,uuid,text,boolean)',
  $a$private.formule_requise('module.' || p_module)$a$, $b$private.formule_a_demander(p_boutique_id, 'module.' || p_module)$b$,
  $a$'Le module « % » n''est pas dans la formule de la boutique%', v_module.libelle_fr,
      case when v_f is null then ''$a$, $b$'Le module « % » n''est pas %', v_module.libelle_fr,
      case when v_f is null then 'ouvert à cette boutique'$b$,
  $a$format(' : il vient$a$, $b$format('dans la formule de la boutique : il vient$b$);
