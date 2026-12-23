-- =====================================================================
-- SkanEcom · envoyer le livreur reprendre une pièce (bêta, Slim S031, Hajer H032)
-- =====================================================================
-- Hajer rend un plaid : le livreur doit passer le reprendre et lui rendre 95
-- dinars. Rien n'existait, sauf contre une autre pièce. Slim a créé une fausse
-- commande à 0 dinar (un bocal offert), « REPRENDRE le plaid et LUI RENDRE 95
-- DINARS » écrit dans l'adresse ; et Hajer a vu dans son compte une commande
-- qu'elle n'avait pas passée.
--
--   · public.commande_reprises : ce que le livreur va chercher chez le client,
--     pourquoi, et ce qu'il lui remet en espèces. Ni le stock ni l'argent ne
--     bougent : c'est le retour, à l'arrivée de la pièce, qui les bouge ;
--   · gestion_envoyer_reprendre / gestion_annuler_reprise ; gestion_reprises :
--     celles d'une commande, ou toutes celles à faire (le bordereau, la tournée) ;
--   · le retour enregistré la ferme tout seul ; « À faire » la compte d'ici là ;
--   · le client lit sur sa commande que le livreur passe, et ce qu'il lui rend.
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

create table public.commande_reprises (
  id                uuid primary key default gen_random_uuid(),
  boutique_id       uuid not null references plateforme.boutiques (id) on delete cascade,
  commande_id       uuid not null,
  -- Ce qui revient : [{"ligne_id": …, "quantite": …}], relu ligne à ligne à l'écriture.
  lignes            jsonb not null check (jsonb_typeof(lignes) = 'array' and jsonb_array_length(lignes) > 0),
  raison            text not null check (raison in ('taille', 'defaut', 'erreur', 'avis', 'autre')),
  -- Ce que le livreur remet au client, en espèces ; 0 : la boutique rembourse après, ou rien n'est rendu.
  a_rendre_millimes bigint not null default 0 check (a_rendre_millimes >= 0),
  consigne          text check (char_length(consigne) between 1 and 200),
  auteur_id         uuid references auth.users (id) on delete set null,
  cree_le           timestamptz not null default now(),
  close_le          timestamptz,
  issue             text check (issue in ('revenue', 'annulee')),
  unique (boutique_id, id),
  constraint commande_reprises_close check ((close_le is null) = (issue is null)),
  constraint commande_reprises_commande_fk foreign key (boutique_id, commande_id) references public.commandes (boutique_id, id) on delete cascade
);
comment on table public.commande_reprises is 'Le livreur va reprendre une pièce chez le client, sans en porter une autre : quoi, pourquoi, et ce qu''il lui rend en espèces. Fermée par le retour enregistré, ou annulée.';
create unique index commande_reprises_ouverte on public.commande_reprises (commande_id) where close_le is null;
create index commande_reprises_boutique on public.commande_reprises (boutique_id, cree_le) where close_le is null;
create index commande_reprises_commande on public.commande_reprises (boutique_id, commande_id);
create trigger commande_reprises_boutique_immuable before update of boutique_id on public.commande_reprises
  for each row execute function private.boutique_immuable();
alter table public.commande_reprises enable row level security;
-- Aucune règle : elle se lit et s'écrit par les fonctions seules.
revoke insert, update, delete, truncate on public.commande_reprises from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Les pièces, en clair
-- ---------------------------------------------------------------------
create function private.pieces_de_reprise(p_r public.commande_reprises)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('ligne_id', l.id, 'nom', l.produit_nom, 'libelle', nullif(l.variante_libelle, ''), 'sku', l.sku, 'quantite', x.quantite) order by l.created_at, l.id), '[]'::jsonb)
    from jsonb_to_recordset(p_r.lignes) x(ligne_id uuid, quantite integer)
    join public.commande_lignes l on l.boutique_id = p_r.boutique_id and l.commande_id = p_r.commande_id and l.id = x.ligne_id
