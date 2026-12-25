-- =====================================================================
-- « Livrée le » : le départ aussi peut avoir été noté en retard (relecture
-- de Mourad N088).
--
-- Qui livre avec sa propre camionnette ne touche pas à l'écran le samedi :
-- le lundi 1er février, il note le même matin « Expédiée » puis « Livrée ».
-- Le jour de la livraison se choisissait, mais pas avant celui du départ,
-- et le départ, lui, prenait le jour du clic : « partie le 1er février,
-- elle n'a pas pu être livrée avant ». La vente retombait en février, sans
-- aucun recours : ni à la livraison, ni en corrigeant le jour ensuite. Au
-- comptoir, même chose quand la confirmation est notée en retard.
--
-- · Une à une, le jour va de celui de la commande à aujourd'hui. Avant le
--   départ noté, c'est le départ qui l'a été trop tard : il recule jusqu'au
--   jour de la livraison (et la confirmation avec lui). L'écran le dit
--   avant de valider ; l'historique garde les moments des clics.
-- · Par lot, rien ne change : un seul jour pour tous les colis cochés, et
--   celui qui est parti après reste en route, nommé. Personne n'y regarde
--   chaque départ.
-- =====================================================================

create or replace function private.instant_de_livraison(p_c public.commandes, p_jour date)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare
  v_des timestamptz := private.livrable_des(p_c);
begin
  if p_jour is null or p_jour = private.jour_tunis() then return now(); end if;
  if p_jour > private.jour_tunis() then
    raise exception 'Une livraison ne se note pas d''avance : le % n''est pas encore passé', private.jour_dit(p_jour)
      using errcode = 'check_violation', hint = 'jour';
  end if;
  if p_jour < private.jour_tunis(p_c.created_at) then
    raise exception 'La commande % est du % : elle n''a pas pu être % avant', p_c.numero, private.jour_dit(private.jour_tunis(p_c.created_at)),
      case when p_c.mode_livraison = 'retrait' then 'retirée' else 'livrée' end using errcode = 'check_violation', hint = 'jour';
  end if;
  -- Avant le départ noté : il l'a été en retard, et ne retient plus rien.
  return greatest((p_jour + time '12:00') at time zone 'Africa/Tunis', case when p_jour < private.jour_tunis(v_des) then p_c.created_at else v_des end);
end;
$$;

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

-- Livrée le samedi, elle était partie et confirmée ce jour-là au plus tard.
select pg_temp.retouche('public.gestion_livrer(uuid,text,text,date)',
  $a$         -- Un retrait du samedi noté le lundi : elle était prête samedi, puisqu'il l'a prise.
         expediee_at = least(expediee_at, v_le),$a$,
  $b$         -- Notée le lundi, livrée ou retirée le samedi : elle était confirmée, et partie ou prête, ce jour-là au plus tard.
         expediee_at = least(expediee_at, v_le), confirmee_at = case when confirmee_at > v_le then v_le else confirmee_at end,$b$);
select pg_temp.retouche('public.gestion_corriger_livraison(uuid,text,date)',
  $a$expediee_at = least(expediee_at, v_le)$a$,
  $b$expediee_at = least(expediee_at, v_le), confirmee_at = case when confirmee_at > v_le then v_le else confirmee_at end$b$);

-- « partie » : le jour où son départ (un retrait : sa confirmation) est noté. Avant lui, l'écran dit qu'il recule aussi.
select pg_temp.retouche('private.jour_de_livraison(public.commandes)',
  $a$  v_min     date := private.jour_tunis(private.livrable_des(p_c));
$a$,
  $b$  v_min     date := private.jour_tunis(p_c.created_at);
  v_partie  date := private.jour_tunis(private.livrable_des(p_c));
$b$,
  $a$return jsonb_build_object('min', v_min, 'max', v_max); end if;$a$,
  $b$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie); end if;$b$,
  $a$return jsonb_build_object('min', v_min, 'max', v_max, 'le',$a$,
  $b$return jsonb_build_object('min', v_min, 'max', v_max, 'partie', v_partie, 'le',$b$);

notify pgrst, 'reload schema';
