-- =====================================================================
-- 410 · Ce qui est commandé garde le prix convenu (alpha, Nadia N103 ;
--       …_prix_convenu). Une robe à 68 pendant la promotion, 85 depuis ; un
--       pull commandé 69,500, à 52 aujourd'hui ; la livraison à 8.
-- =====================================================================
begin;
\ir outils.psql

select plan(74);

create temp table n (qui text primary key, numero text, id uuid);
grant all on n to authenticated, anon, service_role;
create function tests.n(p_qui text) returns text language sql stable as $$ select numero from n where qui = p_qui $$;
-- « robe_m 1 foulard 2 » → les lignes d'une commande.
create function tests.lignes(p_dit text) returns jsonb language sql stable as $$
  select jsonb_agg(jsonb_build_object('variante_id', tests.id(m[1]), 'quantite', m[2]::integer) || case when m[3] is null then '{}'::jsonb else '{"prix": "jour"}'::jsonb end order by o)
    from regexp_matches(p_dit, '([a-z_]+) ([0-9]+)( jour)?', 'g') with ordinality as x(m, o) $$;
-- Une commande passée il y a dix jours.
create function tests.vend(p_qui text, p_dit text, p_ajust jsonb default '{}', p_tel text default '20777666') returns void language plpgsql security definer as $$
declare v_total bigint; v_num text;
begin
  v_total := (public.gestion_chiffrer_saisie(tests.id('A'), p_tel, tests.lignes(p_dit), '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', p_ajust) ->> 'total_millimes')::bigint;
  v_num := public.gestion_saisir_commande(tests.id('A'), 'cle-410-' || rpad(p_qui, 14, '0'), 'telephone', jsonb_build_object('nom', 'Amira', 'telephone', p_tel, 'email', 'amira@essai.tn'),
    tests.lignes(p_dit), '{"mode": "domicile", "ligne1": "Rue de Rome", "ville": "Tunis", "gouvernorat": "tunis"}', p_ajust, false, null, v_total) ->> 'numero';
  insert into n select p_qui, c.numero, c.id from public.commandes c where c.boutique_id = tests.id('A') and c.numero = v_num;
  update public.commande_lignes set created_at = now() - interval '10 days' where commande_id = (select id from n where qui = p_qui);
end $$;
create function tests.modifie(p_qui text, p_lignes jsonb, p_total bigint default null, p_ajust jsonb default null) returns jsonb language sql volatile as $$
  select public.gestion_modifier_commande(tests.id('A'), tests.n(p_qui), p_lignes, p_total is null, p_total, p_ajust) $$;
-- « vu 103000 8000 0 111000 | 1 Foulard 35000 jour, 1 Robe M 68000 convenu »
create function tests.dit(r jsonb) returns text language sql stable as $$
  select case when (r ->> 'ok')::boolean then concat_ws(' ', case when (r ->> 'enregistree')::boolean then 'fait' when (r ->> 'total_change')::boolean then 'relire' else 'vu' end,
      r ->> 'sous_total_millimes', r ->> 'frais_livraison_millimes', r ->> 'remise_millimes', r ->> 'total_millimes') || ' | '
      || (select string_agg(concat_ws(' ', l ->> 'quantite', l ->> 'produit', l ->> 'libelle', l ->> 'total_ligne_millimes', l ->> 'prix'), ', ' order by l ->> 'produit', l ->> 'libelle', l ->> 'prix') from jsonb_array_elements(r -> 'lignes') l)
    else r ->> 'raison' end $$;
create function tests.change(p_qui text, p_dit text, p_total bigint default null, p_ajust jsonb default null) returns text language sql volatile as $$
  select tests.dit(tests.modifie(p_qui, tests.lignes(p_dit), p_total, p_ajust)) $$;
create function tests.etat(p_qui text) returns text language sql stable security definer as $$
  select concat_ws(' ', sous_total_millimes, frais_livraison_millimes, remise_millimes, total_millimes) from public.commandes where id = (select id from n where qui = p_qui) $$;
create function tests.sommes_justes() returns boolean language sql stable security definer as $$
  select bool_and(c.sous_total_millimes = (select sum(l.total_ligne_millimes) from public.commande_lignes l where l.commande_id = c.id)
              and c.total_millimes = c.sous_total_millimes + c.frais_livraison_millimes - c.remise_millimes) from public.commandes c join n using (id) $$;
