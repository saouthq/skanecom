-- =====================================================================
-- SkanEcom — UNE PERSONNE, UN LIEU (alpha, Mourad, N022 et ses suites)
-- =====================================================================
--
-- « Tarek tient Gabès. Il voit les commandes de Sfax, il pourrait corriger le stock
-- de Sfax. Je veux qu'il ne touche qu'à Gabès, mais qu'il puisse répondre à un
-- client : "on l'a à Sfax". »
--
-- FACULTATIF, pour les rôles d'exécution (confirmation, préparation, magasin) : un
-- membre « ne travaille qu'à » un lieu (membres.lieu_id). Alors :
--   · il ne voit et ne traite que les commandes de ce lieu (liste, fiche, bordereaux,
--     SAV, comptes d'Aujourd'hui, lectures directes) ;
--   · ses mouvements de stock vont à ce lieu : une réception, une casse, un inventaire
--     sans lieu y tombent, un autre lieu est refusé ; il transfère depuis chez lui ;
--   · ses ventes partent de chez lui ;
--   · il lit le stock de tous les lieux.
-- La garde du stock est posée au journal (private.repartit_mouvement), par où passe
-- tout mouvement : une fonction ajoutée demain n'a pas à y penser.
--
-- Sans lieu (le défaut), et dans une boutique à un seul stock, rien ne change.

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

-- « where c.numero = p_numero » : et cette commande est-elle à la portée de la personne ?
create or replace function pg_temp.a_portee(p_colonne text, variadic p_fonctions text[])
returns void
language plpgsql
as $$
declare
  v_nom   text;
  v_corps text;
