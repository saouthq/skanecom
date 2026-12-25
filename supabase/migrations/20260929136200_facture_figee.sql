-- =====================================================================
-- Une facture faite se relit comme le jour où elle a été faite (alpha,
-- Nadia N112, Mourad N099, clients N081, console N120).
--
-- FA-2027-0001 disait « Total avec le timbre 339,000 » le 18 janvier. Le
-- timbre est passé à la charge de la boutique, et la même feuille, sous le
-- même numéro, disait « Net à payer 338,000 » le 1er mars : la table est
-- figée (factures_figees), son rendu ne l'était pas. Pareil pour la phrase
-- du bas, tue depuis sur une facture payée, et pour le logo : celui du
-- jour où l'on regarde, et l'ancien fichier effacé.
--
-- Une facture porte maintenant les règles de sa feuille, contenu.regles :
-- · timbre : « boutique », il est à sa charge. Absente : il s'ajoutait à ce
--   que payait le client ;
-- · mention : « selon_reglement », la phrase du bas ne dit plus comment
--   payer une facture réglée. Absente : elle s'imprimait telle quelle.
-- et son logo, contenu.vendeur.logo (null : elle n'en avait pas ; absent :
-- on ne le savait pas, celui d'aujourd'hui).
-- Une règle nouvelle prend une valeur ou une clé NOUVELLE ; ce que disent
-- les anciennes ne change jamais (tests/unitaires/factures-figees.test.ts).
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

-- ---------------------------------------------------------------------
-- 1. Les factures neuves disent leurs règles, et gardent leur logo
-- ---------------------------------------------------------------------
create function private.regles_de_facture()
returns jsonb language sql immutable set search_path = '' as $$
  select '{"timbre": "boutique", "mention": "selon_reglement"}'::jsonb
$$;
comment on function private.regles_de_facture() is
  'Les règles d''une facture ou d''un avoir faits AUJOURD''HUI, écrites dans contenu.regles. Changer une règle : une valeur nouvelle ici, et son rendu à côté des anciens (src/lib/factures.ts).';
revoke execute on function private.regles_de_facture() from public, anon, authenticated, service_role;

select pg_temp.retouche('public.gestion_faire_facture(uuid, text, text, text, boolean, boolean)',
  $a$('email', 'legal.email'), ('telephone', 'contact.telephone')) x(nom, cle)),$a$,
  $b$('email', 'legal.email'), ('telephone', 'contact.telephone')) x(nom, cle))
                 || jsonb_build_object('logo', (select jsonb_build_object('chemin', th.logo_chemin, 'ratio', th.logo_ratio, 'mode', th.logo_mode) from public.themes th
                                                  where th.boutique_id = p_boutique_id and nullif(btrim(th.logo_chemin), '') is not null)),
      'regles', private.regles_de_facture(),$b$);
