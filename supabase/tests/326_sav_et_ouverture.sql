-- =====================================================================
-- 326 · Une demande de SAV par e-mail ; le jour où la boutique ouvre (bêta, Slim S011, S006)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

create function tests.file() returns jsonb language sql security definer set search_path = '' as $$
  select public.courriels_equipe_file(tests.id('A'), 10)
$$;
create function tests.demande(p_numero text, p_rang integer) returns uuid language sql security definer set search_path = '' as $$
  insert into public.sav_demandes (boutique_id, rang, numero, client_id, commande_id, ligne_id, produit_nom, variante_libelle, description, quantite)
  select k.boutique_id, p_rang, p_numero, k.client_id, k.id, l.id, 'Assiette creuse', 'Bleu', 'Le bord est ébréché, en déballant.', 1
    from public.commandes k join public.commande_lignes l on l.commande_id = k.id
   where k.boutique_id = tests.id('A') and k.client_id is not null
     and not exists (select 1 from public.sav_demandes s where s.ligne_id = l.id)
   order by k.created_at, k.id, l.id limit 1
  returning id
$$;

-- Le réglage éteint : la demande attend dans le backoffice.
select isnt(tests.demande('SAV-326', 9326), null, 'une demande de SAV');
select is(tests.file(), '[]'::jsonb, 'réglage éteint : aucun e-mail');
delete from public.sav_demandes where numero = 'SAV-326';

insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'commande.courriel_equipe', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
create temp table s1 on commit drop as select tests.demande('SAV-327', 9327) as id;
create temp table f1 on commit drop as select tests.file() as j;
select is((select j -> 0 ->> 'genre' from f1), 'sav', 'allumé : la demande de SAV part à l''équipe');
select is((select (j -> 0 -> 'demande') #>> '{numero}' || ' · ' || (j #>> '{0,demande,message}') || ' · ' || (j #>> '{0,demande,lignes,0,nom}') from f1),
  'SAV-327 · Le bord est ébréché, en déballant. · Assiette creuse', 'son numéro, ce que dit le client, et la pièce');
select ok((select (j #>> '{0,demande,nom}') is not null and (j #>> '{0,demande,telephone}') is not null and (j #>> '{0,demande,commande}') is not null from f1),
  'qui, à quel numéro, pour quelle commande');

-- Prise en charge avant que l'e-mail parte : plus rien à annoncer.
update public.courriels_equipe set prochain_essai = now() where genre = 'sav';
update public.sav_demandes set statut = 'en_cours' where id = (select id from s1);
select is(tests.file(), '[]'::jsonb, 'déjà prise en charge : l''e-mail n''a plus d''objet');

-- ---------------------------------------------------------------------
-- L'ouverture
-- ---------------------------------------------------------------------
insert into plateforme.boutiques (id, slug, nom, statut, created_at) values (tests.nouvel_id('neuve'), 'neuve-326', 'Neuve', 'en_preparation', now() - interval '9 days');
select is((select ouverte_le from plateforme.boutiques where slug = 'neuve-326'), null, 'en préparation : pas encore ouverte');
insert into plateforme.maintenances (boutique_id, message) values (tests.id('neuve'), 'Ouverture prochaine : la boutique se prépare.');
update plateforme.boutiques set statut = 'active' where slug = 'neuve-326';
select is((select ouverte_le from plateforme.boutiques where slug = 'neuve-326'), null, 'ouverte à son équipe seulement : pas encore');
delete from plateforme.maintenances where boutique_id = tests.id('neuve');
select is((select ouverte_le from plateforme.boutiques where slug = 'neuve-326'), now(), 'la page d''attente se lève : c''est le jour');

update plateforme.boutiques set ouverte_le = now() - interval '40 days', created_at = now() - interval '50 days' where slug = 'neuve-326';
update plateforme.boutiques set statut = 'suspendue' where slug = 'neuve-326';
update plateforme.boutiques set statut = 'active' where slug = 'neuve-326';
select is((select ouverte_le from plateforme.boutiques where slug = 'neuve-326'), now() - interval '40 days', 'suspendue puis rouverte : le premier jour reste');

update plateforme.boutiques set ouverte_le = now() - interval '1 day', created_at = now() - interval '9 days' where id = tests.id('A');
select tests.connecte('proprio_a');
select ok((public.gestion_aujourdhui(tests.id('A')) ->> 'ouverte_le') is not null, '« Aujourd''hui » le fête le lendemain encore');
reset role;
update plateforme.boutiques set ouverte_le = now() - interval '4 days' where id = tests.id('A');
select tests.connecte('proprio_a');
select is(public.gestion_aujourdhui(tests.id('A')) ->> 'ouverte_le', null, 'quatre jours après : plus rien à dire');

select * from finish();
rollback;
