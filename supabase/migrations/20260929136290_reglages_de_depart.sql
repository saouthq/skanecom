-- =====================================================================
-- Les réglages de départ d'une boutique, d'où qu'elle vienne
-- =====================================================================
-- Trois portes ouvrent une boutique, et chacune avait ses réglages :
--
--  · créée à la console, elle est prévenue de ses commandes, écrit à ses
--    clients, laisse annuler, dit ce qui s'écrit au suivi, se rappelle ce
--    qu'elle oublie, et ne donne pas l'adresse du siège pour un magasin ;
--  · une démonstration qui devient une vraie cliente n'avait rien de tout
--    cela : sa première commande arrivait sans un mot à personne ;
--  · copiée sur une autre, elle recevait ses réponses et son identité : son
--    taux de TVA, « ouvrir le colis », l'adresse de ses bordereaux, ses jours
--    de fermeture, le dernier jour d'une annonce qu'on ne copie pas, son
--    titre dans Google et sa propriété Search Console.
--
-- Une ligne déjà là (même « non ») est un choix : elle n'est jamais touchée.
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

create function private.reglages_de_depart(p_boutique_id uuid, p_acteur uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  select p_boutique_id, k.cle, k.valeur, p_acteur
    from (values
      -- Une commande ne passe pas en silence : l'équipe et le client reçoivent un e-mail, le client peut annuler
      -- tant que la boutique n'a pas confirmé ; et ce qui s'écrit à sa place au suivi, il l'apprend.
      ('commande.courriel_equipe', 'true'::jsonb), ('commande.courriels_client', 'true'::jsonb),
      ('commande.annulation_client', 'true'::jsonb), ('commande.prevenir_demande', 'true'::jsonb),
      -- Beaucoup vendent de chez eux : l'adresse du siège ne devient un lieu où venir que si la boutique le dit.
      ('contact.adresse_visite', 'false'::jsonb),
      -- Des commandes que personne n'appelle : la boutique se le rappelle au bout de deux jours ouvrés.
      ('commande.rappel_equipe_jours', '"2"'::jsonb)) k(cle, valeur)
  on conflict (boutique_id, cle) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function private.reglages_de_depart(uuid, uuid) is
  'Les réglages d''une boutique qui ouvre, créée ou venue d''une démonstration ; un choix déjà fait reste.';
revoke execute on function private.reglages_de_depart(uuid, uuid) from public, anon, authenticated;

select pg_temp.retouche('public.console_creer_boutique(uuid,text,text,text,text,text,text)',
$a$  -- Une commande ne passe pas en silence : l'équipe et la cliente reçoivent un e-mail, et la cliente
  -- peut annuler tant que la boutique n'a pas confirmé ; et ce qui s'écrit à sa place au suivi, elle l'apprend.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  select v_id, k.cle, 'true'::jsonb, p_acteur
    from unnest(array['commande.courriel_equipe', 'commande.courriels_client', 'commande.annulation_client', 'commande.prevenir_demande']) k(cle);

  -- Beaucoup vendent de chez eux : l'adresse du siège ne devient un lieu où venir que si la boutique le dit.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  values (v_id, 'contact.adresse_visite', 'false'::jsonb, p_acteur);

  -- Des commandes que personne n'appelle : la boutique se le rappelle à elle-même au bout de deux jours ouvrés.
  insert into public.reglages (boutique_id, cle, valeur, updated_by)
  values (v_id, 'commande.rappel_equipe_jours', '"2"'::jsonb, p_acteur);

$a$,
$b$  -- (les mêmes qu'une démonstration devenue cliente)
  perform private.reglages_de_depart(v_id, p_acteur);

$b$);

select pg_temp.retouche('public.console_devient_cliente(uuid,uuid,jsonb)',
$a$  delete from plateforme.maintenances m where m.boutique_id = b.id;
$a$,
$b$  delete from plateforme.maintenances m where m.boutique_id = b.id;
  perform private.reglages_de_depart(b.id, p_acteur);
$b$);

select pg_temp.retouche('public.console_cloner_configuration(uuid,uuid,uuid)',
$a$     and r2.cle not in ('catalogue.revendeur_officiel', 'commande.prefixe_numero', 'vitrine.annonce')$a$,
$b$     and r2.cle not in ('catalogue.revendeur_officiel', 'commande.prefixe_numero', 'vitrine.annonce', 'vitrine.annonce_jusquau',
                        -- Ses adresses et ses dates.
                        'livraison.adresse_expediteur', 'livraison.jours_fermes',
                        -- Ce que Google lit d'elle, et la propriété où l'on relève ses chiffres.
                        'seo.titre', 'seo.description', 'seo.marque_boutique', 'seo.google_verification', 'seo.bing_verification', 'seo.search_console_propriete',
                        -- Ce qu'elle a répondu pour elle : la nouvelle boutique répondra pour elle-même.
                        'catalogue.tva_defaut', 'livraison.ouvrir_colis')$b$);