$$;
revoke execute on function private.pieces_de_reprise(public.commande_reprises) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. L'envoyer, l'annuler
-- ---------------------------------------------------------------------
create function public.gestion_envoyer_reprendre(p_boutique_id uuid, p_numero text, p_lignes jsonb, p_raison text, p_rendre_millimes bigint default 0, p_consigne text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c        public.commandes;
  v_r        public.commande_reprises;
  v_l        record;
  v_lignes   jsonb := '[]'::jsonb;
  v_rendre   bigint := coalesce(p_rendre_millimes, 0);
  v_plafond  bigint;
  v_consigne text := nullif(btrim(regexp_replace(coalesce(p_consigne, ''), '\s+', ' ', 'g')), '');
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, private.saisie_roles(), 'livree');
  if v_c.livraison_ligne1 is null or v_c.livraison_ville is null then
    raise exception 'Cette commande n''a pas d''adresse : le client rapporte la pièce au magasin' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if exists (select 1 from public.commande_reprises r where r.commande_id = v_c.id and r.close_le is null) then
    raise exception 'Un livreur doit déjà passer chez ce client : annulez d''abord cette reprise' using errcode = 'check_violation', hint = 'deja';
  end if;
  if p_raison is null or p_raison not in ('taille', 'defaut', 'erreur', 'avis', 'autre') then
    raise exception 'Dites pourquoi la pièce revient' using errcode = 'check_violation', hint = 'raison';
  end if;
  if char_length(coalesce(v_consigne, '')) > 200 then
    raise exception 'Le mot pour le livreur compte 200 caractères au plus' using errcode = 'check_violation', hint = 'consigne';
  end if;
  -- Ce qui revient : des pièces de cette commande, encore chez le client.
  for v_l in
    select d.ligne_id, d.quantite, l.id, l.produit_nom,
           l.quantite - coalesce((select sum(t.quantite) from public.commande_retours t where t.boutique_id = l.boutique_id and t.ligne_id = l.id), 0) as reste
      from (select (x ->> 'ligne_id')::uuid as ligne_id, sum((x ->> 'quantite')::integer)::integer as quantite
              from jsonb_array_elements(case when jsonb_typeof(p_lignes) = 'array' then p_lignes else '[]' end) x
             where coalesce((x ->> 'quantite')::integer, 0) > 0 group by 1) d
      left join public.commande_lignes l on l.boutique_id = p_boutique_id and l.commande_id = v_c.id and l.id = d.ligne_id
  loop
    if v_l.id is null then
      raise exception 'Cette ligne n''est pas dans la commande' using errcode = 'no_data_found', hint = 'ligne';
    end if;
    if v_l.quantite > v_l.reste then
      raise exception '« % » : % pièce(s) au plus peu(ven)t encore revenir', v_l.produit_nom, v_l.reste using errcode = 'check_violation', hint = 'quantite';
    end if;
    v_lignes := v_lignes || jsonb_build_object('ligne_id', v_l.ligne_id, 'quantite', v_l.quantite);
  end loop;
  if v_lignes = '[]'::jsonb then
    raise exception 'Indiquez au moins une pièce à reprendre' using errcode = 'check_violation', hint = 'lignes';
  end if;
  -- Ce que le livreur remet : jamais plus que ce que le client a payé (les règles du retour, qui l'enregistrera).
  if v_rendre < 0 then
    raise exception 'Le montant rendu est invalide' using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_rendre > 0 and v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 then
    raise exception 'Il n''a encore rien réglé : le livreur n''a rien à lui rendre' using errcode = 'check_violation', hint = 'montant';
  end if;
  v_plafond := v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes;
  if v_rendre > v_plafond then
    raise exception 'On ne rend pas plus que la commande : % au plus', private.montant_lisible(v_plafond) using errcode = 'check_violation', hint = 'montant';
  end if;

  insert into public.commande_reprises (boutique_id, commande_id, lignes, raison, a_rendre_millimes, consigne, auteur_id)
  values (p_boutique_id, v_c.id, v_lignes, p_raison, v_rendre, v_consigne, private.auteur()) returning * into v_r;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut,
          left('Le livreur va reprendre ' || private.pieces_en_clair(private.pieces_de_reprise(v_r)) || case when v_rendre > 0 then ' et rendre ' || private.montant_lisible(v_rendre) || ' au client' else '' end, 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.reprise', v_c.numero, null,
    jsonb_build_object('quoi', left(private.pieces_en_clair(private.pieces_de_reprise(v_r)), 400), 'raison', p_raison, 'a_rendre_millimes', v_rendre));
  return jsonb_build_object('ok', true, 'numero', v_c.numero);
end;
$$;
revoke execute on function public.gestion_envoyer_reprendre(uuid, text, jsonb, text, bigint, text) from public, anon;
grant execute on function public.gestion_envoyer_reprendre(uuid, text, jsonb, text, bigint, text) to authenticated;

create function public.gestion_annuler_reprise(p_boutique_id uuid, p_numero text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.commandes;
  v_r public.commande_reprises;
begin
  v_c := private.commande_a_gerer(p_boutique_id, p_numero, private.saisie_roles(), null);
  update public.commande_reprises r set close_le = now(), issue = 'annulee' where r.boutique_id = p_boutique_id and r.commande_id = v_c.id and r.close_le is null returning * into v_r;
  -- Déjà fermée (deux clics, un collègue) : rien à refaire.
  if not found then return jsonb_build_object('ok', true, 'deja', true, 'numero', v_c.numero); end if;
  insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
  values (p_boutique_id, v_c.id, v_c.statut, v_c.statut, left('Le livreur ne passe plus reprendre ' || private.pieces_en_clair(private.pieces_de_reprise(v_r)), 500), private.auteur());
  perform private.console_trace(auth.uid(), p_boutique_id, 'commande.reprise_annulee', v_c.numero, null, jsonb_build_object('quoi', left(private.pieces_en_clair(private.pieces_de_reprise(v_r)), 400)));
  return jsonb_build_object('ok', true, 'deja', false, 'numero', v_c.numero);
end;
$$;
revoke execute on function public.gestion_annuler_reprise(uuid, text) from public, anon;
grant execute on function public.gestion_annuler_reprise(uuid, text) to authenticated;

-- La pièce est revenue (un retour, ou finalement un échange) : la reprise est faite.
create function private.reprise_faite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.commande_reprises r set close_le = now(), issue = 'revenue' where r.boutique_id = new.boutique_id and r.commande_id = new.commande_id and r.close_le is null;
  return null;
end;
$$;
revoke execute on function private.reprise_faite() from public, anon, authenticated, service_role;
create trigger commande_retours_reprise after insert on public.commande_retours for each row execute function private.reprise_faite();

-- ---------------------------------------------------------------------
-- 3. Les lire : la fiche, le bordereau, la tournée
-- ---------------------------------------------------------------------
create function public.gestion_reprises(p_boutique_id uuid, p_numero text default null, p_lieu uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id, private.roles_du_volet('commandes'));
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'numero', c.numero, 'cree_le', r.cree_le, 'raison', r.raison, 'a_rendre_millimes', r.a_rendre_millimes, 'consigne', r.consigne,
             'pieces', private.pieces_de_reprise(r),
             'nom', coalesce(c.livraison_nom, c.contact_nom), 'telephone', coalesce(c.livraison_telephone, c.contact_telephone),
             'commande_par', case when coalesce(c.livraison_nom, c.livraison_telephone) is not null then jsonb_build_object('nom', c.contact_nom, 'telephone', c.contact_telephone) end,
             'ligne1', c.livraison_ligne1, 'ligne2', c.livraison_ligne2, 'ville', c.livraison_ville,
             'gouvernorat', coalesce(g.nom_fr, c.livraison_gouvernorat), 'code_postal', c.livraison_code_postal,
             'auteur', (select coalesce(u.raw_user_meta_data ->> 'nom', u.email) from auth.users u where u.id = r.auteur_id))
           order by r.cree_le, c.numero)
      from public.commande_reprises r
      join public.commandes c on c.boutique_id = r.boutique_id and c.id = r.commande_id
      left join public.gouvernorats g on g.code = c.livraison_gouvernorat
     where r.boutique_id = p_boutique_id and r.close_le is null and private.a_ma_portee(c.boutique_id, c.lieu_id)
       and (p_numero is null or c.numero = p_numero) and (p_lieu is null or c.lieu_id = p_lieu)), '[]'::jsonb);
