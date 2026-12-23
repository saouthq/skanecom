-- =====================================================================
-- 254 · Ce que la boutique promet, elle seule l'écrit
--       (…_delai_ailleurs, …_promesses_de_la_boutique)
-- =====================================================================
begin;
\ir outils.psql

select plan(38);

create function tests.regle(p_cle text, p_valeur jsonb) returns text language plpgsql as $$
declare v_indice text;
begin
  return public.gestion_enregistrer_reglages(tests.id('A'), jsonb_build_object(p_cle, p_valeur))::text;
exception when check_violation or insufficient_privilege then
  get stacked diagnostics v_indice = pg_exception_hint;
  return 'refus:' || v_indice;
end $$;
create function tests.zone_de(p_gouvernorat text) returns jsonb language sql as $$
  select private.chiffre_sans_lots(tests.id('A'), jsonb_build_array(jsonb_build_object('variante_id', tests.id('variante_a'), 'quantite', 1)), p_gouvernorat, false) -> 'zone';
$$;
create function tests.cadre(p_slug text) returns jsonb language sql as $$ select public.boutique_publique(p_slug) $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Le délai de « partout ailleurs »
-- ---------------------------------------------------------------------
reset role;
delete from public.zones_livraison where boutique_id = tests.id('A');
insert into public.zones_livraison (boutique_id, nom_fr, frais_millimes, delai_jours_min, delai_jours_max, position)
values (tests.id('A'), 'Sahel', 5000, 1, 2, 1), (tests.id('A'), 'Sud', 9000, null, null, 2), (tests.id('A'), 'Vide', 9000, 1, 9, 3);
insert into public.zones_gouvernorats (boutique_id, gouvernorat_code, zone_id)
select tests.id('A'), g.code, (select z.id from public.zones_livraison z where z.boutique_id = tests.id('A')
                                 and z.nom_fr = case when g.nom_fr in ('Sousse', 'Monastir', 'Mahdia') then 'Sahel' else 'Sud' end)
  from public.gouvernorats g where g.nom_fr in ('Sousse', 'Monastir', 'Mahdia', 'Tozeur');
create function tests.code_de(p_nom text) returns text language sql security definer as $$ select code from public.gouvernorats where nom_fr = p_nom $$;
grant execute on function tests.code_de(text) to anon, authenticated, service_role;

select is(tests.zone_de(tests.code_de('Tunis')), 'null'::jsonb, 'rien de réglé, hors de toute zone : aucun délai');
select is(tests.zone_de(tests.code_de('Tozeur')) ->> 'delai_jours_max', null, 'une zone sans délai : aucun délai');

select tests.connecte('proprio_a');
select is(tests.regle('livraison.delai_ailleurs', '"2-4"'), '1', 'le propriétaire règle « de 2 à 4 jours »');
select is(tests.regle('livraison.delai_ailleurs', '"4-2"'), 'refus:delai', 'le plus long avant le plus court : refusé');
select is(tests.regle('livraison.delai_ailleurs', '"2-90"'), 'refus:delai', 'au-delà de 60 jours : refusé');
select is(tests.regle('livraison.delai_ailleurs', '"vite"'), 'refus:delai', 'autre chose que deux nombres : refusé');
select tests.connecte('prepa_a');
select is(tests.regle('livraison.delai_ailleurs', '"1-1"'), 'refus:role', 'un préparateur ne le règle pas');

reset role;
select is(tests.zone_de(tests.code_de('Tunis')), '{"nom_fr": null, "nom_ar": null, "delai_jours_min": 2, "delai_jours_max": 4}'::jsonb, 'hors de toute zone : le délai de partout ailleurs');
select is(tests.zone_de(tests.code_de('Tozeur')) - 'nom_ar', '{"nom_fr": "Sud", "delai_jours_min": 2, "delai_jours_max": 4}'::jsonb, 'une zone sans délai le prend aussi');
select is(tests.zone_de(tests.code_de('Sousse')) - 'nom_ar', '{"nom_fr": "Sahel", "delai_jours_min": 1, "delai_jours_max": 2}'::jsonb, 'une zone qui a son délai garde le sien');
select ok(not has_function_privilege('authenticated', 'private.delai_ailleurs(uuid)', 'execute'), 'la lecture interne n''est pas ouverte aux comptes');