begin
  foreach v_nom in array p_fonctions loop
    v_corps := pg_get_functiondef(v_nom::regproc);
    if v_corps !~ ('\m[ckv]\.numero = ' || p_colonne || '\M') then
      raise exception '% ne cherche pas une commande par son numéro', v_nom;
    end if;
    execute regexp_replace(v_corps, '\m([ckv])\.numero = ' || p_colonne || '\M',
                           '\1.numero = ' || p_colonne || ' and private.a_ma_portee(\1.boutique_id, \1.lieu_id)', 'g');
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- Le lieu d'un membre
-- ---------------------------------------------------------------------
alter table plateforme.membres add column lieu_id uuid;
-- (pas de « on delete » : retirer un lieu où quelqu'un travaille se refuse, avec son nom)
alter table plateforme.membres add constraint membres_lieu_fkey
  foreign key (boutique_id, lieu_id) references public.lieux_stock (boutique_id, id);
create index membres_lieu_idx on plateforme.membres (boutique_id, lieu_id) where lieu_id is not null;
comment on column plateforme.membres.lieu_id is
  'Le seul lieu où travaille cette personne (confirmation, préparation, magasin) ; vide : tous. Ne joue que si la boutique range son stock en lieux.';

create function private.roles_dexecution()
returns text[]
language sql
immutable
set search_path = ''
as $$ select '{confirmateur,preparateur,vendeur}'::text[] $$;

-- Le lieu où l'appelant est limité, dans cette boutique ; null : aucun (la direction, le support, une
-- boutique sans lieux, un acheteur, une tâche de fond).
create function private.mon_lieu(p_boutique_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.lieu_id from plateforme.membres m
   where m.boutique_id = p_boutique_id and m.user_id = auth.uid() and m.actif and m.lieu_id is not null
     and m.role::text = any (private.roles_dexecution()) and private.lieux_actifs(p_boutique_id);
$$;
create function private.a_ma_portee(p_boutique_id uuid, p_lieu_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_lieu_id = private.mon_lieu(p_boutique_id), private.mon_lieu(p_boutique_id) is null);
$$;
create function private.refuse_autre_lieu(p_boutique_id uuid, p_quoi text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  raise exception '%', replace(p_quoi, '{lieu}', '« ' || (select x.nom from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = private.mon_lieu(p_boutique_id)) || ' »')
    using errcode = 'insufficient_privilege', hint = 'lieu_membre';
end;
$$;
revoke execute on function private.roles_dexecution(), private.mon_lieu(uuid), private.a_ma_portee(uuid, uuid), private.refuse_autre_lieu(uuid, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Les commandes : la fiche, les gestes, les listes, les comptes
-- ---------------------------------------------------------------------
-- Tous les gestes sur une commande passent par ici.
select pg_temp.retouche('private.commande_a_gerer(uuid, text, text[], text)',
  E'  -- Ce que l''écran affichait',
  E'  if not private.a_ma_portee(p_boutique_id, v_commande.lieu_id) then\n'
  || E'    perform private.refuse_autre_lieu(p_boutique_id, ''Cette commande part d''''un autre lieu : vous travaillez à {lieu}'');\n  end if;\n\n  -- Ce que l''écran affichait');
select pg_temp.a_portee('p_numero',
  'public.gestion_commande', 'public.gestion_commande_modifiable', 'public.gestion_geste_defaisable', 'public.gestion_retour_annulable',
  'public.gestion_retours_commande', 'public.gestion_facturation', 'public.gestion_colis_a_creer', 'public.gestion_noter_colis',
  'public.gestion_echeance_commande', 'public.gestion_messages_commande', 'public.gestion_prise_en_charge', 'public.gestion_prendre_commande',
  'public.gestion_modifier_commande', 'public.gestion_modifier_livraison', 'public.gestion_retractation_traitee',
  'public.gestion_skanfact_commande', 'public.gestion_skanfact_facturer');
select pg_temp.a_portee('v_numero', 'public.gestion_expedier_lot', 'public.gestion_livrer_lot');
select pg_temp.retouche('public.gestion_numeros_verifies(uuid, text[])',
  'k.numero = any (coalesce(p_commandes, ''{}''))', 'k.numero = any (coalesce(p_commandes, ''{}'')) and private.a_ma_portee(k.boutique_id, k.lieu_id)');
select pg_temp.retouche('public.gestion_skanfact_reessayer(uuid, uuid)',
  'e.id = p_envoi and e.etat = ''refuse''',
  'e.id = p_envoi and e.etat = ''refuse'' and exists (select 1 from public.commandes c where c.boutique_id = e.boutique_id and c.id = e.commande_id and private.a_ma_portee(c.boutique_id, c.lieu_id))');

-- La fiche : ni les autres lieux où l'envoyer (la direction en change), ni les commandes d'ailleurs.
select pg_temp.retouche('public.gestion_commande(uuid, text)',
  '''lieux'', private.lieux_possibles(c)', '''lieux'', case when private.mon_lieu(c.boutique_id) is null then private.lieux_possibles(c) end',
  'where o.boutique_id = c.boutique_id and o.id <> c.id', 'where o.boutique_id = c.boutique_id and o.id <> c.id and private.a_ma_portee(o.boutique_id, o.lieu_id)');
select pg_temp.retouche('public.gestion_changer_lieu_commande(uuid, text, uuid, text)',
  E'  if v_c.statut not in',
  E'  if private.mon_lieu(p_boutique_id) is not null then\n'
  || E'    perform private.refuse_autre_lieu(p_boutique_id, ''Vous travaillez à {lieu} : seule une personne qui suit tous les lieux change celui d''''une commande'');\n  end if;\n  if v_c.statut not in');

-- Les listes : son lieu, sans le choix des autres.
select pg_temp.retouche('public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)',
  E'  v_statuts := case v_etape', E'  p_lieu := coalesce(private.mon_lieu(p_boutique_id), p_lieu);\n  v_statuts := case v_etape',
  'from jsonb_array_elements(v_lieux) with ordinality as l(x, n)),', 'from jsonb_array_elements(v_lieux) with ordinality as l(x, n) where private.mon_lieu(p_boutique_id) is null),');
select pg_temp.retouche('public.gestion_bordereaux(uuid, text[], text, uuid)',
  E'  if p_numeros is null and', E'  p_lieu := coalesce(private.mon_lieu(p_boutique_id), p_lieu);\n  if p_numeros is null and',
  '''lieux'', v_lieux,', '''lieux'', case when private.mon_lieu(p_boutique_id) is null then v_lieux end,');

-- Les comptes : Aujourd'hui, la pastille du menu, la fiche d'un client.
select pg_temp.retouche('public.gestion_aujourdhui(uuid)',
  E'v_direction boolean;\n', E'v_direction boolean;\n  v_mien      uuid := private.mon_lieu(p_boutique_id);\n',
  'where c.boutique_id = p_boutique_id and c.statut in (''a_arbitrer'', ''recue'', ''confirmee'', ''expediee'')),',
  'where c.boutique_id = p_boutique_id and (v_mien is null or c.lieu_id = v_mien) and c.statut in (''a_arbitrer'', ''recue'', ''confirmee'', ''expediee'')),',
  'and (c.created_at >= v_debut or c.livree_at', 'and (v_mien is null or c.lieu_id = v_mien) and (c.created_at >= v_debut or c.livree_at',
  's.statut = ''nouvelle'') end', 's.statut = ''nouvelle'' and (v_mien is null or exists (select 1 from public.commandes k where k.boutique_id = s.boutique_id and k.id = s.commande_id and k.lieu_id = v_mien))) end');
select pg_temp.retouche('public.gestion_veille(uuid)',
  'c.statut in (''a_arbitrer'', ''recue''))', 'c.statut in (''a_arbitrer'', ''recue'') and private.a_ma_portee(c.boutique_id, c.lieu_id))',
  'c.origine <> ''manuelle''', 'c.origine <> ''manuelle'' and (private.mon_lieu(p_boutique_id) is null or c.lieu_id = private.mon_lieu(p_boutique_id))');
select pg_temp.retouche('public.gestion_client(uuid, text)',
  'from public.commandes c where c.boutique_id = p_boutique_id and c.client_id = v_cl.id),', 'from public.commandes c where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and private.a_ma_portee(c.boutique_id, c.lieu_id)),',
  E'where c.boutique_id = p_boutique_id and c.client_id = v_cl.id\n               order by', E'where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and private.a_ma_portee(c.boutique_id, c.lieu_id)\n               order by',
  'and c.client_id = v_cl.id and c.livraison_ligne1 is not null', 'and c.client_id = v_cl.id and c.livraison_ligne1 is not null and private.a_ma_portee(c.boutique_id, c.lieu_id)');
select pg_temp.retouche('public.gestion_stock_tableau(uuid)',
  'c.statut = ''refusee'' and not c.stock_reintegre', 'c.statut = ''refusee'' and private.a_ma_portee(c.boutique_id, c.lieu_id) and not c.stock_reintegre',
  'c.statut in (''a_arbitrer'', ''recue'') and c.created_at < now() - interval ''3 days''', 'c.statut in (''a_arbitrer'', ''recue'') and private.a_ma_portee(c.boutique_id, c.lieu_id) and c.created_at < now() - interval ''3 days''');

-- Le SAV suit la commande de l'article.
create function private.sav_a_ma_portee(p_boutique_id uuid, p_commande_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mon_lieu(p_boutique_id) is null
      or exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id and c.id = p_commande_id and c.lieu_id = private.mon_lieu(p_boutique_id));
$$;
revoke execute on function private.sav_a_ma_portee(uuid, uuid) from public, anon, authenticated;
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  's.numero = p_numero;', 's.numero = p_numero and private.sav_a_ma_portee(s.boutique_id, s.commande_id);');
select pg_temp.retouche('public.gestion_avancer_sav(uuid, text, public.statut_sav, public.statut_sav, text, text)',
  's.numero = p_numero for update;', 's.numero = p_numero and private.sav_a_ma_portee(s.boutique_id, s.commande_id) for update;');
select pg_temp.retouche('public.gestion_sav_etat(uuid)',
  's.statut = ''nouvelle''', 's.statut = ''nouvelle'' and private.sav_a_ma_portee(s.boutique_id, s.commande_id)');
select pg_temp.retouche('public.gestion_liste_sav(uuid, text, integer, integer)',
  'from public.sav_demandes s where s.boutique_id = p_boutique_id),', 'from public.sav_demandes s where s.boutique_id = p_boutique_id and private.sav_a_ma_portee(s.boutique_id, s.commande_id)),',
  's.statut = any (v_statuts)),', 's.statut = any (v_statuts) and private.sav_a_ma_portee(s.boutique_id, s.commande_id)),',
  E's.statut = any (v_statuts)\n', E's.statut = any (v_statuts) and private.sav_a_ma_portee(s.boutique_id, s.commande_id)\n');


-- ---------------------------------------------------------------------
-- Le stock : ses mouvements vont à son lieu
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.repartit_mouvement()',
  E'  v_ici    uuid;\n', E'  v_ici    uuid;\n  v_mien   uuid;\n',
  E'  if new.commande_id is not null then\n    select c.lieu_id into v_ici',
  E'  -- Quelqu''un qui ne travaille qu''à un lieu n''en touche pas d''autre (les pièces d''une commande suivent la commande).\n'
  || E'  if new.commande_id is null then\n'
  || E'    v_mien := private.mon_lieu(new.boutique_id);\n'
  || E'    if v_mien is not null and v_lieu is null then\n'
  || E'      v_lieu := v_mien;\n'
  || E'    elsif v_mien is not null and v_lieu <> v_mien and not (new.motif::text = ''transfert'' and new.delta > 0) then\n'
  || E'      perform private.refuse_autre_lieu(new.boutique_id, ''Vous travaillez à {lieu} : le stock des autres lieux se lit, il ne se change pas d''''ici'');\n'
  || E'    end if;\n'
  || E'  end if;\n'
  || E'  if new.commande_id is not null then\n    select c.lieu_id into v_ici');
-- Un comptage ou un mouvement sans lieu : le sien (compter « toute la boutique » compterait les autres).
select pg_temp.retouche('public.gestion_inventaire(uuid, jsonb, text)',
  E'  if p_comptes is null or', E'  if private.mon_lieu(p_boutique_id) is not null then\n    return public.gestion_inventaire_lieu(p_boutique_id, private.mon_lieu(p_boutique_id), p_comptes, p_note);\n  end if;\n  if p_comptes is null or');
select pg_temp.retouche('public.gestion_mouvement_stock(uuid, uuid, text, integer, text)',
  E'  if p_mode is null or p_mode not in', E'  if p_mode = ''inventaire'' and private.mon_lieu(p_boutique_id) is not null then\n    return public.gestion_mouvement_stock_lieu(p_boutique_id, p_variante_id, private.mon_lieu(p_boutique_id), p_mode, p_quantite, p_commentaire);\n  end if;\n  if p_mode is null or p_mode not in');
select pg_temp.retouche('public.gestion_inventaire_liste(uuid, uuid)',
  E'  return coalesce((', E'  if private.mon_lieu(p_boutique_id) is not null then\n    return public.gestion_inventaire_liste_lieu(p_boutique_id, private.mon_lieu(p_boutique_id), p_rayon);\n  end if;\n  return coalesce((');


-- ---------------------------------------------------------------------
-- La saisie : ses ventes partent de chez lui
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  E'  if char_length(coalesce(v_note, '''')) > 500 then',
  E'  -- Quelqu''un qui ne travaille qu''à un lieu vend, livre et fait retirer depuis ce lieu.\n'
  || E'  if private.mon_lieu(p_boutique_id) is not null then\n'
  || E'    if v_mode = ''retrait'' and v_magasin is null and private.lieux_actifs(p_boutique_id) then\n'
  || E'      v_magasin := private.magasin_choisi(p_boutique_id, v_mode, private.mon_lieu(p_boutique_id)::text);\n    end if;\n'
  || E'    if v_magasin is not null and v_magasin <> private.mon_lieu(p_boutique_id) then\n'
  || E'      perform private.refuse_autre_lieu(p_boutique_id, ''Vous travaillez à {lieu} : la vente se fait depuis ce lieu'');\n    end if;\n'
  || E'    v_magasin := private.mon_lieu(p_boutique_id);\n'
  || E'  end if;\n'
  || E'  if char_length(coalesce(v_note, '''')) > 500 then');
-- Ce que l'écran propose : son lieu, et son magasin s'il est ouvert au retrait.
create function private.a_moi_seul(p_boutique_id uuid, p_lieux jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.mon_lieu(p_boutique_id) is null or jsonb_typeof(p_lieux) is distinct from 'array' then p_lieux
              else (select jsonb_agg(l.x order by l.n) from jsonb_array_elements(p_lieux) with ordinality l(x, n)
                     where l.x ->> 'id' = private.mon_lieu(p_boutique_id)::text) end;
$$;
revoke execute on function private.a_moi_seul(uuid, jsonb) from public, anon, authenticated;
select pg_temp.retouche('public.gestion_saisie(uuid)',
  '''lieux'', (select private.lieux_du_panier(p_boutique_id, ''[]''))', '''lieux'', private.a_moi_seul(p_boutique_id, private.lieux_du_panier(p_boutique_id, ''[]''))',
  'then private.magasins_ouverts(p_boutique_id) end', 'then private.a_moi_seul(p_boutique_id, private.magasins_ouverts(p_boutique_id)) end');
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid, text, jsonb, jsonb, jsonb)',
  'private.lieux_du_panier(p_boutique_id, v_devis -> ''lignes'')', 'private.a_moi_seul(p_boutique_id, private.lieux_du_panier(p_boutique_id, v_devis -> ''lignes''))');


