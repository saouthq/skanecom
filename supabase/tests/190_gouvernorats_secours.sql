-- =====================================================================
-- 190 · La liste de secours des gouvernorats (application/src/lib/gouvernorats.ts)
--       dit la même chose que la base : mêmes codes, mêmes noms, même ordre.
--       Un gouvernorat ajouté ou renommé en base doit l'être aussi là-bas.
-- =====================================================================
begin;
\ir outils.psql

select plan(2);

select is((select count(*)::int from public.gouvernorats), 24, 'vingt-quatre gouvernorats');
select is(
  (select string_agg(code || '=' || nom_fr, ', ' order by position) from public.gouvernorats),
  'tunis=Tunis, ariana=Ariana, ben-arous=Ben Arous, manouba=Manouba, bizerte=Bizerte, nabeul=Nabeul, zaghouan=Zaghouan, beja=Béja, jendouba=Jendouba, kef=Le Kef, siliana=Siliana, sousse=Sousse, monastir=Monastir, mahdia=Mahdia, sfax=Sfax, kairouan=Kairouan, kasserine=Kasserine, sidi-bouzid=Sidi Bouzid, gabes=Gabès, medenine=Médenine, tataouine=Tataouine, gafsa=Gafsa, tozeur=Tozeur, kebili=Kébili',
  'la liste de secours de la vitrine est celle de la base');

select * from finish();
rollback;
