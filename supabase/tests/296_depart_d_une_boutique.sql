-- =====================================================================
-- 296 · Le départ d'une boutique : fermer, rendre ses données, effacer
--       (N065, N066, N067 ; migration …_depart_d_une_boutique)
--
-- L'effacement est le geste le plus dangereux de la console. Ce fichier le
-- joue sur une boutique dont CHAQUE table de la base est remplie (une table
-- ajoutée demain aussi, sans toucher au test), à côté d'une autre remplie
-- pareil, et compare l'empreinte de tout ce qui n'est pas à elle, avant et
-- après. Puis sur chaque boutique déjà en base (les démonstrations, en local).
-- =====================================================================
begin;
\ir outils.psql

select no_plan();

select tests.cree_utilisateur('support_plateforme');
insert into plateforme.administrateurs (user_id, role) values (tests.id('support_plateforme'), 'support');

-- ---------------------------------------------------------------------
-- Les outils de ce fichier.
-- ---------------------------------------------------------------------
-- Remplit chaque table vide d'une boutique d'une ligne plausible, liée à tout ce à quoi elle peut l'être
-- (chaque clé étrangère, même facultative) : le pire des cas pour un effacement.
create function tests.remplir(p_boutique uuid, p_personne uuid) returns void language plpgsql as $$
declare
  t record; c record; f record;
  v_reste oid[]; v_colonnes text[]; v_valeurs text[]; v_n bigint; v_parent jsonb; v_pris text[]; v_valeur text;
begin
  select array_agg(k.oid) into v_reste from pg_class k join pg_namespace n on n.oid = k.relnamespace
   where n.nspname in ('public', 'plateforme', 'private') and k.relkind = 'r'
     and exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'boutique_id' and not a.attisdropped);
  while cardinality(v_reste) > 0 loop
    -- Les parents d'abord : une table qui ne dépend plus d'aucune de celles qui restent.
    select x.o as oid, x.o::regclass::text as nom into t from unnest(v_reste) x(o)
     order by (select count(*) from pg_constraint k where k.contype = 'f' and k.conrelid = x.o and k.confrelid = any (v_reste) and k.confrelid <> x.o), 2 limit 1;
    v_reste := array_remove(v_reste, t.oid);
    execute format('select count(*) from %s where boutique_id = $1', t.nom) into v_n using p_boutique;
    continue when v_n > 0;
    v_colonnes := array['boutique_id']; v_valeurs := array[quote_literal(p_boutique)]; v_pris := array['boutique_id'];
    for f in select k.confrelid, k.confrelid::regclass::text as parent,
                    (select array_agg(a.attname::text order by u.n) from unnest(k.conkey) with ordinality u(k, n) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.k) as ici,
                    (select array_agg(a.attname::text order by u.n) from unnest(k.confkey) with ordinality u(k, n) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.k) as la
               from pg_constraint k where k.contype = 'f' and k.conrelid = t.oid order by cardinality(k.conkey) desc loop
      if f.confrelid = 'auth.users'::regclass then
        v_parent := jsonb_build_object('id', p_personne);
      elsif exists (select 1 from pg_attribute a where a.attrelid = f.confrelid and a.attname = 'boutique_id' and not a.attisdropped) then
        execute format('select to_jsonb(p) from %s p where p.boutique_id = $1 limit 1', f.parent) into v_parent using p_boutique;
      elsif f.confrelid = 'plateforme.boutiques'::regclass then
        v_parent := jsonb_build_object('id', p_boutique);
      else
        execute format('select to_jsonb(p) from %s p limit 1', f.parent) into v_parent;
      end if;
      continue when v_parent is null;
      for i in 1 .. cardinality(f.ici) loop
        if not f.ici[i] = any (v_pris) then
          v_colonnes := v_colonnes || quote_ident(f.ici[i]); v_valeurs := v_valeurs || quote_nullable(v_parent ->> f.la[i]); v_pris := v_pris || f.ici[i];
        end if;
      end loop;
    end loop;
    for c in select a.attname::text as nom, a.atttypid, format_type(a.atttypid, a.atttypmod) as type, y.typtype, y.typcategory
               from pg_attribute a join pg_type y on y.oid = a.atttypid
              where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '' loop
      continue when c.nom = any (v_pris);
      v_valeur := case
        when c.typtype = 'e' then (select quote_literal(e.enumlabel) from pg_enum e where e.enumtypid = c.atttypid order by e.enumsortorder limit 1)
        when c.type = 'uuid' then quote_literal(gen_random_uuid())
        when c.typcategory = 'A' then '''{}'''
        when c.type = 'jsonb' then '''{}'''
        when c.type = 'boolean' then 'false'
        when c.type = 'bytea' then quote_literal('\x' || md5(random()::text))
        when c.type = 'inet' then '''10.0.0.1'''
        when c.type like 'timestamp%' then 'now()'
        when c.type = 'date' then 'current_date'
        when c.typcategory = 'N' then '1'
        else quote_literal(left(md5(random()::text), 8)) end;
      v_colonnes := v_colonnes || quote_ident(c.nom); v_valeurs := v_valeurs || v_valeur;
    end loop;
    execute format('insert into %s (%s) values (%s)', t.nom, array_to_string(v_colonnes, ', '),
                   (select string_agg(format('%s', x), ', ') from unnest(v_valeurs) x));
  end loop;
  insert into plateforme.ticket_messages (ticket_id, cote, auteur, texte)
  select k.id, 'boutique', p_personne, 'Un message de ' || p_personne from plateforme.tickets k where k.boutique_id = p_boutique;
  insert into plateforme.ticket_messages (ticket_id, cote, texte, interne)
  select k.id, 'skanecom', 'Une note entre nous', true from plateforme.tickets k where k.boutique_id = p_boutique;