-- (l'avoir recopie le vendeur de sa facture, logo compris : ils se rangent ensemble)
select pg_temp.retouche('public.gestion_faire_avoir(uuid, text, uuid, text, text)',
  $a$jsonb_build_object('vendeur', v_f.contenu -> 'vendeur',$a$,
  $b$jsonb_build_object('regles', private.regles_de_facture(), 'vendeur', v_f.contenu -> 'vendeur',$b$);

-- ---------------------------------------------------------------------
-- 2. Le fichier d'un logo remplacé reste tant qu'une facture le porte
-- ---------------------------------------------------------------------
create function private.logo_d_une_facture(p_boutique_id uuid, p_chemin text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.factures f where f.boutique_id = p_boutique_id and f.contenu #>> '{vendeur,logo,chemin}' = p_chemin)
$$;
revoke execute on function private.logo_d_une_facture(uuid, text) from public, anon, authenticated, service_role;
create index factures_logo on public.factures (boutique_id, (contenu #>> '{vendeur,logo,chemin}')) where contenu #>> '{vendeur,logo,chemin}' is not null;

select pg_temp.retouche('public.gestion_image_marque(uuid, integer, text, jsonb)',
  $a$where c <> all (v_apres) and c like v_slug || '/marque/%')$a$,
  $b$where c <> all (v_apres) and c like v_slug || '/marque/%' and not private.logo_d_une_facture(p_boutique_id, c))$b$);
select pg_temp.retouche('public.console_image_marque(uuid, uuid, integer, text, jsonb, jsonb)',
  $a$where c <> all (v_apres) and c like v_slug || '/marque/%')$a$,
  $b$where c <> all (v_apres) and c like v_slug || '/marque/%' and not private.logo_d_une_facture(p_boutique_id, c))$b$);
-- … et part avec les autres images quand le commerçant emporte ses données.
select pg_temp.retouche('private.photos_boutique(uuid)',
  $a$     where t.boutique_id = p_boutique_id and x.chemin is not null
    union all$a$,
  $b$     where t.boutique_id = p_boutique_id and x.chemin is not null
    union all
    select x.chemin, 'marque/logo-des-factures-' || x.rang, 4, 'logo-des-factures-' || x.rang
      from (select f.contenu #>> '{vendeur,logo,chemin}' as chemin, row_number() over (order by min(f.emise_le)) as rang from public.factures f
             where f.boutique_id = p_boutique_id and f.contenu #>> '{vendeur,logo,chemin}' is not null group by 1) x
    union all$b$);

-- ---------------------------------------------------------------------
-- 3. Les listes et le tableur disent la règle de chacune
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.facture_dite(public.factures)',
  $a$'timbre_millimes', p_f.timbre_millimes,$a$,
  $b$'timbre_millimes', p_f.timbre_millimes, 'regles', p_f.contenu -> 'regles',$b$);
select pg_temp.retouche('public.gestion_factures(uuid, date, text, integer, integer)',
  $a$      'documents', (select$a$,
  $b$      -- Les anciennes le demandaient au client, en plus.
      'timbre_en_plus_millimes', (select coalesce(sum(timbre_millimes) filter (where contenu #>> '{regles,timbre}' is distinct from 'boutique'), 0) from toutes),
      'documents', (select$b$);
select pg_temp.retouche('public.gestion_export_factures(uuid, date, date)',
  $a$'timbre', case when t.rang = 1 then f.timbre_millimes else 0 end,$a$,
  $b$'timbre', case when t.rang = 1 then f.timbre_millimes else 0 end,
           'timbre_par', case when t.rang = 1 and f.timbre_millimes > 0 then case f.contenu #>> '{regles,timbre}' when 'boutique' then 'boutique' else 'client' end end,$b$);

-- ---------------------------------------------------------------------
-- 4. Où en est le règlement aujourd'hui, à côté de la feuille
-- ---------------------------------------------------------------------
-- La feuille dit « À régler par chèque » pour toujours. Le client qui rouvre son lien lit, au-dessus, ce qu'il en est.
create function private.reglement_du_jour(p_c public.commandes)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('reglement', private.reglement_convenu(p_c), 'payee', p_c.statut_paiement = 'paye')
$$;
revoke execute on function private.reglement_du_jour(public.commandes) from public, anon, authenticated, service_role;
select pg_temp.retouche('public.gestion_facture(uuid, text)',
  $a$'reglement', private.reglement_convenu(c),$a$,
  $b$'reglement', private.reglement_convenu(c), 'aujourdhui', private.reglement_du_jour(c),$b$);
create or replace function public.facture_par_lien(p_boutique_id uuid, p_jeton text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.document_de_facture(f) - '{envoyee_a,envoyee_le}'::text[] || jsonb_build_object('aujourdhui', private.reglement_du_jour(c))
    from public.factures f join public.commandes c on c.boutique_id = f.boutique_id and c.id = f.commande_id
   where f.boutique_id = p_boutique_id and f.jeton = p_jeton;
$$;

notify pgrst, 'reload schema';