create function tests.historique(p_qui text) returns text language sql stable security definer as $$
  select commentaire from public.commande_evenements where commande_id = (select id from n where qui = p_qui) and statut_avant = statut_apres order by created_at desc, id desc limit 1 $$;

insert into public.produits (id, boutique_id, slug, nom_fr, publie) values
  (tests.nouvel_id('p_robe'), tests.id('A'), 'robe-410', 'Robe', true), (tests.nouvel_id('p_foulard'), tests.id('A'), 'foulard-410', 'Foulard', true),
  (tests.nouvel_id('p_pull'), tests.id('A'), 'pull-410', 'Pull', true), (tests.nouvel_id('p_bas'), tests.id('A'), 'bas-410', 'Bas', true);
insert into public.produit_options (boutique_id, produit_id, cle, label_fr) values (tests.id('A'), tests.id('p_robe'), 'taille', 'Taille');
insert into public.variantes (id, boutique_id, produit_id, sku, options, prix_millimes, stock) values
  (tests.nouvel_id('robe_s'), tests.id('A'), tests.id('p_robe'), 'ROB-S', '{"taille": "S"}', 68000, 50),
  (tests.nouvel_id('robe_m'), tests.id('A'), tests.id('p_robe'), 'ROB-M', '{"taille": "M"}', 68000, 50),
  (tests.nouvel_id('robe_xl'), tests.id('A'), tests.id('p_robe'), 'ROB-XL', '{"taille": "XL"}', 76000, 50),
  (tests.nouvel_id('foulard'), tests.id('A'), tests.id('p_foulard'), 'FOU', '{}', 35000, 50),
  (tests.nouvel_id('pull'), tests.id('A'), tests.id('p_pull'), 'PUL', '{}', 69500, 50),
  (tests.nouvel_id('bas'), tests.id('A'), tests.id('p_bas'), 'BAS', '{}', 10000, 90);
insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) values (tests.id('A'), tests.id('p_bas'), 3, 25000);
insert into public.reglages (boutique_id, cle, valeur) values
  (tests.id('A'), 'livraison.frais_fixes_millimes', '8000'), (tests.id('A'), 'livraison.mode_frais', '"fixe"'), (tests.id('A'), 'livraison.seuil_gratuite_millimes', '250000'),
  (tests.id('A'), 'commande.courriels_client', 'true')
  on conflict (boutique_id, cle) do update set valeur = excluded.valeur;
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'promotions') on conflict (boutique_id, module) do update set actif = true;
insert into public.codes_promo (id, boutique_id, code, type, valeur, minimum_millimes, une_fois_par_client) values
  (tests.nouvel_id('c_dix'), tests.id('A'), 'BIENVENUE', 'pourcentage', 10, 60000, false), (tests.nouvel_id('c_port'), tests.id('A'), 'PORTOFFERT', 'livraison', null, 0, false),
  (tests.nouvel_id('c_vingt'), tests.id('A'), 'VINGT', 'montant', 20000, 0, false);
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.connecte('proprio_a');
select public.gestion_enregistrer_lot(tests.id('A'), null, 'Tenue', null, array[tests.id('p_robe'), tests.id('p_foulard')], 90000);
select tests.vend('amira', 'robe_s 1');
select tests.vend('hichem', 'pull 1', '{}', '20777001');
select tests.vend('lina', 'robe_m 2 pull 1', '{}', '20777002');
select tests.vend('bas3', 'bas 3', '{}', '20777003');
select tests.vend('bas4', 'bas 4', '{}', '20777004');
select tests.vend('tenue', 'robe_s 1 foulard 1', '{}', '20777005');
select tests.vend('grande', 'robe_s 3', '{}', '20777006');
select tests.vend('dix', 'robe_s 1 pull 1', '{"code": "BIENVENUE"}', '20777007');
select tests.vend('port', 'robe_s 1', '{"code": "PORTOFFERT"}', '20777008');
select tests.vend('vingt', 'robe_s 1', '{"code": "VINGT"}', '20777009');
select is((select string_agg(qui || ' ' || tests.etat(qui), ' | ' order by qui) from n),
  'amira 68000 8000 0 76000 | bas3 25000 8000 0 33000 | bas4 33333 8000 0 41333 | dix 137500 8000 13750 131750 | grande 204000 8000 0 212000 | hichem 69500 8000 0 77500 | lina 205500 8000 0 213500 | port 68000 8000 8000 68000 | tenue 90000 8000 0 98000 | vingt 68000 8000 20000 56000',
  'dix commandes, au prix de ce jour-là');

