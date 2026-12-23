-- =====================================================================
-- 317 · Une boutique qu'on ne peut pas joindre (…_joindre_la_boutique ;
--       bêta, Hajer H001)
-- =====================================================================
begin;
\ir outils.psql

select plan(12);

create function tests.joindre(p_cle text, p_valeur jsonb) returns boolean language plpgsql as $$
begin
  delete from public.reglages where boutique_id = tests.id('A') and cle in ('contact.telephone', 'contact.whatsapp', 'legal.email', 'vitrine.formulaire_contact');
  if p_cle is not null then
    insert into public.reglages (boutique_id, cle, valeur) values (tests.id('A'), p_cle, p_valeur);
  end if;
  return private.joignable(tests.id('A'));
end;
$$;
create function tests.console() returns text language sql as $$
  select e #>> '{detail,joignable}' from jsonb_array_elements(public.console_mise_en_place(tests.id('A')) -> 'etapes') e where e ->> 'cle' = 'branchements' $$;

select is(tests.joindre(null, null), false, 'rien de réglé : personne ne peut la joindre');
select is(tests.console(), 'false', 'la console le lit');
select tests.connecte('proprio_a');
select is(public.gestion_aujourdhui(tests.id('A')) ->> 'joignable', 'false', 'sa boutique aussi, dès « Aujourd''hui »');
reset role;
select is(tests.joindre('contact.telephone', '"   "'), false, 'un numéro vide n''en est pas un');
select is(tests.joindre('contact.telephone', '"21671234567"'), true, 'un téléphone suffit');
select is(tests.console(), 'true', 'la console le lit');
select tests.connecte('proprio_a');
select is(public.gestion_aujourdhui(tests.id('A')) ->> 'joignable', 'true', 'sa boutique aussi');
reset role;
select is(tests.joindre('contact.whatsapp', '"21620123456"'), true, 'un WhatsApp aussi');
select is(tests.joindre('legal.email', '"bonjour@exemple.tn"'), true, 'un e-mail aussi');
select is(tests.joindre('vitrine.formulaire_contact', 'true'), true, 'le formulaire de contact aussi');
select is(tests.joindre('vitrine.formulaire_contact', 'false'), false, 'éteint, non');
select ok(not has_function_privilege('anon', 'private.joignable(uuid)', 'execute'), 'une fonction privée');

select * from finish();
rollback;
