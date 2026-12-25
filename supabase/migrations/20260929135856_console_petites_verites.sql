-- =====================================================================
-- LA CONSOLE DIT JUSTE CE QU'ELLE COMPTE (console, N102 et N103)
-- =====================================================================
-- 1. Papeterie du Port, fermée depuis le 4 janvier, était encore dans
--    l'alerte « ne traite plus ses commandes » : une boutique fermée n'a
--    plus à les traiter comme une boutique ouverte. La surveillance de
--    l'heure l'oublie ; l'accueil dit ce qu'il lui reste à finir.
-- 2. Suspendre une boutique qui laisse ses clients sans réponse : aucun
--    motif ne le disait, il fallait prendre « Autre raison ».
-- 3. « 6 erreurs ces 24 heures » comptait toutes les fois depuis que
--    l'erreur est apparue, il y a parfois des semaines : seul le total
--    était gardé. On garde maintenant le compte de chaque heure, un jour
--    durant, et les trois écrans additionnent celui-là.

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

-- 1. La boutique fermée -------------------------------------------------
select pg_temp.retouche('private.surveillance_commandes(bigint)',
  $a$b.statut <> 'en_preparation'$a$, $b$b.statut not in ('en_preparation', 'fermee')$b$);

-- 2. Le motif -----------------------------------------------------------
alter table plateforme.boutiques drop constraint boutiques_suspension_motif_check;
alter table plateforme.boutiques add constraint boutiques_suspension_motif_check
  check (suspension_motif in ('impaye', 'demande', 'commandes', 'contenu', 'securite', 'autre'));
select pg_temp.retouche('public.console_suspendre(uuid,uuid,text,text)',
  $a$('impaye', 'demande', 'contenu',$a$, $b$('impaye', 'demande', 'commandes', 'contenu',$b$);

-- 3. Les erreurs des dernières 24 heures --------------------------------
-- { "2026-12-25T10": 3 } : l'heure (UTC), et combien de fois. Les heures
-- passées depuis plus d'un jour s'en vont à l'écriture suivante.
alter table plateforme.erreurs add column par_heure jsonb not null default '{}'::jsonb;
update plateforme.erreurs set par_heure = jsonb_build_object(to_char(heure at time zone 'UTC', 'YYYY-MM-DD"T"HH24'), nombre_heure);

create or replace function private.erreur_heures(p_avant jsonb)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_heure text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24');
  v_debut text := to_char((now() - interval '24 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24');
begin
  return coalesce((select jsonb_object_agg(h.key, h.value) from jsonb_each(coalesce(p_avant, '{}'::jsonb)) h
                    where h.key >= v_debut and h.key <> v_heure), '{}'::jsonb)
         || jsonb_build_object(v_heure, coalesce((p_avant ->> v_heure)::integer, 0) + 1);
end;
$$;
revoke execute on function private.erreur_heures(jsonb) from public, anon, authenticated, service_role;

-- L'heure entamée il y a vingt-quatre heures compte en entier : mieux vaut
-- une fois de trop qu'une erreur tue.
create or replace function private.erreur_fois_24h(p_par_heure jsonb)
returns integer
language plpgsql stable set search_path = ''
as $$
begin
  return coalesce((select sum(h.value::text::integer)::integer from jsonb_each(p_par_heure) h
                    where h.key >= to_char((now() - interval '24 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24')), 0);
end;
$$;
revoke execute on function private.erreur_fois_24h(jsonb) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.erreurs_noter(text,text,text,text,text,text,text,text,text)',
  $a$         heure = date_trunc('hour', now()),
$a$, $b$         heure = date_trunc('hour', now()),
         par_heure = private.erreur_heures(e.par_heure),
$b$,
  $a$(empreinte, surface, genre, boutique_id, route, chemin, message, pile, digest)
$a$, $b$(empreinte, surface, genre, boutique_id, route, chemin, message, pile, digest, par_heure)
$b$,
  $a$left(nullif(btrim(coalesce(p_digest, '')), ''), 64))
  on conflict$a$, $b$left(nullif(btrim(coalesce(p_digest, '')), ''), 64), private.erreur_heures(null))
  on conflict$b$,
  $a$nombre = plateforme.erreurs.nombre + 1, derniere_le = now()$a$,
  $b$nombre = plateforme.erreurs.nombre + 1, derniere_le = now(), par_heure = private.erreur_heures(plateforme.erreurs.par_heure)$b$);

select pg_temp.retouche('public.console_erreurs_etat(uuid)',
  $a$sum(e.nombre) as fois$a$, $b$sum(private.erreur_fois_24h(e.par_heure)) as fois$b$);
select pg_temp.retouche('public.console_erreurs(uuid,uuid,boolean)',
  $a$(select sum(e.nombre) from$a$, $b$(select sum(private.erreur_fois_24h(e.par_heure)) from$b$);
select pg_temp.retouche('public.console_diagnostic(uuid,uuid)',
  $a$coalesce(sum(e.nombre), 0) from plateforme.erreurs e$a$, $b$coalesce(sum(private.erreur_fois_24h(e.par_heure)), 0) from plateforme.erreurs e$b$);