-- La promotion finit ; le pull baisse.
reset role;
update public.variantes set prix_millimes = case id when tests.id('robe_xl') then 95000 else 85000 end where produit_id = tests.id('p_robe');
update public.variantes set prix_millimes = 52000 where id = tests.id('pull');
select tests.connecte('confirm_a');

-- ---------------------------------------------------------------------
-- Le constat : un foulard en plus, S en M, deux pulls
-- ---------------------------------------------------------------------
select is(tests.change('hichem', 'pull 1 foulard 1'), 'vu 104500 8000 0 112500 | 1 Foulard 35000 jour, 1 Pull 69500 convenu', 'un foulard ajouté au prix du jour, le pull au prix convenu');
select is(tests.change('amira', 'robe_m 1'), 'vu 68000 8000 0 76000 | 1 Robe M 68000 convenu', 'S en M : le même prix, celui convenu');
select is(tests.change('amira', 'robe_xl 1'), 'vu 78000 8000 0 86000 | 1 Robe XL 78000 convenu', 'S en XL, qui vaut 10 de plus aujourd''hui : le prix convenu et ces 10');
select is(tests.change('hichem', 'pull 2'), 'vu 139000 8000 0 147000 | 2 Pull 139000 convenu', 'deux pulls : au prix convenu, on ne baisse rien sans le dire');
select is(tests.change('hichem', 'pull 2 jour'), 'vu 104000 8000 0 112000 | 2 Pull 104000 jour', 'le prix du jour, plus bas, donné d''un geste : pour les deux');
select is(tests.change('hichem', 'pull 1 jour'), 'vu 52000 8000 0 60000 | 1 Pull 52000 jour', 'même sans rien changer d''autre');
select is(tests.change('amira', 'robe_s 2'), 'vu 136000 8000 0 144000 | 2 Robe S 136000 convenu', 'une robe de plus, voulue par la boutique : au prix convenu');
select is(tests.change('amira', 'robe_s 2 jour'), 'vu 153000 8000 0 161000 | 1 Robe S 68000 convenu, 1 Robe S 85000 jour', 'ou au prix du jour : la première, elle, ne monte pas');
select is(tests.change('amira', 'robe_s 1 jour'), 'vu 68000 8000 0 76000 | 1 Robe S 68000 convenu', 'un prix du jour plus haut ne se donne pas à ce qui est commandé');
select is(tests.change('amira', 'robe_s 1 robe_m 1'), 'vu 153000 8000 0 161000 | 1 Robe M 85000 jour, 1 Robe S 68000 convenu', 'une autre taille en plus : un article ajouté, au prix du jour');
select is(tests.change('lina', 'robe_m 1 pull 1'), 'vu 137500 8000 0 145500 | 1 Pull 69500 convenu, 1 Robe M 68000 convenu', 'une robe en moins : le reste au prix convenu');
select is((select tests.modifie('amira', tests.lignes('robe_xl 1')) #> '{choix,0}') - '{n,convenu_le}'::text[],
  '{"genre": "version", "quantite": 1, "en_plus": 0, "prix": "convenu", "convenu_millimes": 78000, "jour_millimes": 78000, "ecart_millimes": 10000}'::jsonb, 'l''écran reçoit les deux prix de la ligne, et l''écart entre les deux versions');
select is((select (tests.modifie('hichem', tests.lignes('pull 1 foulard 1')) #>> '{choix,0,convenu_le}')::timestamptz), now() - interval '10 days', 'et le jour où le prix a été convenu');
select is((select concat_ws(' ', x ->> 'convenu_millimes', x ->> 'jour_millimes') from (select tests.modifie('hichem', tests.lignes('pull 1 foulard 1')) #> '{choix,0}' as x) y), '69500 52000', 'le prix du jour, plus bas, est là pour être proposé');

-- ---------------------------------------------------------------------
-- Enregistré : la date suit, l'historique le dit, le stock est juste
-- ---------------------------------------------------------------------
reset role;
update public.lots set actif = false;
select tests.connecte('confirm_a');
select is(tests.change('amira', 'robe_m 1 foulard 1', 111000), 'fait 103000 8000 0 111000 | 1 Foulard 35000 jour, 1 Robe M 68000 convenu', 'le compte de Nadia : 68 + 35 + 8 = 111');
select is(tests.etat('amira'), '103000 8000 0 111000', 'la commande le porte');
reset role;
select is((select string_agg(produit_nom || ' ' || (created_at < now()), ' | ' order by produit_nom) from public.commande_lignes where commande_id = (select id from n where qui = 'amira')), 'Foulard false | Robe true', 'la robe garde le jour de son prix, le foulard porte celui d''aujourd''hui');
select is((select string_agg(stock::text, ' ' order by sku) from public.variantes where id in (tests.id('robe_s'), tests.id('robe_m'), tests.id('foulard'))), '48 47 43', 'la S revenue, la M et le foulard partis');
select tests.connecte('confirm_a');
select is(tests.change('hichem', 'pull 1 jour', 60000), 'fait 52000 8000 0 60000 | 1 Pull 52000 jour', 'le prix du jour enregistré');
select is(tests.historique('hichem'), 'Modifiée : 1 × Pull à 69,500 TND → 1 × Pull à 52,000 TND', 'les mêmes articles à un autre prix : ce sont les prix que l''historique et le client relisent');
select is(tests.change('lina', 'robe_m 3 jour pull 1'), 'vu 290500 0 0 290500 | 1 Pull 69500 convenu, 2 Robe M 136000 convenu, 1 Robe M 85000 jour', 'une troisième au prix du jour ; la livraison devient offerte au-dessus du seuil');
select is(tests.change('lina', 'robe_m 3 jour pull 1', 290500), 'fait 290500 0 0 290500 | 1 Pull 69500 convenu, 2 Robe M 136000 convenu, 1 Robe M 85000 jour', 'enregistré : deux lignes, chacune à son prix');
select is(tests.historique('lina'), 'Modifiée : 1 × Pull, 2 × Robe (M) → 1 × Pull, 3 × Robe (M)', 'l''historique compte trois robes');

-- Une ligne dite par son numéro : c'est elle qui change, pas sa voisine.
create temp table lue as select l from jsonb_array_elements(public.gestion_commande_modifiable(tests.id('A'), tests.n('lina')) -> 'lignes') l;
grant all on lue to authenticated;
select is((select string_agg(concat_ws(' ', l ->> 'quantite', l ->> 'produit', l ->> 'total_ligne_millimes', l ->> 'jour_millimes'), ' | ' order by l ->> 'produit', l ->> 'quantite' desc) from lue), '1 Pull 69500 52000 | 2 Robe 136000 170000 | 1 Robe 85000 85000', 'l''écran relit chaque ligne à son prix, et ce qu''elle vaudrait aujourd''hui');
select is(tests.dit(tests.modifie('lina', (select jsonb_agg(jsonb_build_object('ligne_id', l -> 'ligne_id', 'variante_id', l -> 'variante_id', 'quantite', l -> 'quantite')) from lue where l ->> 'total_ligne_millimes' <> '85000'))),
  'vu 205500 0 0 205500 | 1 Pull 69500 convenu, 2 Robe M 136000 convenu', 'la robe à 85 retirée : il reste les deux à 68');
select is(tests.dit(tests.modifie('lina', (select jsonb_agg(jsonb_build_object('ligne_id', l -> 'ligne_id', 'variante_id', l -> 'variante_id', 'quantite', 1)) from lue where l ->> 'produit' = 'Robe'))),
  'vu 153000 0 0 153000 | 1 Robe M 68000 convenu, 1 Robe M 85000 jour', 'une de chaque : 68 et 85');
select is(tests.modifie('lina', jsonb_build_array(jsonb_build_object('ligne_id', gen_random_uuid(), 'variante_id', tests.id('robe_m'), 'quantite', 1))) ->> 'raison', 'change', 'une ligne qui n''est plus là : un collègue l''a changée, on relit d''abord');
select is(tests.modifie('lina', (select jsonb_agg(jsonb_build_object('ligne_id', l -> 'ligne_id', 'variante_id', l -> 'variante_id', 'quantite', 1)) from (select l from lue limit 1) x cross join generate_series(1, 2))) ->> 'raison', 'change', 'ni deux fois la même');

-- ---------------------------------------------------------------------
-- Le prix par quantité : trois bas pour 25, 10 pièce
-- ---------------------------------------------------------------------
select is(tests.change('bas3', 'bas 3 foulard 1'), 'vu 60000 8000 0 68000 | 3 Bas 25000 convenu, 1 Foulard 35000 jour', 'les trois bas gardent leur prix par trois');
select is(tests.change('bas4', 'bas 5'), 'vu 41667 8000 0 49667 | 5 Bas 41667 convenu', 'cinq : le même prix que la vitrine, au millime');
select is(tests.change('bas3', 'bas 2'), 'vu 20000 8000 0 28000 | 2 Bas 20000 convenu', 'deux : plus de prix par trois');
reset role;
update public.variantes set prix_millimes = 14000 where id = tests.id('bas');
select tests.connecte('confirm_a');
select is(tests.change('bas3', 'bas 2'), 'vu 20000 8000 0 28000 | 2 Bas 20000 convenu', 'le bas passé à 14 : deux restent à 10, leur prix du jour de la commande');
select is(tests.change('bas3', 'bas 6'), 'vu 50000 8000 0 58000 | 6 Bas 50000 convenu', 'six : deux fois le prix par trois');
reset role;
update public.prix_quantite set prix_millimes = 36000 where produit_id = tests.id('p_bas');
select tests.connecte('confirm_a');
select is(tests.change('bas3', 'bas 3 foulard 1'), 'vu 60000 8000 0 68000 | 3 Bas 25000 convenu, 1 Foulard 35000 jour', 'le prix par trois a monté : ce qui est commandé n''a pas bougé');
select is(tests.change('bas4', 'bas 4 foulard 1'), 'vu 68333 8000 0 76333 | 4 Bas 33333 convenu, 1 Foulard 35000 jour', 'même quand il ne tombe pas juste');
reset role;
delete from public.prix_quantite where produit_id = tests.id('p_bas');
insert into public.prix_quantite (boutique_id, produit_id, quantite, prix_millimes) values (tests.id('A'), tests.id('p_pull'), 2, 90000);
select tests.connecte('confirm_a');
select is(tests.change('lina', 'robe_m 3 pull 2'), 'vu 311000 0 0 311000 | 2 Pull 90000 convenu, 2 Robe M 136000 convenu, 1 Robe M 85000 jour', 'un prix par deux arrivé depuis : la quantité change, il s''applique');
select is(tests.change('lina', 'robe_m 3 pull 1'), 'vu 290500 0 0 290500 | 1 Pull 69500 convenu, 2 Robe M 136000 convenu, 1 Robe M 85000 jour', 'rien ne change : rien ne bouge');

-- ---------------------------------------------------------------------
-- Le pack « Tenue » : une robe et un foulard, 90
-- ---------------------------------------------------------------------
select is(tests.change('tenue', 'robe_s 1 foulard 1 pull 1'), 'vu 142000 8000 0 150000 | 1 Foulard 30583 convenu, 1 Pull 52000 jour, 1 Robe S 59417 convenu', 'le pack coupé depuis : ses 90 restent convenus');
select is(tests.change('tenue', 'robe_s 1 jour foulard 1 jour'), 'vu 90000 8000 0 98000 | 1 Foulard 30583 convenu, 1 Robe S 59417 convenu', 'le prix du jour demandé, et il est plus haut que dans le pack : rien ne monte');
select is(tests.change('tenue', 'robe_m 1 foulard 1'), 'vu 90000 8000 0 98000 | 1 Foulard 30583 convenu, 1 Robe M 59417 convenu', 'même en changeant de taille');
reset role;
update public.variantes set prix_millimes = 50000 where id = tests.id('robe_s');
select tests.connecte('confirm_a');
select is(tests.change('tenue', 'robe_s 1 jour foulard 1'), 'vu 80583 8000 0 88583 | 1 Foulard 30583 convenu, 1 Robe S 50000 jour', 'la robe tombée à 50 : le foulard garde ce que le pack lui avait ôté');
reset role;
update public.variantes set prix_millimes = 64000 where id = tests.id('robe_s');
select tests.connecte('confirm_a');
select is(tests.change('tenue', 'robe_s 1 jour foulard 1'), 'vu 90000 8000 0 98000 | 1 Foulard 30583 convenu, 1 Robe S 59417 convenu', 'à 64, moins que ses 68 mais plus que dans le pack : son prix convenu');
reset role;
update public.variantes set prix_millimes = 85000 where id = tests.id('robe_s');
select tests.connecte('confirm_a');
select is(tests.change('tenue', 'robe_s 1'), 'vu 68000 8000 0 76000 | 1 Robe S 68000 convenu', 'le foulard retiré : plus de pack, la robe à son prix de ce jour-là');
reset role;
update public.lots set actif = true;
select tests.connecte('confirm_a');
select is(tests.change('tenue', 'robe_s 1 foulard 1 pull 1'), 'vu 142000 8000 0 150000 | 1 Foulard 30583 convenu, 1 Pull 52000 jour, 1 Robe S 59417 convenu', 'le pack rallumé : pareil');
select is(tests.change('tenue', 'robe_s 2 foulard 2'), 'vu 180000 8000 0 188000 | 2 Foulard 61166 convenu, 2 Robe S 118834 convenu', 'deux tenues : deux fois 90');
select is((tests.modifie('grande', tests.lignes('robe_s 3 foulard 1')) ->> 'sous_total_millimes')::bigint, 226000::bigint, 'un foulard de plus fait un pack avec une des robes commandées : 2 × 68 + 90');

-- ---------------------------------------------------------------------
-- Les frais convenus, et le code promo recompté
-- ---------------------------------------------------------------------
reset role;
update public.lots set actif = false;
delete from public.prix_quantite;
update public.reglages set valeur = '9000' where boutique_id = tests.id('A') and cle = 'livraison.frais_fixes_millimes';
select tests.connecte('confirm_a');
select is(tests.change('grande', 'robe_s 2'), 'vu 136000 8000 0 144000 | 2 Robe S 136000 convenu', 'la livraison passée à 9 : la sienne reste à 8');
select is(tests.change('grande', 'robe_s 4'), 'vu 272000 0 0 272000 | 4 Robe S 272000 convenu', 'au-dessus du seuil : offerte');
select is(tests.change('dix', 'robe_s 1 pull 1 foulard 1'), 'vu 172500 8000 17250 163250 | 1 Foulard 35000 jour, 1 Pull 69500 convenu, 1 Robe S 68000 convenu', 'BIENVENUE se recompte : 10 % du nouveau total des articles');
select is(tests.change('dix', 'robe_s 1'), 'vu 68000 8000 6800 69200 | 1 Robe S 68000 convenu', 'ou de ce qui reste');
select is(tests.change('port', 'robe_s 1 foulard 1'), 'vu 103000 8000 8000 103000 | 1 Foulard 35000 jour, 1 Robe S 68000 convenu', 'PORTOFFERT couvre toujours la livraison');
select is(tests.change('vingt', 'foulard 1'), 'vu 35000 8000 20000 23000 | 1 Foulard 35000 jour', 'VINGT : 20 de moins, quel que soit l''article');
reset role;
update public.codes_promo set fin = now() - interval '1 day' where id = tests.id('c_dix');
update public.codes_promo set valeur = 50000 where id = tests.id('c_vingt');
select tests.connecte('confirm_a');
select is(tests.change('dix', 'robe_s 1 pull 1 foulard 1', 163250), 'fait 172500 8000 17250 163250 | 1 Foulard 35000 jour, 1 Pull 69500 convenu, 1 Robe S 68000 convenu', 'le code a expiré depuis : elle le garde');
select is(tests.change('vingt', 'robe_s 1 pull 1'), 'vu 120000 8000 20000 108000 | 1 Pull 52000 jour, 1 Robe S 68000 convenu', 'il vaut 50 aujourd''hui : les 20 convenus');
select is(tests.modifie('dix', tests.lignes('foulard 1')) -> 'code_perdu', '{"code": "BIENVENUE", "minimum_millimes": 60000}'::jsonb, 'sous son minimum d''achat, le code ne s''applique plus, et l''écran le dit');
select is(tests.change('dix', 'foulard 1', 43000), 'fait 35000 8000 0 43000 | 1 Foulard 35000 jour', 'le total sans lui');
reset role;
select ok((select code_promo_id is null and code_promo is null from public.commandes where id = (select id from n where qui = 'dix')), 'il redevient libre');
select matches(tests.historique('dix'), 'sans le code BIENVENUE, qui demande 60,000 TND d''articles$', 'l''historique le dit');
select tests.connecte('proprio_a');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('vingt')) - 'lignes', '{"ok": true, "code": {"code": "VINGT", "avoir": false, "livraison": false}, "ajustements": {"remise_millimes": null, "livraison_offerte": false}}'::jsonb, 'l''écran : pas de remise à la main sur un code, la livraison oui');
select is(tests.change('vingt', 'robe_s 1', 48000, '{"livraison_offerte": true}'), 'fait 68000 0 20000 48000 | 1 Robe S 68000 convenu', 'la livraison offerte sur une commande passée avec un code (N099, la suite)');
select is(tests.change('vingt', 'robe_s 1', null, '{"remise_millimes": "30000"}'), 'code_remise', 'une seule remise par commande');
select is(public.gestion_commande_modifiable(tests.id('A'), tests.n('port')) #>> '{ajustements,livraison_offerte}', null, 'un code qui offre la livraison : rien à offrir de plus');

-- ---------------------------------------------------------------------
-- L'adresse : les frais convenus, et le code « livraison offerte »
-- ---------------------------------------------------------------------
select is((select (public.gestion_modifier_livraison(tests.id('A'), tests.n('grande'), '{"ligne1": "Rue de Paris", "ville": "Tunis", "gouvernorat": "tunis"}') ->> 'total_millimes')::bigint), 212000::bigint, 'une autre rue du même gouvernorat : la livraison reste à 8');
select is((select (public.gestion_modifier_livraison(tests.id('A'), tests.n('grande'), '{"ligne1": "Rue de Paris", "ville": "Sfax", "gouvernorat": "sfax"}') ->> 'total_millimes')::bigint), 213000::bigint, 'un autre gouvernorat : son tarif d''aujourd''hui');
select is((select (public.gestion_modifier_livraison(tests.id('A'), tests.n('port'), '{"ligne1": "Rue de Paris", "ville": "Sfax", "gouvernorat": "sfax"}', false, 68000) ->> 'enregistree')::boolean), true, 'livraison offerte par un code : ailleurs aussi, on ne paie que la robe');
select is(tests.etat('port'), '68000 9000 9000 68000', 'les frais et la remise suivent ensemble');
reset role;
update public.reglages set valeur = '8000' where boutique_id = tests.id('A') and cle = 'livraison.frais_fixes_millimes';
update public.commandes set jeton_suivi_hash = sha256(convert_to('jeton-410', 'UTF8')) where id = (select id from n where qui = 'port');
select is((select (private.corrige_commande(c, '{"nom": "Amira", "ligne1": "Rue Un", "ville": "Tunis", "gouvernorat": "tunis"}', false, 68000) ->> 'enregistree')::boolean from public.commandes c where c.id = (select id from n where qui = 'port')), true, 'la cliente corrige son adresse elle-même');
select is(tests.etat('port'), '68000 8000 8000 68000', 'toujours 68 : ni plus, ni moins que sa robe');
select is((select private.corrige_commande(c, jsonb_build_object('nom', 'Amira B', 'lignes', tests.lignes('robe_s 5')), false, 68000) ->> 'ok' from public.commandes c where c.id = (select id from n where qui = 'port')), 'true', 'une cliente ne change pas ses quantités : des lignes envoyées avec son adresse ne sont pas lues');
select is((select sum(quantite)::integer from public.commande_lignes where commande_id = (select id from n where qui = 'port')), 1, 'une robe, toujours');
select ok(tests.sommes_justes(), 'partout : le sous-total est la somme des lignes, le total tombe juste');

-- ---------------------------------------------------------------------
-- Un professionnel : son prix d'alors, son prix d'aujourd'hui
-- ---------------------------------------------------------------------
insert into plateforme.modules_actifs (boutique_id, module) values (tests.id('A'), 'comptes_pro') on conflict (boutique_id, module) do update set actif = true;
insert into public.comptes_pro (boutique_id, client_id, raison_sociale, statut)
  select tests.id('A'), c.client_id, 'Bâtiplus', 'valide' from public.commandes c where c.id = (select id from n where qui = 'grande');
insert into public.prix_pro (boutique_id, variante_id, prix_millimes) values (tests.id('A'), tests.id('robe_s'), 60000), (tests.id('A'), tests.id('foulard'), 30000);
select tests.connecte('confirm_a');
select is(tests.change('grande', 'robe_s 3 foulard 1'), 'vu 234000 8000 0 242000 | 1 Foulard 30000 jour, 3 Robe S 204000 convenu', 'devenu client pro : le foulard à son prix pro, les robes au prix convenu');
select is(tests.change('grande', 'robe_s 3 jour'), 'vu 180000 8000 0 188000 | 3 Robe S 180000 jour', 'et son prix pro d''aujourd''hui, si on le lui donne');

select * from finish();
rollback;