end $$;

-- L'empreinte de tout ce qui n'est PAS à cette boutique ni aux comptes qui doivent partir : table par table.
create function tests.empreinte(p_boutique uuid, p_comptes uuid[]) returns table (nom text, n bigint, h text) language plpgsql as $$
declare t record; v_ou text;
begin
  for t in select k.oid::regclass::text as nom,
                  exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'boutique_id' and not a.attisdropped) as b,
                  exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'user_id' and not a.attisdropped) as u
             from pg_class k join pg_namespace s on s.oid = k.relnamespace
            where s.nspname in ('public', 'plateforme', 'private') and k.relkind = 'r' or k.oid = 'auth.users'::regclass loop
    v_ou := case when t.b then 'x.boutique_id is distinct from $1'
                 when t.nom = 'plateforme.boutiques' then 'x.id <> $1'
                 when t.nom = 'auth.users' then 'x.id <> all ($2)'
                 when t.nom = 'plateforme.ticket_messages' then 'not exists (select 1 from plateforme.tickets k where k.id = x.ticket_id and k.boutique_id = $1)'
                 when t.nom = 'plateforme.vigilances_reportees' then 'x.cle not like $1::text || '':%'''
                 when t.u then 'x.user_id is null or x.user_id <> all ($2)'
                 else '$1 is not null and $2 is not null' end;
    nom := t.nom;
    execute format('select count(*), md5(coalesce(string_agg(md5(x::text), '''' order by md5(x::text)), '''')) from %s x where %s', t.nom, v_ou) into n, h using p_boutique, p_comptes;
    return next;
  end loop;
end $$;

-- Ce qui reste à une boutique, table par table.
create function tests.restes(p_boutique uuid) returns table (nom text, n bigint) language plpgsql as $$
begin
  for nom in select k.oid::regclass::text from pg_class k join pg_namespace s on s.oid = k.relnamespace
              where s.nspname in ('public', 'plateforme', 'private') and k.relkind = 'r'
                and exists (select 1 from pg_attribute a where a.attrelid = k.oid and a.attname = 'boutique_id' and not a.attisdropped) loop
    execute format('select count(*) from %s where boutique_id = $1', nom) into n using p_boutique;
    if n > 0 then return next; end if;
  end loop;
end $$;
create function tests.efface(p_nom text, p_slug text, p_tape text, p_sans boolean default false, p_qui text default 'admin_plateforme') returns text language sql as $$
  select format('select public.console_effacer_boutique(%L, %L, %L, %L, %L)', tests.id(p_qui), tests.id(p_nom), p_slug, p_tape, p_sans) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Fermer : ce qui est en cours, la date promise, le message.
-- ---------------------------------------------------------------------
update public.commandes set statut = 'expediee', total_millimes = 189000 where id = tests.id('commande_a');
select tests.service();
select is(public.console_en_cours(tests.id('A')) - 'plus_ancienne', '{"a_confirmer": 1, "a_preparer": 0, "en_route": 1, "total": 189000, "sav": 0, "devis": 0,
    "en_route_millimes": 189000, "colis_en_retard": 0, "colis_en_retard_millimes": 0, "colis_depuis": null}'::jsonb, 'ce qui est en cours chez A, avant de la fermer');