select tests.anonyme();
select is(tests.cadre('essai-a') #> '{zones,0,gouvernorats}', '["Sousse", "Monastir", "Mahdia"]'::jsonb, 'la vitrine sait pour qui vaut le délai du Sahel');
select is(tests.cadre('essai-a') #> '{zones,2,gouvernorats}', '[]'::jsonb, 'et qu''une zone est vide');
select is(tests.cadre('essai-a') -> 'hors_zone', 'true'::jsonb, 'des gouvernorats restent hors zone');
select is(tests.cadre('essai-a') #>> '{configuration,reglages,livraison.delai_ailleurs}', '2-4', 'le délai de partout ailleurs est public');

-- ---------------------------------------------------------------------
-- 2. Échanges et retours
-- ---------------------------------------------------------------------
select is(tests.cadre('essai-a') #> '{configuration,reglages,legal.echanges}', 'null'::jsonb, 'pas encore écrit : la vitrine le sait (le texte de l''apparence sert)');
select tests.connecte('proprio_a');
select is(tests.regle('legal.echanges', '"Échange sous 3 jours, vêtement non porté."'), '1', 'la boutique écrit le sien');
select is(tests.regle('legal.echanges', to_jsonb(repeat('a', 401))), 'refus:limite', '400 caractères au plus');
select is(tests.regle('legal.echanges', to_jsonb(repeat('a', 400))), '1', '400 : pris');
select is(tests.regle('legal.echanges', '""'), '1', 'puis l''efface');
select tests.anonyme();
select is(tests.cadre('essai-a') #> '{configuration,reglages,legal.echanges}', '""'::jsonb, 'effacé n''est pas « pas encore écrit » : rien n''est promis');

reset role;
select is((select count(*)::integer from plateforme.metiers where definition #> '{textes,politique_retour_fr}' is not null), 0, 'aucun métier ne pose plus de promesse');
select is((select count(*)::integer from plateforme.metiers where coalesce(definition ->> 'exemple_echanges', '') <> ''), 8, 'chacun garde son exemple');

select tests.service();
select public.console_creer_boutique(tests.id('admin_plateforme'), 'essai-robes', 'Essai Robes', 'essai-robes.test');
select public.console_appliquer_metier(tests.id('admin_plateforme'), (select id from plateforme.boutiques where slug = 'essai-robes'), 'mode');
reset role;
insert into plateforme.membres (boutique_id, user_id, role) select id, tests.id('proprio_a'), 'proprietaire' from plateforme.boutiques where slug = 'essai-robes';
create function tests.neuve() returns uuid language sql security definer as $$ select id from plateforme.boutiques where slug = 'essai-robes' $$;
grant execute on function tests.neuve() to authenticated;
select is((select textes ->> 'politique_retour_fr' from public.themes where boutique_id = tests.neuve()), null, 'une boutique neuve ne promet rien');
select tests.connecte('proprio_a');
select is(public.gestion_reglages(tests.neuve()) ->> 'exemple_echanges', 'Échange possible sous 14 jours, article non porté et étiqueté.', 'ses réglages montrent l''exemple de son métier');
select is(public.gestion_reglages(tests.id('A')) -> 'exemple_echanges', 'null'::jsonb, 'une boutique sans préréglage : aucun exemple');

-- Une boutique en préparation écrit ses pages : ses réglages y comptent déjà, sans que la vitrine les donne.
select public.gestion_enregistrer_reglages(tests.neuve(), '{"legal.echanges": "Échange sous 3 jours."}');
select is(public.gestion_cadre(tests.neuve()) #>> '{configuration,reglages,legal.echanges}', 'Échange sous 3 jours.', 'en préparation, le backoffice lit ses réglages');
select tests.anonyme();
select is(public.configuration_publique(tests.neuve()), null, 'la vitrine, elle, n''en donne rien avant l''ouverture');
select throws_ok(format('select private.configuration_boutique(%L)', tests.id('A')), '42501', null, 'la lecture sans condition reste interne');

-- ---------------------------------------------------------------------
-- 3. L'adresse du siège n'est pas un magasin
-- ---------------------------------------------------------------------
reset role;
select is(private.reglage(tests.neuve(), 'contact.adresse_visite'), 'false'::jsonb, 'une boutique créée par la console part éteinte');
select tests.anonyme();
select is(tests.cadre('essai-a') #> '{configuration,reglages,contact.adresse_visite}', 'true'::jsonb, 'une boutique existante garde sa page Contact');
select tests.connecte('proprio_a');
select is(tests.regle('contact.adresse_visite', 'false'), '1', 'son propriétaire peut l''éteindre');

-- ---------------------------------------------------------------------
-- 4. Une copie ne reprend pas la promesse ; les textes légaux sont datés
-- ---------------------------------------------------------------------
reset role;
insert into public.themes (boutique_id, code, textes) values (tests.id('A'), 'editorial', '{"politique_retour_fr": "Sous 30 jours", "resume_fr": "Un résumé"}')
on conflict (boutique_id) do update set textes = excluded.textes;
select tests.service();
select public.console_creer_boutique(tests.id('admin_plateforme'), 'essai-copie', 'Essai Copie', 'essai-copie.test');
select public.console_cloner_configuration(tests.id('admin_plateforme'), tests.id('A'), (select id from plateforme.boutiques where slug = 'essai-copie'));
reset role;
select is((select t.textes from public.themes t join plateforme.boutiques b on b.id = t.boutique_id where b.slug = 'essai-copie'), '{"resume_fr": "Un résumé"}'::jsonb, 'la copie reprend le résumé, pas la promesse');

update plateforme.boutiques set created_at = '2026-01-05' where id = tests.id('A');
alter table public.reglages disable trigger user;
alter table public.zones_livraison disable trigger user;
update public.reglages set updated_at = '2026-02-01' where boutique_id = tests.id('A');
update public.zones_livraison set updated_at = '2026-02-01' where boutique_id = tests.id('A');
select is(tests.cadre('essai-a') ->> 'textes_legaux_le', private.modele_legal(), 'rien changé depuis : la date du modèle');
update public.reglages set updated_at = '2026-11-20 23:30+00' where boutique_id = tests.id('A') and cle = 'legal.echanges';
select is(tests.cadre('essai-a') ->> 'textes_legaux_le', '2026-11-21', 'un réglage qui les compose, changé après : son jour, à Tunis');
update public.reglages set updated_at = '2026-12-01' where boutique_id = tests.id('A') and cle = 'contact.adresse_visite';
select is(tests.cadre('essai-a') ->> 'textes_legaux_le', '2026-11-21', 'un réglage qui n''y est pas ne les date pas');
update public.zones_livraison set updated_at = '2026-12-02' where boutique_id = tests.id('A') and nom_fr = 'Sud';
select is(tests.cadre('essai-a') ->> 'textes_legaux_le', '2026-12-02', 'le tableau des frais non plus ne ment pas sur sa date');
update plateforme.boutiques set created_at = '2026-12-10' where id = tests.id('A');
select is(tests.cadre('essai-a') ->> 'textes_legaux_le', '2026-12-10', 'une boutique née après : son premier jour');

select * from finish();
rollback;
