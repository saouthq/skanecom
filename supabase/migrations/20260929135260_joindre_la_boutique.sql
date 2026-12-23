-- =====================================================================
-- SkanEcom · une boutique qu'on ne peut pas joindre (bêta, Hajer H001)
-- =====================================================================
-- Mentions légales de Maymar : « Nous joindre : par les coordonnées
-- indiquées dans les mentions légales »… et aucune. Ni téléphone, ni
-- WhatsApp, ni e-mail : ses conditions de vente et sa garantie y
-- renvoyaient aussi. Comment se rétracter ?
--
--   · private.joignable : un téléphone, un WhatsApp, un e-mail, ou le
--     formulaire de contact allumé ;
--   · console_mise_en_place le dit : la console n'ouvre pas au public une
--     cliente que personne ne peut joindre ;
--   · gestion_aujourdhui le dit : une boutique déjà ouverte le lit chaque
--     matin, jusqu'à ce que ce soit réglé.
create function private.joignable(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.reglage(p_boutique_id, 'vitrine.formulaire_contact') = 'true'::jsonb
      or exists (select 1 from unnest(array['contact.telephone', 'contact.whatsapp', 'legal.email']) c
                  where nullif(btrim(private.reglage(p_boutique_id, c) #>> '{}'), '') is not null);
$$;
comment on function private.joignable(uuid) is
  'Un client peut-il joindre la boutique depuis sa vitrine : un téléphone, un WhatsApp, un e-mail, ou le formulaire de contact ?';
revoke execute on function private.joignable(uuid) from public;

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

select pg_temp.retouche('public.console_mise_en_place(uuid)',
  $a$'whatsapp', v_whatsapp is not null,$a$,
  $b$'whatsapp', v_whatsapp is not null, 'joignable', coalesce(private.joignable(p_boutique_id), false),$b$);

select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  $a$    'modules', jsonb_build_object($a$,
  $b$    'joignable', coalesce(private.joignable(p_boutique_id), false),
    'modules', jsonb_build_object($b$);