select throws_ok(format($$ select public.console_fermer(%L, %L, 'x') $$, tests.id('support_plateforme'), tests.id('A')), '42501', null, 'le support ne ferme pas une boutique');
create temp table r as select public.console_fermer(tests.id('admin_plateforme'), tests.id('A'), '  Merci pour ces deux ans.  ') as x;
reset role;
select is((select x ->> 'effacer_avant' from r), ((now() at time zone 'Africa/Tunis')::date + 90)::text, 'fermée : ses données s''effacent au plus tard dans 90 jours');
select is((select x -> 'courriels' from r), '["proprio_a@tests.skanecom.local"]'::jsonb, 'et l''on sait à qui l''écrire');
select is((select statut::text from plateforme.boutiques where id = tests.id('A')), 'fermee', 'elle est fermée');
select is((select message from plateforme.departs where boutique_id = tests.id('A')), 'Merci pour ces deux ans.', 'avec son message');
select tests.service();
select throws_ok(format($$ select public.console_fermer(%L, %L, null) $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'on ne la ferme pas deux fois');
select tests.connecte('confirm_a');
select is(public.gestion_suspension(tests.id('A')) - 'le', jsonb_build_object('fermee', true, 'motif', null, 'message', 'Merci pour ces deux ans.',
  'effacer_avant', (now() at time zone 'Africa/Tunis')::date + 90, 'export_le', null, 'peut_exporter', false), 'son équipe lit la fermeture et la date');
select tests.connecte('proprio_a');
select is(public.gestion_suspension(tests.id('A')) -> 'peut_exporter', 'true'::jsonb, 'le propriétaire peut reprendre les données');
select tests.connecte('proprio_b');
select is(public.gestion_suspension(tests.id('A')), null, 'une autre boutique n''en sait rien');
reset role;

-- Rouvrir annule le départ ; refermer en ouvre un autre.
select tests.service();
select lives_ok(format($$ select public.console_changer_statut(%L, %L, 'active') $$, tests.id('admin_plateforme'), tests.id('A')), 'elle rouvre');
reset role;
select is((select count(*) from plateforme.departs where boutique_id = tests.id('A')), 0::bigint, 'son départ est annulé');
select tests.service();
select throws_ok(format($$ select public.console_regler_delai_effacement(%L, 60) $$, tests.id('support_plateforme')), '42501', null, 'le support ne règle pas le délai');
select throws_ok(format($$ select public.console_regler_delai_effacement(%L, 5) $$, tests.id('admin_plateforme')), '23514', null, 'ni moins de trente jours');
select is(public.console_regler_delai_effacement(tests.id('admin_plateforme'), 60), true, 'le délai promis se règle');
select is(public.console_regler_delai_effacement(tests.id('admin_plateforme'), 60), false, '(le même : rien ne change)');
select is(public.console_delai_effacement(), 60, 'et se relit');
select lives_ok(format($$ select public.console_changer_statut(%L, %L, 'fermee') $$, tests.id('admin_plateforme'), tests.id('A')), 'refermée par l''ancien geste');
reset role;
select is((select effacer_avant from plateforme.departs where boutique_id = tests.id('A')), (now() at time zone 'Africa/Tunis')::date + 60, 'son départ s''ouvre quand même, au nouveau délai');

-- ---------------------------------------------------------------------
-- 2. Rendre : tout, et rien qui ouvre une porte.
-- ---------------------------------------------------------------------
select is((select array_agg(c.relname::text order by c.relname) from pg_class c
            where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
              and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'boutique_id' and not a.attisdropped)),
          (select array_agg(x order by x) from (select tableau as x from private.export_tables() union all select unnest(private.export_ecarte())) y),
  'chaque table d''une boutique est rangée : exportée, ou écartée exprès (table nouvelle : choisir, dans private.export_tables ou private.export_ecarte)');
