-- =====================================================================
-- SkanEcom — LE COMPTOIR NE VEND QUE CE QUE LE MAGASIN A (alpha, Mourad N049, N048)
-- =====================================================================
--
-- « Tarek, au comptoir de Gabès, encaisse un disjoncteur qui n'existe qu'à Sfax :
-- l'écran dit "20 en stock" sans dire où, la pièce sort de Sfax, et le client ne
-- peut pas être reparti avec. Au retour, elle repart à Sfax alors qu'elle est posée
-- devant lui. »
--
-- UNE VENTE REMISE SUR PLACE prend toutes ses pièces dans son magasin, ou ne se fait
-- pas : le refus dit ce que ce magasin a, et où sont les autres. Le retour revient de
-- lui-même au bon endroit (chaque pièce rentre d'où elle est sortie). Une commande à
-- retirer ou à livrer garde sa liberté : ses pièces peuvent venir d'un autre lieu.
--
-- L'ÉCRAN SAIT OÙ EST CHAQUE PIÈCE : la saisie rend, version par version, ce que
-- chaque lieu a (y compris les lieux où la personne ne travaille pas : elle les lit).
--
-- LE CLIENT COMPTOIR : pour une boîte de vis à 10 TND, personne ne donne son numéro.
-- Au comptoir, le numéro et le nom sont facultatifs. Sans numéro, la vente n'a pas de
-- fiche client (client_id vide, numéro vide) : ni le fichier ni ses comptes ne bougent.
--
-- Une boutique à un seul stock : la vente ne change pas ; le client comptoir, si.

create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- (voir …_magasins_retrait : on remplace des phrases dans la version en place, sans recopier la fonction)
  for i in 1 .. cardinality(p_avant_apres) by 2 loop
    v_avant := p_avant_apres[i];
    v_fois := (length(v_corps) - length(replace(v_corps, v_avant, ''))) / length(v_avant);
    if v_fois <> 1 then
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;


-- ---------------------------------------------------------------------
-- Ce que chaque lieu a
-- ---------------------------------------------------------------------
-- « 0 à « Magasin Gabès », 20 à « Magasin Sfax » » : le lieu dit d'abord, même vide ; les autres s'ils en ont.
create function private.ou_il_y_en_a(p_boutique_id uuid, p_variante_id uuid, p_lieu_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(coalesce(s.quantite, 0) || ' à « ' || x.nom || ' »', ', '
                    order by x.id = p_lieu_id desc, x.position, x.created_at)
    from public.lieux_stock x
    left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = p_variante_id
   where x.boutique_id = p_boutique_id and (x.id = p_lieu_id or s.quantite > 0);
$$;
revoke execute on function private.ou_il_y_en_a(uuid, uuid, uuid) from public, anon, authenticated;

-- Une vente sur place : assez de pièces dans CE lieu, article par article (deux lignes du même article s'additionnent).
create function private.exige_sur_place(p_boutique_id uuid, p_lieu_id uuid, p_lignes jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m record;
begin
  for m in
    select d.variante_id, d.quantite, concat_ws(' · ', d.nom, nullif(d.libelle, '')) as quoi
      from (select (l ->> 'variante_id')::uuid as variante_id, sum((l ->> 'quantite')::integer)::integer as quantite,
                   min(l ->> 'produit_nom') as nom, min(l ->> 'variante_libelle') as libelle
              from jsonb_array_elements(p_lignes) l group by 1) d
      left join public.stock_lieux s on s.boutique_id = p_boutique_id and s.lieu_id = p_lieu_id and s.variante_id = d.variante_id
     where coalesce(s.quantite, 0) < d.quantite
     order by 3 limit 1
  loop
    raise exception '« % » : % demandée%. En stock : %. Au comptoir, on ne vend que ce qui est sur place : enregistrez un retrait ou une livraison, ou transférez les pièces d''abord.',
      m.quoi, m.quantite, case when m.quantite > 1 then 's' else '' end, private.ou_il_y_en_a(p_boutique_id, m.variante_id, p_lieu_id)
      using errcode = 'check_violation', hint = 'stock_lieu';
  end loop;
end;
$$;
revoke execute on function private.exige_sur_place(uuid, uuid, jsonb) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- La saisie : où est chaque pièce
-- ---------------------------------------------------------------------
-- `tous_les_lieux` nomme les colonnes de `par_lieu` (le stock de chaque version, dans le même ordre) : à 3 000
-- articles, deux nombres par ligne plutôt que deux identifiants. Null à un seul lieu.
select pg_temp.retouche('public.gestion_saisie(uuid)',
  $a$begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  return jsonb_build_object($a$,
  $b$declare
  v_lieux jsonb := private.choix_lieux(p_boutique_id);
begin
  perform private.catalogue_exige(p_boutique_id, private.saisie_roles());
  return jsonb_build_object(
    'tous_les_lieux', v_lieux,$b$,
  $a$                                      'libelle', private.libelle_variante(p.boutique_id, p.id, v.options))$a$,
  $b$                                      'libelle', private.libelle_variante(p.boutique_id, p.id, v.options))
                                    || case when v_lieux is null then '{}'::jsonb else jsonb_build_object('par_lieu', (
                                         select jsonb_agg(coalesce(s.quantite, 0) order by x.position, x.created_at)
                                           from public.lieux_stock x
                                           left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = v.id
                                          where x.boutique_id = v.boutique_id)) end$b$);

-- Le chiffrage, à chaque changement : le stock de chaque lieu relu, pour les articles de la commande.
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid, text, jsonb, jsonb, jsonb)',
  $a$jsonb_build_object('lieux', private.a_moi_seul($a$,
  $b$jsonb_build_object('par_lieu', (
                           select jsonb_object_agg(l.variante_id, (select jsonb_agg(coalesce(s.quantite, 0) order by x.position, x.created_at)
                                                                     from public.lieux_stock x
                                                                     left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = l.variante_id
                                                                    where x.boutique_id = p_boutique_id))
                             from (select distinct (y ->> 'variante_id')::uuid as variante_id from jsonb_array_elements(v_devis -> 'lignes') y) l),
                           'lieux', private.a_moi_seul($b$);


-- ---------------------------------------------------------------------
-- L'enregistrement
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  -- Au comptoir, sans numéro : un client de passage. (Un numéro illisible se dit toujours.)
  $a$  if v_tel is null then
    raise exception 'Numéro de téléphone tunisien attendu (8 chiffres)' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 80 then$a$,
  $b$  v_de_passage := v_mode = 'comptoir' and nullif(btrim(coalesce(v_contact ->> 'telephone', '')), '') is null;
  if v_tel is null and not v_de_passage then
    raise exception 'Numéro de téléphone tunisien attendu (8 chiffres)' using errcode = 'check_violation', hint = 'telephone';
  end if;
  if v_de_passage then
    v_nom := coalesce(v_nom, 'Client comptoir');
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 80 then$b$,
  $a$  v_magasin   uuid;
begin$a$,
  $b$  v_magasin   uuid;
  v_de_passage boolean;
begin$b$,
  -- Sa fiche : aucune, s'il n'a pas laissé de numéro.
  $a$  perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));
  v_fiche := coalesce(private.client_du_devis(p_boutique_id), private.fiche_du_numero(p_boutique_id, v_tel));
  select * into v_client from public.clients c
   where c.boutique_id = p_boutique_id and c.id = v_fiche;
  if not found then$a$,
  $b$  if not v_de_passage then
    perform pg_advisory_xact_lock(hashtextextended('commande:' || p_boutique_id::text || ':' || v_tel, 0));
    v_fiche := coalesce(private.client_du_devis(p_boutique_id), private.fiche_du_numero(p_boutique_id, v_tel));
    select * into v_client from public.clients c
     where c.boutique_id = p_boutique_id and c.id = v_fiche;
  end if;
  if v_de_passage then
    null;
  elsif v_client.id is null then$b$,
  $a$    v_nom, v_tel, v_email,
    v_ligne1,$a$,
  $b$    v_nom, coalesce(v_tel, ''), v_email,
    v_ligne1,$b$,
  -- Le client repart avec ses articles : ils sont dans ce magasin, ou la vente ne se fait pas.
  $a$  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then$a$,
  $b$  if v_mode = 'comptoir' and private.choix_lieux(p_boutique_id) is not null then
    v_magasin := coalesce(v_magasin, private.lieu_habituel(p_boutique_id, 'retrait', null));
    perform private.exige_sur_place(p_boutique_id, v_magasin, v_devis -> 'lignes');
  end if;
  if p_total_attendu_millimes is distinct from (v_devis ->> 'total_millimes')::bigint then$b$);
comment on column public.commandes.contact_telephone is
  'Le numéro du client, en +216 ; vide pour un client de passage au comptoir, qui n''en a pas laissé (sans fiche : client_id est vide aussi).';

-- « Ses autres commandes » : celles du même numéro — un numéro vide n'est celui de personne.
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  $a$(o.contact_telephone = c.contact_telephone or$a$, $b$((o.contact_telephone = c.contact_telephone and c.contact_telephone <> '') or$b$);