-- ---------------------------------------------------------------------
-- Les lectures directes (politiques) : les commandes et leurs suites
-- ---------------------------------------------------------------------
-- Les boutiques où la personne a l'un de ces rôles sans être limitée à un lieu.
create function private.mes_boutiques_entieres(p_roles text[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.b from private.mes_boutiques(p_roles) as b(b) where private.mon_lieu(b.b) is null;
$$;
-- Les lieux où elle est limitée.
create function private.mes_lieux(p_roles text[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.lieu from private.mes_boutiques(p_roles) as b(b) cross join lateral (select private.mon_lieu(b.b) as lieu) l where l.lieu is not null;
$$;
revoke execute on function private.mes_boutiques_entieres(text[]), private.mes_lieux(text[]) from public, anon;
grant execute on function private.mes_boutiques_entieres(text[]), private.mes_lieux(text[]) to authenticated, service_role;

do $$
declare
  r       record;
  v_roles text;
begin
  for r in
    select p.tablename, p.policyname from pg_policies p
     where p.schemaname = 'public' and p.cmd = 'SELECT' and p.qual ~ 'private\.mes_boutiques\('
       and p.tablename in ('commandes', 'commande_lignes', 'commande_evenements', 'confirmations', 'commande_remboursements', 'commande_retours', 'skanfact_envois',
                           'sav_demandes', 'sav_evenements')
  loop
    v_roles := private.roles_du_volet(case when r.tablename like 'sav%' then 'atelier' else 'commandes' end)::text;
    execute format('alter policy %I on public.%I to authenticated using (boutique_id in (select private.mes_boutiques_entieres(%L::text[])) or %s)',
      r.policyname, r.tablename, v_roles,
      case r.tablename
        when 'commandes' then format('lieu_id in (select private.mes_lieux(%L::text[]))', v_roles)
        when 'sav_evenements' then format('exists (select 1 from public.sav_demandes s join public.commandes c on c.boutique_id = s.boutique_id and c.id = s.commande_id'
          ' where s.boutique_id = sav_evenements.boutique_id and s.id = sav_evenements.sav_id and c.lieu_id in (select private.mes_lieux(%L::text[])))', v_roles)
        else format('exists (select 1 from public.commandes c where c.boutique_id = %1$I.boutique_id and c.id = %1$I.commande_id and c.lieu_id in (select private.mes_lieux(%2$L::text[])))', r.tablename, v_roles)
      end);
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- Donner un lieu à quelqu'un : la boutique et la console
-- ---------------------------------------------------------------------
-- p_lieu : null, on n'y touche pas ; vide, tous les lieux ; sinon l'identifiant du lieu.
create function private.lieu_du_membre(p_boutique_id uuid, p_role text, p_lieu text, p_avant uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lieu text := btrim(p_lieu);
begin
  -- (la direction, la comptabilité et la lecture suivent toute la boutique)
  if p_role <> all (private.roles_dexecution()) or v_lieu = '' then return null; end if;
  if v_lieu is null then return p_avant; end if;
  if not private.lieux_actifs(p_boutique_id)
     or not exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id::text = v_lieu) then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  return v_lieu::uuid;
end;
$$;
revoke execute on function private.lieu_du_membre(uuid, text, text, uuid) from public, anon, authenticated;

select pg_temp.retouche('private.equipe_ajouter(uuid, uuid, uuid, text)',
  'p_user_id uuid, p_role text)', 'p_user_id uuid, p_role text, p_lieu text)',
  E'  v_email text;\n', E'  v_email text;\n  v_lieu  uuid;\n',
  E'  perform 1 from plateforme.boutiques b where', E'  v_lieu := private.lieu_du_membre(p_boutique_id, p_role, coalesce(p_lieu, ''''), null);\n  perform 1 from plateforme.boutiques b where',
  'insert into plateforme.membres (boutique_id, user_id, role, invite_par)', 'insert into plateforme.membres (boutique_id, user_id, role, invite_par, lieu_id)',
  'p_role::plateforme.role_membre, p_acteur)', 'p_role::plateforme.role_membre, p_acteur, v_lieu)',
  'set role = excluded.role, actif = true,', 'set role = excluded.role, lieu_id = excluded.lieu_id, actif = true,',
  'jsonb_build_object(''role'', p_role, ''actif'', true)',
  'jsonb_build_object(''role'', p_role, ''actif'', true) || case when v_lieu is null then ''{}''::jsonb else jsonb_build_object(''lieu'', (select x.nom from public.lieux_stock x where x.id = v_lieu)) end');
drop function private.equipe_ajouter(uuid, uuid, uuid, text);
revoke execute on function private.equipe_ajouter(uuid, uuid, uuid, text, text) from public, anon, authenticated;

select pg_temp.retouche('private.equipe_modifier(uuid, uuid, uuid, text, boolean)',
  'p_role text, p_actif boolean)', 'p_role text, p_actif boolean, p_lieu text)',
  E'  v_email  text;\n', E'  v_email  text;\n  v_lieu   uuid;\n',
  E'  if v_membre.role::text = p_role and v_membre.actif = p_actif then',
  E'  v_lieu := private.lieu_du_membre(p_boutique_id, p_role, p_lieu, v_membre.lieu_id);\n  if v_membre.role::text = p_role and v_membre.actif = p_actif and v_membre.lieu_id is not distinct from v_lieu then',
  'actif = p_actif' || E'\n   where', 'actif = p_actif, lieu_id = v_lieu' || E'\n   where',
  'jsonb_build_object(''role'', v_membre.role, ''actif'', v_membre.actif)',
  'jsonb_build_object(''role'', v_membre.role, ''actif'', v_membre.actif) || case when v_membre.lieu_id is null then ''{}''::jsonb else jsonb_build_object(''lieu'', (select x.nom from public.lieux_stock x where x.id = v_membre.lieu_id)) end',
  'jsonb_build_object(''role'', p_role, ''actif'', p_actif)',
  'jsonb_build_object(''role'', p_role, ''actif'', p_actif) || case when v_lieu is null then ''{}''::jsonb else jsonb_build_object(''lieu'', (select x.nom from public.lieux_stock x where x.id = v_lieu)) end');
drop function private.equipe_modifier(uuid, uuid, uuid, text, boolean);
revoke execute on function private.equipe_modifier(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated;

select pg_temp.retouche('public.gestion_ajouter_membre(uuid, uuid, text)',
  'p_role text)', 'p_role text, p_lieu text default null)', 'p_user_id, p_role);', 'p_user_id, p_role, p_lieu);');
drop function public.gestion_ajouter_membre(uuid, uuid, text);
select pg_temp.retouche('public.gestion_modifier_membre(uuid, uuid, text, boolean)',
  'p_actif boolean)', 'p_actif boolean, p_lieu text default null)', 'p_role, p_actif);', 'p_role, p_actif, p_lieu);');
drop function public.gestion_modifier_membre(uuid, uuid, text, boolean);
revoke execute on function public.gestion_ajouter_membre(uuid, uuid, text, text), public.gestion_modifier_membre(uuid, uuid, text, boolean, text) from public, anon;
grant  execute on function public.gestion_ajouter_membre(uuid, uuid, text, text), public.gestion_modifier_membre(uuid, uuid, text, boolean, text) to authenticated, service_role;

select pg_temp.retouche('public.console_ajouter_membre(uuid, uuid, uuid, text)',
  'p_role text)', 'p_role text, p_lieu text default null)', 'p_user_id, p_role);', 'p_user_id, p_role, p_lieu);');
drop function public.console_ajouter_membre(uuid, uuid, uuid, text);
select pg_temp.retouche('public.console_modifier_membre(uuid, uuid, uuid, text, boolean)',
  'p_actif boolean)', 'p_actif boolean, p_lieu text default null)', 'p_role, p_actif);', 'p_role, p_actif, p_lieu);');
drop function public.console_modifier_membre(uuid, uuid, uuid, text, boolean);
revoke execute on function public.console_ajouter_membre(uuid, uuid, uuid, text, text), public.console_modifier_membre(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated;
grant  execute on function public.console_ajouter_membre(uuid, uuid, uuid, text, text), public.console_modifier_membre(uuid, uuid, uuid, text, boolean, text) to service_role;

-- Les listes de l'équipe disent où chacun travaille.
select pg_temp.retouche('public.gestion_equipe(uuid)',
  '''depuis'', m.created_at,', '''lieu_id'', m.lieu_id, ''depuis'', m.created_at,');
select pg_temp.retouche('public.console_equipe(uuid)',
  '''depuis'', m.created_at,', '''lieu_id'', m.lieu_id, ''depuis'', m.created_at,');

-- Retirer un lieu où quelqu'un travaille : dire qui, plutôt que d'ouvrir toute la boutique à cette personne.
select pg_temp.retouche('public.gestion_retirer_lieu(uuid, uuid)',
  E'  delete from public.lieux_stock x',
  E'  if exists (select 1 from plateforme.membres m where m.boutique_id = p_boutique_id and m.lieu_id = p_lieu_id and m.actif) then\n'
  || E'    raise exception ''% ne travaille qu''''à ce lieu : changez son lieu d''''abord (Équipe)'',\n'
  || E'      (select string_agg(u.email::text, '', '' order by u.email) from plateforme.membres m join auth.users u on u.id = m.user_id where m.boutique_id = p_boutique_id and m.lieu_id = p_lieu_id and m.actif)\n'
  || E'      using errcode = ''check_violation'', hint = ''equipe'';\n'
  || E'  end if;\n'
  || E'  -- (quelqu''un qui n''a plus accès : son ancien lieu ne retient rien)\n'
  || E'  update plateforme.membres set lieu_id = null where boutique_id = p_boutique_id and lieu_id = p_lieu_id;\n'
  || E'  delete from public.lieux_stock x');

-- Ce que l'écran sait de la personne : son lieu.
drop function public.mes_acces();
create function public.mes_acces()
returns table(boutique_id uuid, slug text, nom text, statut text, role text, support_jusqu_a timestamptz, support_motif text, demonstration boolean,
              restreint boolean, plusieurs_lieux boolean, lieu_id uuid, lieu text)
language sql
stable
security definer
set search_path = ''
as $$
  -- restreint : la préparation d'une boutique qui l'a limitée aux commandes, au catalogue et au stock.
  -- plusieurs_lieux : son stock est rangé en deux lieux au moins (les rôles de magasin s'y proposent).
  -- lieu : le seul où travaille cette personne (null : tous).
  select b.id, b.slug, b.nom, b.statut::text, m.role::text, null::timestamptz, null::text, b.demonstration,
         m.role = 'preparateur' and private.preparation_restreinte(b.id), private.choix_lieux(b.id) is not null,
         l.id, l.nom
  from plateforme.membres m
  join plateforme.boutiques b on b.id = m.boutique_id
  left join public.lieux_stock l on l.boutique_id = b.id and l.id = m.lieu_id and m.role::text = any (private.roles_dexecution()) and private.lieux_actifs(b.id)
  where m.user_id = auth.uid() and m.actif
  union all
  select b.id, b.slug, b.nom, b.statut::text, s.role::text, s.expire_le, s.motif, b.demonstration, false, private.choix_lieux(b.id) is not null, null, null
  from plateforme.acces_support s
  join plateforme.boutiques b on b.id = s.boutique_id
  where s.user_id = auth.uid() and s.ferme_le is null and s.expire_le > now()
    and exists (select 1 from plateforme.administrateurs a where a.user_id = s.user_id)
    and not exists (select 1 from plateforme.membres m
                     where m.boutique_id = s.boutique_id and m.user_id = s.user_id and m.actif)
  order by 3;
$$;
revoke execute on function public.mes_acces() from public, anon;
grant execute on function public.mes_acces() to authenticated, service_role;
