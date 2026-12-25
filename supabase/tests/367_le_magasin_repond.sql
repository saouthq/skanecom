-- =====================================================================
-- 367 · Le magasin répond au client (alpha, Mourad N078 ; …_le_magasin_repond)
--       le vendeur répond aux commandes de son magasin, et ne lit pas les autres
-- =====================================================================
begin;
\ir outils.psql

select plan(21);

create function tests.indice(p_sql text) returns text language plpgsql as $$
declare v_indice text;
begin
  execute p_sql; return null;
exception when others then
  get stacked diagnostics v_indice = pg_exception_hint;
  return coalesce(nullif(v_indice, ''), 'sans indice : ' || sqlerrm);
end; $$;
do $$ begin perform tests.cree_utilisateur(u) from unnest(array['tarek', 'olfa']) u; end $$;
insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), 'stock.lieux', 'true') on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into public.lieux_stock (id, boutique_id, nom) values (tests.nouvel_id('gabes'), tests.id('A'), 'Gabès'), (tests.nouvel_id('mareth'), tests.id('A'), 'Mareth');
insert into plateforme.membres (boutique_id, user_id, role, lieu_id) values
  (tests.id('A'), tests.id('tarek'), 'vendeur', tests.id('gabes')), (tests.id('A'), tests.id('olfa'), 'vendeur', tests.id('mareth'));
update public.commandes set lieu_id = tests.id('gabes') where id = tests.id('commande_a');
create function tests.num() returns text language sql stable security definer as $$ select numero from public.commandes where id = tests.id('commande_a') $$;
create function tests.ecrit(p_genre text, p_message text) returns uuid language sql volatile security definer as $$
  insert into public.commande_demandes (boutique_id, commande_id, genre, message) values (tests.id('A'), tests.id('commande_a'), p_genre, p_message) returning id $$;
create temp table d (qui text primary key, id uuid); grant all on d to authenticated;
insert into d values ('question', tests.ecrit('message', 'Vous fermez à quelle heure samedi ?')), ('corrigee', tests.ecrit('correction', 'Téléphone : 20 111 222'));
create function tests.repond(p_qui text, p_reponse text) returns jsonb language sql volatile as $$ select public.gestion_repondre_demande(tests.id('A'), (select id from d where qui = p_qui), p_reponse) $$;
create function tests.vue(p_qui text) returns jsonb language sql volatile as $$ select public.gestion_demande_vue(tests.id('A'), (select id from d where qui = p_qui)) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- L'autre magasin : ni lire, ni compter, ni répondre
-- ---------------------------------------------------------------------
select tests.connecte('olfa');
select is(public.gestion_demandes_commande(tests.id('A'), tests.num()), '[]'::jsonb, 'la vendeuse de Mareth ne lit pas la question posée à Gabès');
select is(public.gestion_suites(tests.id('A')) -> 'message', null, 'elle ne la compte pas');
select is(public.gestion_signes(tests.id('A'), array[tests.num()]), '{}'::jsonb, 'ni sur la liste des commandes');
select is(tests.indice($$ select tests.repond('question', 'À 19 h.') $$), 'lieu_membre', 'elle ne répond pas à la place de Gabès');
select is(tests.indice($$ select tests.vue('corrigee') $$), 'lieu_membre', 'ni ne la dit vue');

-- ---------------------------------------------------------------------
-- Son magasin : il lit, il répond, il dit « c'est vu »
-- ---------------------------------------------------------------------
select tests.connecte('tarek');
select is(jsonb_array_length(public.gestion_demandes_commande(tests.id('A'), tests.num())), 2, 'le vendeur de Gabès lit les deux');
select is(public.gestion_suites(tests.id('A')) #>> '{message,nombre}', '1', 'elle l''attend sur son Aujourd''hui');
select is(tests.indice($$ select tests.repond('question', ' ') $$), 'reponse', 'une réponse vide ne part pas');
select is(tests.repond('question', 'À 19 h, samedi compris.') ->> 'ok', 'true', 'il répond');
select is(tests.indice($$ select tests.repond('question', 'À 20 h.') $$), 'deja', 'une fois');
select is(tests.vue('corrigee') ->> 'ok', 'true', 'il dit « c''est vu » de la commande corrigée');
select is(public.gestion_suites(tests.id('A')) - 'a_prevenir' - 'facture', '{}'::jsonb, 'plus rien ne l''attend');
reset role;
select is((select array_agg(dd.genre || ' ' || (dd.traitee_par = tests.id('tarek')) order by dd.genre) from public.commande_demandes dd where dd.commande_id = tests.id('commande_a')), '{"correction true","message true"}', 'c''est lui qui l''a fait');
select tests.connecte('client_a');
select is((select c #>> '{demandes,0,reponse}' from jsonb_array_elements(public.mes_commandes(tests.id('A'))) c where c ->> 'numero' = tests.num()), 'À 19 h, samedi compris.', 'le client le lit sur sa commande');

-- ---------------------------------------------------------------------
-- Ce qui ne le regarde toujours pas
-- ---------------------------------------------------------------------
select tests.connecte('tarek');
select throws_ok($$ select public.gestion_liste_demandes(tests.id('A'), 'nouvelle') $$, '42501', null, 'les messages du formulaire de contact restent à la direction et à la confirmation');
select throws_ok($$ select public.gestion_liste_clients(tests.id('A')) $$, '42501', null, 'le fichier clients aussi');
reset role;
select is(private.roles_prevenus('demande'), '{proprietaire,admin,confirmateur,vendeur}'::text[], 'son téléphone le lui dit (à son magasin : push_file)');
select is(private.roles_prevenus('contact'), '{proprietaire,admin,confirmateur}'::text[], 'pas un message du formulaire');

-- Corriger ou annuler, demandé au suivi sans compte : le classer ou y répondre, c'est décider ; à ceux qui confirment.
insert into d values ('annuler', tests.ecrit('a_annuler', 'Je me suis trompée'));
select tests.connecte('tarek');
select is(tests.indice($$ select tests.vue('annuler') $$), 'role', 'une annulation demandée au suivi ne se classe pas au magasin');
select is(tests.indice($$ select tests.repond('annuler', 'C''est noté.') $$), 'role', 'il n''y répond pas non plus');
reset role;
select is((select traitee_le from public.commande_demandes where id = (select id from d where qui = 'annuler')), null, 'elle attend toujours la confirmation');

select * from finish();
rollback;
