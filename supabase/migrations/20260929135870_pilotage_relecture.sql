-- =====================================================================
-- Pilotage, relu : ce que la boutique lit d'un envoi fait par SkanEcom,
-- et une facture qui part sans TVA
--
--   1. Photos en lot (console N104). La boutique voit désormais ses
--      envois de photos, y compris ceux que SkanEcom a rangés pour elle.
--      Elle y lisait le nom, ou l'adresse e-mail, de la personne de
--      SkanEcom. Partout ailleurs (journal, import), elle lit
--      « SkanEcom ». La console, elle, garde le nom.
--   2. « Facturez-vous la TVA ? » (console N100). Un article qui porte un
--      taux vaut réponse. Une commande dont aucun article n'en porte, dans
--      une boutique qui facture la TVA sur les autres, affichait donc
--      « votre boutique n'en facture pas ». La carte sait maintenant que
--      d'autres articles ont un taux, et demande de vérifier.
--   3. Le seuil de retard (console N095) se lit une fois par boutique de
--      l'accueil : en plpgsql, comme les autres fonctions de ce genre.
-- =====================================================================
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

-- 1. Les envois de photos, comme la boutique les lit.
create or replace function public.gestion_lots_photos(p_boutique_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  -- L'équipe de SkanEcom se lit « SkanEcom », jamais au nom ni à l'adresse de la personne (private.auteur_de).
  return (
    select coalesce(jsonb_agg(
             e.ligne
             || case when private.auteur_de(p_boutique_id, l.acteur) = 'skanecom' then '{"qui": "SkanEcom"}'::jsonb else '{}'::jsonb end
             || case when private.auteur_de(p_boutique_id, l.retire_par) = 'skanecom' then '{"retire_par": "SkanEcom"}'::jsonb else '{}'::jsonb end
             order by e.rang), '[]'::jsonb)
      from jsonb_array_elements(public.console_lots_photos(p_boutique_id)) with ordinality e (ligne, rang)
      join plateforme.lots_photos l on l.boutique_id = p_boutique_id and l.id = (e.ligne ->> 'id')::uuid);
end;
$$;

-- 2. D'autres articles portent un taux : « sans TVA » se vérifie avant de partir.
select pg_temp.retouche('public.gestion_facture_commande(uuid, text)',
  $a$    'timbre_millimes', coalesce($a$,
  $b$    'tva_ailleurs', exists (select 1 from public.produits p where p.boutique_id = p_boutique_id and p.tva > 0),
    'timbre_millimes', coalesce($b$);

-- 3. Lu une fois par boutique.
create or replace function private.retard_seuil()
returns integer
language plpgsql stable security definer set search_path = ''
as $$
begin
  return coalesce((select (r.valeur #>> '{}')::integer from plateforme.reglages_plateforme r where r.cle = 'facturation.seuil_retard_jours'), 15);
end;
$$;
revoke execute on function private.retard_seuil() from public, anon, authenticated, service_role;