select tests.connecte('confirm_a');
select throws_ok(format($$ select public.gestion_export_tables(%L, 'clients') $$, tests.id('A')), '42501', null, 'la confirmation n''emporte pas les données');
select throws_ok(format($$ select public.gestion_export_photos(%L) $$, tests.id('A')), '42501', null, 'ni les photos');
select throws_ok(format($$ select public.gestion_export_fini(%L, 'tout') $$, tests.id('A')), '42501', null, 'ni ne dit que c''est fait');
select tests.connecte('proprio_a');
select throws_ok(format($$ select public.gestion_export_tables(%L, 'secrets') $$, tests.id('A')), '23514', null, 'un dossier inconnu est refusé');
select is(jsonb_array_length(public.gestion_export_tables(tests.id('A'), 'clients') #> '{tables,clients}'), 3, 'les trois fiches clients de A');
select is(jsonb_array_length(public.gestion_export_tables(tests.id('A'), 'commandes') #> '{tables,commande_lignes}'), 2, 'ses deux lignes de commande');
select is(public.gestion_export_tables(tests.id('A'), 'clients', 1), '{"tables": {}, "suite": false}'::jsonb, 'la page suivante est vide');
select ok(not public.gestion_export_tables(tests.id('A'), 'commandes')::text ~ 'jeton|hash|idempotence|boutique_id', 'sans jeton ni empreinte');
select is(public.gestion_export_photos(tests.id('A')), '{"total": 1, "photos": [{"nom": "produits/valise-cabine/1.webp", "chemin": "essai-a/valise-noire.webp"}]}'::jsonb, 'la photo, sous le nom de son produit');
select throws_ok(format($$ select public.gestion_export_tables(%L, 'clients') $$, tests.id('B')), '42501', null, 'jamais les données d''une autre boutique');
reset role;

-- ---------------------------------------------------------------------
-- 3. Tout remplir : chaque table de la base, chez A et chez B.
-- ---------------------------------------------------------------------
do $$
declare k record;
begin
  -- Le temps de remplir : les règles de contenu et les déclencheurs se taisent (tout est annulé à la fin).
  for k in select c.conrelid::regclass as t, c.conname from pg_constraint c join pg_namespace n on n.oid = c.connamespace
            where c.contype = 'c' and n.nspname in ('public', 'plateforme', 'private') and c.conrelid <> 0 loop
    execute format('alter table %s drop constraint %I', k.t, k.conname);
  end loop;
  for k in select distinct g.tgrelid::regclass as t from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace
            where not g.tgisinternal and n.nspname in ('public', 'plateforme', 'private') loop
    execute format('alter table %s disable trigger user', k.t);
  end loop;
  -- (ce que les boutiques partagent : un passage de surveillance, une annonce)
  insert into plateforme.surveillance_passages (declencheur) values ('console');
  perform tests.remplir(tests.id('A'), tests.id('client_ab'));
  perform tests.remplir(tests.id('B'), tests.id('multi'));
  for k in select distinct g.tgrelid::regclass as t from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace
            where not g.tgisinternal and n.nspname in ('public', 'plateforme', 'private') loop
    execute format('alter table %s enable trigger user', k.t);
  end loop;
end $$;
select is((select array_agg(x.tableau) from private.effacement_tables() x where x.oid::regclass::text not in (select nom from tests.restes(tests.id('A')))), null, 'chaque table à effacer a au moins une ligne chez A');
select is((select array_agg(x.tableau) from private.effacement_tables() x where x.oid::regclass::text not in (select nom from tests.restes(tests.id('B')))), null, 'et chez B');
-- (le remplissage a posé une ligne partout : le départ de B, qui est ouverte, n'a pas lieu d'être)
delete from plateforme.departs where boutique_id = tests.id('B');
delete from plateforme.pieces_conservees where boutique_id = tests.id('A');
insert into plateforme.vigilances_reportees (cle, niveau, acteur, jusqua) select x || ':attente', 'urgent', tests.id('admin_plateforme'), now() from unnest(array[tests.id('A'), tests.id('B')]) x;

-- Une vente livrée et facturée à une société, chez A ; une annulée.
update public.commandes set statut = 'livree', livree_at = '2026-03-04 10:00+01', numero = 'A-LIVREE', sous_total_millimes = 189000, frais_livraison_millimes = 7000, total_millimes = 196000,
  facturation = '{"raison_sociale": "Société Test", "matricule_fiscal": "1234567A/A/M/000", "adresse": "1 rue de Rome"}' where id = tests.id('commande_a');
update public.commande_lignes set tva = 19 where commande_id = tests.id('commande_a');
update public.commandes set statut = 'annulee', numero = 'A-ANNULEE', rembourse_millimes = 0, statut_paiement = 'en_attente' where id = tests.id('commande_ab_a');
delete from public.skanfact_envois where boutique_id = tests.id('A');
insert into public.skanfact_envois (boutique_id, commande_id, entreprise, genre, cle, etat, reponse, fait_le) values
  (tests.id('A'), tests.id('commande_a'), gen_random_uuid(), 'facture', 'k', 'fait', '{"facture": {"numero": "FAC-2026-0042"}}', now());
-- Une autre, facturée ici (la ligne que le remplissage a posée, avec un vrai numéro).
alter table public.commandes disable trigger user;
alter table public.factures disable trigger user;
insert into public.commandes (id, boutique_id, numero, statut, livree_at, contact_nom, contact_telephone, sous_total_millimes, total_millimes)
values (tests.nouvel_id('facturee_ici'), tests.id('A'), 'A-FACTUREE', 'livree', '2026-03-05 10:00+01', 'Hajer', '+21620000001', 50000, 50000);
update public.factures set commande_id = tests.id('facturee_ici'), genre = 'facture', annee = 2026, rang = 7, numero = 'FA-2026-0007' where boutique_id = tests.id('A');
alter table public.commandes enable trigger user;
alter table public.factures enable trigger user;
-- Le journal de A : un geste sur un client (son téléphone), un geste de contrat.
insert into plateforme.journal_audit (acteur, boutique_id, action, cible, apres, ip) values
  (tests.id('proprio_a'), tests.id('A'), 'client.creer', '+21620000001', '{"nom": "Client A"}', '10.0.0.1'),
  (tests.id('admin_plateforme'), tests.id('A'), 'module.activer', 'sav', '{"actif": true}', '10.0.0.2');

-- ---------------------------------------------------------------------
-- 4. Chaque refus, et rien ne bouge.
-- ---------------------------------------------------------------------
create temp table avant_refus as select * from tests.restes(tests.id('A'));
select tests.service();
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true), '23514', null, 'fermée d''aujourd''hui : on attend sept jours');
reset role;
update plateforme.departs set fermee_le = now() - interval '8 days', export_le = null where boutique_id = tests.id('A');
select tests.service();
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true, 'support_plateforme'), '42501', null, 'le support n''efface pas');
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true, 'proprio_a'), '42501', null, 'le propriétaire non plus');
select throws_ok(tests.efface('A', 'essai-b', 'Essai A', true), 'P0002', null, 'l''identifiant de A sur la page de B : refusé');
select throws_ok(tests.efface('B', 'essai-a', 'Essai A', true), 'P0002', null, 'et l''inverse');
select throws_ok(tests.efface('A', 'essai-a', 'essai a', true), '23514', 'Le nom tapé n''est pas celui de la boutique : rien n''est effacé', 'un nom approchant est refusé');
select throws_ok(tests.efface('A', 'essai-a', '', true), '23514', null, 'un nom vide aussi');
select throws_ok(tests.efface('A', 'essai-a', null, true), '23514', null, 'ou absent');
select throws_ok(tests.efface('A', 'essai-a', 'Essai A'), '23514', null, 'ses données n''ont pas été rendues : on le dit d''abord');
select throws_ok(tests.efface('B', 'essai-b', 'Essai B', true), '23514', null, 'une boutique ouverte ne s''efface pas');
select throws_ok(tests.efface('C', 'essai-suspendue', 'Essai suspendue', true), '23514', null, 'une suspendue non plus');
select throws_ok(format($$ select public.console_fichiers_a_effacer(%L, %L) $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'ses fichiers ne partent pas avant ses données');
reset role;
select tests.connecte('proprio_a');
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true), '42501', null, 'personne n''appelle l''effacement avec sa session');
select tests.connecte('admin_plateforme');
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true), '42501', null, 'pas même un super-administrateur, hors de la console');
reset role;