end;
$$;
revoke execute on function public.gestion_reprises(uuid, text, uuid) from public, anon;
grant execute on function public.gestion_reprises(uuid, text, uuid) to authenticated;

-- « À faire » : une pièce que le livreur doit rapporter.
select pg_temp.retouche('public.gestion_suites(uuid)',
  'select ''echange_a_regler'', c.numero',
  'select ''reprise'', c.numero, r.cree_le from public.commande_reprises r join miennes c on c.id = r.commande_id where r.boutique_id = p_boutique_id and r.close_le is null
      union all
      select ''echange_a_regler'', c.numero');

-- ---------------------------------------------------------------------
-- 4. Le client le lit sur sa commande
-- ---------------------------------------------------------------------
create function private.reprise_pour_acheteur(p_c public.commandes)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('reprise', (
    select jsonb_build_object('pieces', (select jsonb_agg(x - 'ligne_id' - 'sku') from jsonb_array_elements(private.pieces_de_reprise(r)) x), 'a_rendre_millimes', r.a_rendre_millimes)
      from public.commande_reprises r where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id and r.close_le is null))
$$;
revoke execute on function private.reprise_pour_acheteur(public.commandes) from public, anon, authenticated;
select pg_temp.retouche('private.commande_pour_acheteur(uuid, uuid)',
  '|| private.echange_pour_acheteur(c)', '|| private.echange_pour_acheteur(c) || private.reprise_pour_acheteur(c)');

-- L'export du départ l'emporte avec les commandes.
select pg_temp.retouche('private.export_tables()', 'commande_prevenances,', 'commande_prevenances,commande_reprises,');
