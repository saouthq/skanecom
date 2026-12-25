-- =====================================================================
-- 304 · La réponse s'est perdue, la commande non ; et les doublons dits
--       à la boutique (…_commande_retrouvee)
-- =====================================================================
begin;
\ir outils.psql

select plan(24);

-- La commande A de la boutique A : passée sur le site, avec une clé d'envoi.
create function pg_temp.num() returns text language sql security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function pg_temp.cle() returns text language sql as $$ select 'cmd-' || repeat('0123456789abcdef', 2) $$;
create function pg_temp.pose(p_colonne text, p_valeur text) returns void language plpgsql security definer as $$
begin execute format('update public.commandes set %I = %L where id = tests.id(''commande_a'')', p_colonne, p_valeur); end $$;
create function pg_temp.hash() returns bytea language sql security definer as $$ select jeton_suivi_hash from public.commandes where id = tests.id('commande_a') $$;
select pg_temp.pose('cle_idempotence', pg_temp.cle());
select pg_temp.pose('origine', 'vitrine');

-- ---------------------------------------------------------------------
-- Retrouver
-- ---------------------------------------------------------------------
create temp table t as select null::jsonb as r;
grant all on t to public;
set local role service_role;
update t set r = public.commande_envoyee(tests.id('A'), pg_temp.cle());
reset role;
select is((select r ->> 'numero' from t), pg_temp.num(), 'la clé de l''envoi rend le numéro de la commande');
select ok((select char_length(r ->> 'jeton') >= 32 from t), 'et un jeton de suivi');
select is(pg_temp.hash(), (select sha256(convert_to(r ->> 'jeton', 'UTF8')) from t), 'ce jeton ouvre la page de fin : son empreinte est celle de la commande');
select is((select array_agg(k order by k) from t, jsonb_object_keys(r) k), array['jeton', 'numero'], 'rien d''autre : ni nom, ni adresse, ni montant');
select is(public.commande_envoyee(tests.id('A'), 'cmd-' || repeat('f', 32)), null, 'une autre clé : rien');
select is(public.commande_envoyee(tests.id('B'), pg_temp.cle()), null, 'dans une autre boutique : rien');
select is(public.commande_envoyee(tests.id('A'), ''), null, 'sans clé : rien');
select is(public.commande_envoyee(tests.id('A'), null), null, 'clé absente : rien');
select pg_temp.pose('created_at', (now() - interval '25 hours')::text);
select is(public.commande_envoyee(tests.id('A'), pg_temp.cle()), null, 'passé un jour : rien');
select pg_temp.pose('created_at', now()::text);
select pg_temp.pose('origine', 'differee');
select is(public.commande_envoyee(tests.id('A'), pg_temp.cle()), null, 'une commande saisie par l''équipe ne se retrouve pas ainsi');
select pg_temp.pose('origine', 'vitrine');

select ok(not has_function_privilege('anon', 'public.commande_envoyee(uuid, text)', 'execute'), 'un visiteur ne l''appelle pas');
select ok(not has_function_privilege('authenticated', 'public.commande_envoyee(uuid, text)', 'execute'), 'un client connecté non plus');
select ok(has_function_privilege('service_role', 'public.commande_envoyee(uuid, text)', 'execute'), 'le serveur de la vitrine, oui');
select ok(not has_function_privilege('authenticated', 'private.doublon_de(public.commandes, public.commandes)', 'execute'), 'la comparaison reste privée');

-- ---------------------------------------------------------------------
-- Les doublons : la fiche et la liste
-- ---------------------------------------------------------------------
-- La jumelle : même client, mêmes articles, une heure plus tôt.
create temp table jumelle as select gen_random_uuid() as id;
grant select on jumelle to public;
create function pg_temp.jumelle_de() returns void language plpgsql security definer as $$
declare c public.commandes; l public.commande_lignes;
begin
  select * into c from public.commandes where id = tests.id('commande_a');
  c.id := (select id from jumelle); c.numero := 'JUM-2027-00001'; c.cle_idempotence := null; c.created_at := now() - interval '1 hour';
  insert into public.commandes select c.*;
  for l in select * from public.commande_lignes where commande_id = tests.id('commande_a') loop
    l.id := gen_random_uuid(); l.commande_id := c.id;
    insert into public.commande_lignes select l.*;
  end loop;
end $$;
alter table public.commandes disable trigger user;
alter table public.commande_lignes disable trigger user;
select pg_temp.pose('statut', 'recue');
select pg_temp.jumelle_de();

create function pg_temp.dit_doublon() returns text language sql as $$
  select coalesce(string_agg(o ->> 'numero', ',' ), '') from jsonb_array_elements(public.gestion_commande(tests.id('A'), pg_temp.num()) -> 'autres') o where (o ->> 'doublon')::boolean $$;
create function pg_temp.signes() returns jsonb language sql as $$ select coalesce(public.gestion_signes(tests.id('A'), array[pg_temp.num()]) -> pg_temp.num(), '[]'::jsonb) $$;
create function pg_temp.force(p_id uuid, p_colonne text, p_valeur text) returns void language plpgsql security definer as $$
begin execute format('update public.commandes set %I = %L where id = %L', p_colonne, p_valeur, p_id); end $$;

select tests.connecte('proprio_a');
select is(pg_temp.dit_doublon(), 'JUM-2027-00001', 'la fiche nomme la commande aux mêmes articles');
select ok(pg_temp.signes() ? 'doublon', 'la liste le signale');
reset role;
select pg_temp.force((select id from jumelle), 'created_at', (now() - interval '25 hours')::text);
select tests.connecte('proprio_a');
select is(pg_temp.dit_doublon(), '', 'plus d''un jour d''écart : deux vraies commandes');
select ok(not pg_temp.signes() ? 'doublon', 'et rien dans la liste');
reset role;
select pg_temp.force((select id from jumelle), 'created_at', now()::text);
select pg_temp.force((select id from jumelle), 'statut', 'annulee');
select tests.connecte('proprio_a');
select is(pg_temp.dit_doublon(), '', 'l''autre annulée : plus rien à demander');
select ok(not pg_temp.signes() ? 'doublon', 'ni dans la liste');
reset role;
select pg_temp.force((select id from jumelle), 'statut', 'recue');
select pg_temp.force(tests.id('commande_a'), 'statut', 'expediee');
select tests.connecte('proprio_a');
select is(pg_temp.dit_doublon(), '', 'celle-ci déjà partie : rien non plus');
reset role;
select pg_temp.force(tests.id('commande_a'), 'statut', 'recue');
-- (moins d'une heure d'écart, c'en serait un : test 358)
select pg_temp.force((select id from jumelle), 'created_at', (now() - interval '3 hours')::text);
update public.commande_lignes set quantite = quantite + 1 where commande_id = (select id from jumelle);
select tests.connecte('proprio_a');
select is(pg_temp.dit_doublon(), '', 'une pièce de plus, des heures plus tard : ce n''est pas la même');
select ok(not pg_temp.signes() ? 'doublon', 'ni dans la liste');
select is((select count(*)::integer from jsonb_array_elements(public.gestion_commande(tests.id('A'), pg_temp.num()) -> 'autres') o where o ->> 'numero' = 'JUM-2027-00001'), 1, 'elle reste dans « Ses autres commandes »');
reset role;

select * from finish();
rollback;