-- Le garde-fou : une ligne de B qui dépend de A arrête tout.
update plateforme.paiements set commande_id = tests.id('commande_a') where boutique_id = tests.id('B');
select tests.service();
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true), 'P0001', null, 'un paiement de B accroché à une commande de A : rien n''est effacé');
reset role;
update plateforme.paiements set commande_id = tests.id('commande_ab_b') where boutique_id = tests.id('B');
select set_eq('select * from tests.restes(tests.id(''A''))', 'select * from avant_refus', 'après tous ces refus, A a toutes ses lignes');

-- ---------------------------------------------------------------------
-- 5. L'effacement : tout chez A, rien ailleurs.
-- ---------------------------------------------------------------------
create temp table partants as select private.effacement_comptes(tests.id('A')) as u;
select ok((select tests.id('client_a') = any (u) and tests.id('lecture_a') = any (u) and tests.id('proprio_a') = any (u) from partants), 'les comptes qui n''ont que A partent');
select ok((select not (u && array[tests.id('client_ab'), tests.id('multi'), tests.id('admin_plateforme'), tests.id('proprio_b'), tests.id('inconnu')]) from partants), 'ceux qui ont une trace ailleurs restent, et ceux qui n''ont rien à voir');
create temp table avant as select * from tests.empreinte(tests.id('A'), (select u from partants));
create temp table journal_avant as select count(*) as n from plateforme.journal_audit where boutique_id = tests.id('A');
select tests.service();
create temp table bilan as select public.console_effacer_boutique(tests.id('admin_plateforme'), tests.id('A'), 'essai-a', ' Essai  A ', true) as x;
reset role;
create temp table apres as select * from tests.empreinte(tests.id('A'), (select u from partants));
select is((select array_agg(coalesce(a.nom, b.nom) || ' : ' || a.n || ' -> ' || b.n) from avant a full join apres b using (nom) where a.n is distinct from b.n or a.h is distinct from b.h), null,
  'RIEN n''a changé hors de la boutique effacée : même nombre de lignes, même contenu, dans toutes les tables');
