-- =====================================================================
-- « APPELEZ AVANT DE PASSER » : C'EST LE LIVREUR QUI APPELLE (alpha, clients
-- N072, la relecture).
--
-- Avant d'expédier, l'écran rappelle l'appel que le client a demandé. Mais la
-- note la plus courante de l'essai est « Appelez avant de passer svp », ou
-- « La sonnette ne marche pas, appelez en bas de l'immeuble » : elle est déjà
-- sur l'étiquette, le livreur la lit, et la boutique n'a personne à appeler.
-- L'écran aurait dit « Expédier quand même » presque à chaque colis ; un
-- avertissement qu'on voit tous les jours ne se lit plus. Dans ce cas, c'est
-- dit au livreur : l'écran le rappelle, sans insister.
--
-- Et des demandes d'appel passaient inaperçues, écrites comme on écrit sur un
-- téléphone : « appelle moi », « j'attends votre appel », « klemni ». À
-- l'inverse, « j'ai essayé de vous appeler » n'en demande pas un.
-- =====================================================================

create or replace function private.demande_un_appel(p_texte text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := lower(translate(coalesce(p_texte, ''), '’', ''''));
begin
  if v = '' then return false; end if;
  -- Ce qui dit le contraire s'ôte d'abord : le reste de la phrase peut encore le demander (« ne sonnez pas, appelez »).
  v := regexp_replace(v, '(\mne\M|\mn''|\msans\M|\minutile\M|\mpas besoin\M|\mpas la peine\M)( de| d''| que vous)?( ?m''| me| nous| pas| plus)*\s*(r?appel(ez|er|le|iez)?|t[ée]l[ée]phon(ez|er|e)?)\M', ' ', 'g');
  -- C'est lui qui appelle : « j'ai essayé de vous appeler », « je vais vous rappeler ».
  v := regexp_replace(v, '\m(de|vais|allons|peux|pouvons|veux|voulais|voudrais|pourrais|essay[ée]e?|pour|puis[- ]je|dois|devais) (vous|te) r?appeler\M', ' ', 'g');
  return v ~ '\m(r?appel(ez|er)|t[ée]l[ée]phon(ez|er))\M'
      -- (« appelle moi », « appele-moi » ; pas « je vous appelle moi-même »)
      or v ~ '\mr?app?ell?e[szr]?[ -]+(moi|nous)\M(?![ -]*m[êe]me)'
      or v ~ '\m(m''|me |nous )(r?appeliez|t[ée]l[ée]phoniez)\M'
      or v ~ '\mattend[a-z]* (votre |ton |un |l'')r?appel\M'
      or v ~ '\mun (petit )?appel (avant|svp)\M(?!-)'
      or v ~ '\m[êe]tre r?appel[ée]e?s?\M'
      or v ~ '\mcoup de (fil|t[ée]l[ée]phone)\M'
      or v ~ '\m[ck][ae]?ll?[ae]?mm?(ni|ouni|ouna)\M'
      or v ~ '(كلم|اتصل|إتصل|عيط)';
end;
$$;

-- L'appel demandé est celui du livreur, en arrivant : chaque phrase qui en demande un le dit.
create function private.appel_en_livrant(p_texte text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  c_porte  constant text := '\m(sonn(ette|erie|ez|er)|interphone|digicode)\M';
  c_passe  constant text := '(\mlivreur|\men bas\M|\men (arrivant|livrant)\M|\m[àa] (votre |ton |l'')arriv[ée]e|\m(quand|lorsque|une fois|d[èe]s que)( vous| tu| il)? ?(arriv|serez|êtes|seras|es l|sur place|devant|en bas)'
                            '|\mavant (de |d''|la |le |votre |toute )?(passe|passage|venir|livr|monter|arriver|d[ée]poser|sonner))';
  v_phrase text;
  v_porte  boolean := false;   -- la sonnette en panne, dite juste avant
  v_vu     boolean := false;
begin
  for v_phrase in select x from regexp_split_to_table(lower(translate(coalesce(p_texte, ''), '’', '''')), '[.!?;\n]+') x where btrim(x) <> '' loop
    v_porte := v_porte or v_phrase ~ c_porte;
    if private.demande_un_appel(v_phrase) then
      if not v_porte and v_phrase !~ c_passe then return false; end if;
      v_vu := true;
    end if;
    v_porte := v_phrase ~ c_porte;
  end loop;
  return v_vu;
end;
$$;
revoke execute on function private.appel_en_livrant(text) from public, anon, authenticated, service_role;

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

select pg_temp.retouche('public.gestion_avant_de_partir(uuid, text[])',
  $a$x.note_client, x.consigne_livreur
        from$a$,
  $b$x.note_client, x.consigne_livreur, x.note_au_livreur, x.mode_livraison
        from$b$,
  $a$select c.id, c.numero, c.contact_nom, c.consigne_livreur, m.texte, m.le, m.repondu_le$a$,
  $b$select c.id, c.numero, c.contact_nom, c.consigne_livreur, m.texte, m.le, m.repondu_le,
             -- Sa note, telle quelle sur l'étiquette, et l'appel qu'elle demande est celui du livreur.
             m.sa_note and c.consigne_livreur is null and c.note_au_livreur and c.mode_livraison = 'domicile' and private.appel_en_livrant(m.texte) as en_livrant$b$,
  $a$select z.texte, z.le, z.repondu_le
            from (select c.note_client as texte, c.created_at as le, null::timestamptz as repondu_le$a$,
  $b$select z.texte, z.le, z.repondu_le, z.sa_note
            from (select c.note_client as texte, c.created_at as le, null::timestamptz as repondu_le, true as sa_note$b$,
  $a$case when d.reponse is not null then d.traitee_le end
                    from$a$,
  $b$case when d.reponse is not null then d.traitee_le end, false
                    from$b$,
  $a$coalesce(private.demande_un_appel(a.consigne_livreur), false)$a$,
  $b$a.en_livrant or coalesce(private.demande_un_appel(a.consigne_livreur), false)$b$);
