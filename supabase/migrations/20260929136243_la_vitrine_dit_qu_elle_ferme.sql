-- ============================================================================
-- LA VITRINE DIT QU'ELLE FERME BIENTÔT
-- ----------------------------------------------------------------------------
-- Alpha, console N128 : la librairie ferme « le 28 février au soir ». La
-- console le sait, son équipe le lit en tête de son backoffice, et ses
-- clients, eux, commandent le 27 sans que rien ne le leur dise.
--
-- Dans les sept derniers jours, la vitrine et la page de commande le disent :
-- la date sort dans public.boutique_publique (`ferme_le`). C'est un choix,
-- fait en notant la date (« Le dire à ses clients ») : une boutique qui
-- déménage ou qui se vend peut préférer se taire. Les fermetures déjà notées
-- restent muettes tant que personne ne le demande.
--
-- L'ancienne console appelle console_prevoir_fermeture sans le nouveau
-- paramètre : son défaut est « non », comme avant.
-- ============================================================================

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

alter table plateforme.fermetures_prevues add column annoncer boolean not null default false;
comment on column plateforme.fermetures_prevues.annoncer is 'Le dire aux clients, sur la vitrine et avant de commander, les sept derniers jours.';

/* Son dernier jour servi, quand elle le dit à ses clients et qu'il approche. */
create function private.fermeture_annoncee(p_boutique_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select f.le from plateforme.fermetures_prevues f
   where f.boutique_id = p_boutique_id and f.annoncer and f.le between private.jour_tunis() and private.jour_tunis() + 7
$$;
revoke all on function private.fermeture_annoncee(uuid) from public, anon, authenticated;

select pg_temp.retouche('public.boutique_publique(text)',
$a$jsonb_build_object('demonstration', b.demonstration)$a$,
$b$jsonb_build_object('demonstration', b.demonstration, 'ferme_le', private.fermeture_annoncee(b.id))$b$);

-- La signature change : l'ancienne s'efface, sinon un appel à cinq paramètres hésiterait entre les deux.
select pg_temp.retouche('public.console_prevoir_fermeture(uuid, uuid, date, text, boolean)',
$a$p_prevenir boolean DEFAULT true)$a$, $b$p_prevenir boolean DEFAULT true, p_annoncer boolean DEFAULT false)$b$,
$a$(boutique_id, le, message, prevenir, par)$a$, $b$(boutique_id, le, message, prevenir, par, annoncer)$b$,
$a$coalesce(p_prevenir, true), p_acteur)$a$, $b$coalesce(p_prevenir, true), p_acteur, coalesce(p_annoncer, false))$b$,
$a$par = excluded.par, notee_le = now()$a$, $b$par = excluded.par, annoncer = excluded.annoncer, notee_le = now()$b$,
$a$jsonb_build_object('le', p_le, 'message', v_message));$a$, $b$jsonb_build_object('le', p_le, 'message', v_message, 'annoncer', coalesce(p_annoncer, false)));$b$);
drop function public.console_prevoir_fermeture(uuid, uuid, date, text, boolean);
revoke all on function public.console_prevoir_fermeture(uuid, uuid, date, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.console_prevoir_fermeture(uuid, uuid, date, text, boolean, boolean) to service_role;

select pg_temp.retouche('public.console_depart(uuid, uuid)',
$a$'prevenir', f.prevenir, 'par'$a$, $b$'prevenir', f.prevenir, 'annoncer', f.annoncer, 'par'$b$);

-- Son équipe sait si ses clients le lisent, et depuis quand.
select pg_temp.retouche('public.gestion_suspension(uuid)',
$a$'le', null, 'ferme_le', f.le,$a$, $b$'le', null, 'ferme_le', f.le, 'annoncee_des', case when f.annoncer then greatest(f.le - 7, private.jour_tunis(f.notee_le)) end,$b$);