select is((select array_agg(nom order by nom) from tests.restes(tests.id('A')) where nom not in (select tableau from private.effacement_garde())), null, 'il ne reste à A que ce qu''on garde exprès');
select ok(not exists (select 1 from private.effacement_garde() g where to_regclass(g.tableau) is null), 'chaque table gardée existe');
select is((select array_agg(g.tableau order by g.tableau) from private.effacement_garde() g),
  '{plateforme.conditions_acceptations,plateforme.consommations,plateforme.credits_envoi,plateforme.departs,plateforme.facturation_liens,plateforme.facturation_pieces,plateforme.facturation_reglements,plateforme.facturation_situations,plateforme.factures_consignes,plateforme.factures_dites_payees,plateforme.journal_audit,plateforme.pieces_conservees,plateforme.prospects,plateforme.skanfact_coupures}'::text[],
  'la liste de ce qu''on garde est celle-ci, et elle ne s''allonge pas sans qu''on le dise ici');
select ok(not exists (select 1 from auth.users u, partants p where u.id = any (p.u)), 'les comptes sans autre trace sont partis');
select is((select count(*) from auth.users where id in (tests.id('client_ab'), tests.id('multi'))), 2::bigint, 'le client de A et de B, et celui qui travaille dans les deux, gardent leur compte');
select ok(not exists (select 1 from plateforme.ticket_messages m where not exists (select 1 from plateforme.tickets k where k.id = m.ticket_id)), 'aucun message orphelin');
select is((select count(*) from plateforme.vigilances_reportees where cle like tests.id('A') || ':%'), 0::bigint, 'ses rappels reportés sont partis');

-- Ce qu'on garde.
select is((select to_jsonb(p) - 'id' - 'boutique_id' - 'commandee_le' - 'livree_le' from plateforme.pieces_conservees p where p.boutique_id = tests.id('A') and p.numero = 'A-LIVREE'),
  '{"numero": "A-LIVREE", "statut": "livree", "paiement": "cod", "statut_paiement": "en_attente", "sous_total_millimes": 189000, "livraison_millimes": 7000, "remise_millimes": 0, "total_millimes": 196000, "rembourse_millimes": 0, "par_taux": {"19": 189000}, "societe": "Société Test", "matricule": "1234567A/A/M/000", "facture": "FAC-2026-0042", "garder_jusqu_au": "2036-12-31"}'::jsonb,
  'la vente livrée reste, sans son acheteur ; l''annulée n''a laissé aucune pièce');
