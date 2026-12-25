-- =====================================================================
-- 457 · Le bon numéro, là où il manquait encore (…_le_bon_numero_partout ;
--       alpha, Nadia N097) : la relance d'un panier, les fichiers « Clients »
--       et SAV. Client A se connecte au 20 000 001 ; sa commande est corrigée
--       au 56 973 743.
-- =====================================================================
begin;
\ir outils.psql

select plan(9);
create function tests.numero() returns text language sql stable security definer as $$ select numero from public.commandes where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a') order by created_at desc limit 1 $$;
create function tests.panier() returns text language sql stable as $$ select public.gestion_paniers(tests.id('A')) #>> '{paniers,0,telephone}' $$;
create function tests.ligne(p_quoi text) returns jsonb language sql stable as $$ select x from jsonb_array_elements(public.gestion_export(tests.id('A'), p_quoi)) x where x ->> 'nom' = 'Client A' limit 1 $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'sav') on conflict (boutique_id, module) do update set actif = true;
insert into public.paniers_suivis (boutique_id, user_id, telephone, lignes, sous_total_millimes, articles, updated_at)
select boutique_id, user_id, telephone, jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), 189000, 1, now() - interval '3 hours' from public.clients where id = tests.id('fiche_client_a');
insert into public.sav_demandes (boutique_id, rang, numero, commande_id, client_id, ligne_id, produit_nom, description, quantite)
select c.boutique_id, 457, 'SAV-457', c.id, c.client_id, l.id, l.produit_nom, 'La couture lâche', 1
  from public.commandes c join public.commande_lignes l on l.commande_id = c.id
 where c.boutique_id = tests.id('A') and c.numero = tests.numero() limit 1;
update public.commandes set created_at = now() - interval '5 days' where boutique_id = tests.id('A') and client_id = tests.id('fiche_client_a');
update public.clients set nom = 'Client A', created_at = now() - interval '10 days' where id = tests.id('fiche_client_a');

select tests.connecte('proprio_a');
select is(tests.panier(), '+21620000001', 'un seul numéro : celui de sa connexion');
select is(tests.ligne('clients') ->> 'telephone_fiche', null, 'et rien de plus dans le fichier des clients');
select public.gestion_modifier_contact(tests.id('A'), tests.numero(), '{"nom": "Client A", "telephone": "56 973 743"}');
select is(tests.panier(), '+21656973743', 'corrigé sur sa commande : c''est là qu''on la relance');
select is(tests.ligne('clients') ->> 'telephone', '+21656973743', 'le fichier des clients aussi');
select is(tests.ligne('clients') ->> 'telephone_fiche', '+21620000001', 'sans perdre celui de sa connexion');
select is(tests.ligne('sav') ->> 'telephone', '+21656973743', 'et celui du SAV');
select is(public.gestion_sav(tests.id('A'), 'SAV-457') #>> '{client,id}', tests.id('fiche_client_a')::text, 'du SAV, sa fiche s''ouvre par elle, pas par un numéro qu''une autre peut porter');

-- Connectée avec un numéro que sa fiche ne connaît pas : il vient d'elle, on le garde.
reset role;
update public.paniers_suivis set telephone = '+21625000000' where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.panier(), '+21625000000', 'le numéro de sa connexion, plus neuf que sa fiche, reste');
reset role;
update public.paniers_suivis set telephone = null, email = 'a@essai.tn' where boutique_id = tests.id('A');
select tests.connecte('proprio_a');
select is(tests.panier(), null, 'connectée par e-mail : pas de numéro inventé');

select * from finish();
rollback;