select is((select jsonb_object_agg(p.numero, p.facture) from plateforme.pieces_conservees p where p.boutique_id = tests.id('A')), '{"A-LIVREE": "FAC-2026-0042", "A-FACTUREE": "FA-2026-0007"}'::jsonb, 'et le numéro de la facture, faite ici ou chez SkanFact');
select is((select count(*) from plateforme.journal_audit where boutique_id = tests.id('A')), (select n + 1 from journal_avant), 'le journal garde chaque ligne, et note l''effacement');
select is((select jsonb_build_array(cible, avant, apres, ip) from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'client.creer' order by id desc limit 1), '[null, null, null, null]'::jsonb, 'sans le téléphone ni le nom d''un client');
select is((select apres from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'module.activer'), '{"actif": true}'::jsonb, 'le détail des gestes du contrat reste');
select is((select acteur from plateforme.journal_audit where boutique_id = tests.id('A') and action = 'boutique.effacee'), tests.id('admin_plateforme'), 'qui a effacé');
select tests.service();
select is((select x ->> 'acteur' from jsonb_array_elements(public.console_journal(tests.id('admin_plateforme'), tests.id('A')) -> 'lignes') x where x ->> 'action' = 'client.creer' limit 1), 'proprio_a@tests.skanecom.local', 'le journal dit encore qui a agi, même si son compte est parti');
reset role;
select ok((select not equipe::text ~ 'client_a' from plateforme.departs where boutique_id = tests.id('A')), 'jamais l''adresse d''un client');
select ok((select count(*) from plateforme.conditions_acceptations where boutique_id = tests.id('A')) > 0, 'ses conditions acceptées restent');
select is((select x -> 'courriels' from bilan), '["proprio_a@tests.skanecom.local"]'::jsonb, 'l''adresse du propriétaire est rendue une dernière fois : le prévenir');
select is((select x #> '{bilan,domaines}' from bilan), '["essai-a.test", "www.essai-a.test"]'::jsonb, 'ses domaines, à débrancher chez l''hébergeur');
select is((select jsonb_build_array(x #> '{bilan,commandes}', x #> '{bilan,clients}', x #> '{bilan,produits}', x #> '{bilan,ventes}', x #> '{bilan,sans_export}') from bilan), '[3, 3, 2, 2, true]'::jsonb, 'le bilan compte ce qui est parti');
select is((select statut::text || ' ' || nom || ' ' || slug from plateforme.boutiques where id = tests.id('A')), 'fermee Essai A essai-a', 'la boutique garde sa ligne : son adresse ne sert plus à personne');

-- Après : plus rien à rouvrir ni à effacer.
select tests.service();
select throws_ok(format($$ select public.console_changer_statut(%L, %L, 'active') $$, tests.id('admin_plateforme'), tests.id('A')), '23514', null, 'effacée, elle ne rouvre plus');
select throws_ok(tests.efface('A', 'essai-a', 'Essai A', true), '23514', null, 'et ne s''efface pas deux fois');
select throws_ok(format($$ insert into plateforme.boutiques (slug, nom) values ('essai-a', 'Une autre') $$), '23505', null, 'son adresse n''est jamais redonnée');
select is((public.console_depart(tests.id('admin_plateforme'), tests.id('A')) -> 'contenu')::text, 'null', 'l''écran n''a plus de contenu à compter');
select is((public.console_depart(tests.id('admin_plateforme'), tests.id('A')) #>> '{depart,efface_par}'), 'admin_plateforme@tests.skanecom.local', 'il dit qui a effacé');

-- Ses fichiers : après, et jamais ceux qu'une autre montre.
select is(public.console_fichiers_a_effacer(tests.id('admin_plateforme'), tests.id('A')) - 'gardes', '{"slug": "essai-a", "fini": false}'::jsonb, 'ses fichiers peuvent partir');
reset role;
-- (la base ne permet ce partage qu'entre démonstrations : le temps du test, sa garde se tait)
alter table public.produit_images disable trigger user;
insert into public.produit_images (boutique_id, produit_id, chemin) values (tests.id('B'), tests.id('produit_b'), 'essai-a/partagee.webp'), (tests.id('B'), tests.id('produit_b'), 'chez-essai-a/autre.webp');
alter table public.produit_images enable trigger user;
update public.themes set textes = '{"image_fr": "essai-a/accueil/une.webp", "autre_fr": "chez-essai-a/deux.webp"}' where boutique_id = tests.id('B');
select tests.service();
select is((select jsonb_agg(g order by g) from jsonb_array_elements(public.console_fichiers_a_effacer(tests.id('admin_plateforme'), tests.id('A')) -> 'gardes') g), '["essai-a/accueil/une.webp", "essai-a/partagee.webp"]'::jsonb, 'sauf ceux qu''une autre boutique montre');
select throws_ok(format($$ select public.console_fichiers_a_effacer(%L, %L) $$, tests.id('support_plateforme'), tests.id('A')), '42501', null, 'le support n''y touche pas');
select throws_ok(format($$ select public.console_fichiers_a_effacer(%L, %L) $$, tests.id('admin_plateforme'), tests.id('B')), '23514', null, 'jamais ceux d''une boutique vivante');
select public.console_noter_fichiers_effaces(tests.id('admin_plateforme'), tests.id('A'), 1000, false);
select public.console_noter_fichiers_effaces(tests.id('admin_plateforme'), tests.id('A'), 12, true);
select public.console_noter_fichiers_effaces(tests.id('admin_plateforme'), tests.id('A'), 5, true);
select public.console_noter_fichiers_effaces(tests.id('admin_plateforme'), tests.id('B'), 5, true);
reset role;
select is((select fichiers || ' ' || (fichiers_le is not null) from plateforme.departs where boutique_id = tests.id('A')), '1012 true', 'comptés une seule fois');
select is((select count(*) from plateforme.departs where boutique_id = tests.id('B')), 0::bigint, 'B n''a pas de départ');

-- ---------------------------------------------------------------------
-- 6. Jamais tout seul : aucune fonction de la base n'appelle l'effacement.
-- ---------------------------------------------------------------------
select is((select array_agg(p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private', 'plateforme') and p.prosrc ~ 'console_effacer_boutique'), null, 'aucune fonction n''appelle l''effacement');
select is((select array_agg(p.proname::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private', 'plateforme') and p.prosrc ~* 'delete\s+from\s+plateforme\.boutiques'), null, 'aucune ne supprime la ligne d''une boutique');
select ok(not has_function_privilege('authenticated', 'public.console_effacer_boutique(uuid,uuid,text,text,boolean)', 'execute')
      and not has_function_privilege('anon', 'public.console_effacer_boutique(uuid,uuid,text,text,boolean)', 'execute'), 'la console seule l''appelle');

-- ---------------------------------------------------------------------
-- 7. Les rappels : une fois à trente jours, une fois à sept ; la date passée, la console seulement.
-- ---------------------------------------------------------------------
create function tests.a_rappeler() returns text language sql as $$
  select string_agg(x ->> 'quand', ',') from jsonb_array_elements(public.departs_a_rappeler(50)) x where x ->> 'boutique_id' = tests.id('B')::text $$;
grant execute on function tests.a_rappeler() to service_role;
select tests.service();
select public.console_fermer(tests.id('admin_plateforme'), tests.id('B'), null);
reset role;
update plateforme.departs set effacer_avant = (now() at time zone 'Africa/Tunis')::date + 20 where boutique_id = tests.id('B');
select is(tests.a_rappeler(), null, 'fermée d''aujourd''hui : l''e-mail de fermeture suffit');
update plateforme.departs set fermee_le = now() - interval '40 days' where boutique_id = tests.id('B');
select is(tests.a_rappeler(), '30', 'à moins de trente jours, un rappel');
select tests.service(); select public.depart_rappele(tests.id('B'), 'essai'); reset role;
select is(tests.a_rappeler(), null, 'refusé par le fournisseur : retenté demain, pas dans l''heure');
update plateforme.departs set rappels = jsonb_build_object('essai', now() - interval '21 hours') where boutique_id = tests.id('B');
select is(tests.a_rappeler(), '30', '(le lendemain)');
select tests.service(); select public.depart_rappele(tests.id('B'), '30'); reset role;
select is(tests.a_rappeler(), null, 'une seule fois');
update plateforme.departs set effacer_avant = (now() at time zone 'Africa/Tunis')::date + 6 where boutique_id = tests.id('B');
select is(tests.a_rappeler(), '7', 'puis à moins de sept');
select tests.service(); select public.depart_rappele(tests.id('B'), '7'); reset role;
select is(tests.a_rappeler(), null, 'une seule fois');
update plateforme.departs set effacer_avant = (now() at time zone 'Africa/Tunis')::date - 3, rappels = '{}' where boutique_id = tests.id('B');
select is(tests.a_rappeler(), null, 'la date passée, plus d''e-mail');
select tests.service();
select is((select x - 'fermee_le' - 'effacer_avant' - 'id' - 'export_le' from jsonb_array_elements(public.console_departs()) x where x ->> 'slug' = 'essai-b'),
  '{"slug": "essai-b", "nom": "Essai B", "demonstration": false, "jours": -3, "effacable": true, "efface_le": null, "fichiers_restent": false}'::jsonb, 'la console, elle, le voit : trois jours de retard');
reset role;
select ok((select count(*) from public.commandes where boutique_id = tests.id('B')) > 0, 'et rien ne s''est effacé tout seul');

-- ---------------------------------------------------------------------
-- 8. Chaque boutique déjà en base (les démonstrations, en local) : fermée, effacée, les autres intactes.
-- ---------------------------------------------------------------------
create function tests.efface_une(p_id uuid) returns text language plpgsql as $$
declare b plateforme.boutiques; v_u uuid[]; v_faux text;
begin
  select * into b from plateforme.boutiques where id = p_id;
  perform public.console_fermer(tests.id('admin_plateforme'), b.id, null);
  update plateforme.departs set fermee_le = now() - interval '30 days' where boutique_id = b.id;
  v_u := private.effacement_comptes(b.id);
  create temp table e1 as select * from tests.empreinte(b.id, v_u);
  perform public.console_effacer_boutique(tests.id('admin_plateforme'), b.id, b.slug, b.nom, true);
  create temp table e2 as select * from tests.empreinte(b.id, v_u);
  select string_agg(nom, ', ') into v_faux from e1 full join e2 using (nom) where e1.h is distinct from e2.h or e1.n is distinct from e2.n;
  select concat_ws(', ', v_faux, string_agg('reste ' || r.nom, ', ')) into v_faux from tests.restes(b.id) r where r.nom not in (select g.tableau from private.effacement_garde() g);
  drop table e1, e2;
  return nullif(v_faux, '');
end $$;
select is(tests.efface_une(b.id), null, b.nom || ' : effacée, les autres intactes')
  from (select x.id, x.nom from plateforme.boutiques x where x.slug not like 'essai-%' order by (select count(*) from public.commandes c where c.boutique_id = x.id) desc limit 3) b;

select * from finish();
rollback;
