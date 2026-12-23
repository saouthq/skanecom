-- =====================================================================
-- SkanEcom — RETIRER DANS PLUSIEURS MAGASINS (alpha, Mourad, N009)
-- =====================================================================
--
-- Mourad a deux magasins, Sfax et Gabès. Le stock sait les compter chacun à part
-- (réglage stock.lieux), mais le retrait n'a qu'une adresse : « Un artisan de
-- Gabès ne fera pas 140 km. » Un lieu de stock peut désormais être un magasin de
-- retrait : son adresse, ses horaires, son téléphone, son temps de préparation.
--
-- LA RÈGLE. Dès qu'un lieu est ouvert au retrait, ce sont ces magasins que
-- l'acheteur voit. Aucun lieu ouvert (ou un seul stock) : les réglages retrait.*
-- continuent, à l'identique. private.retrait_propose reste la question posée
-- partout ; private.magasins_ouverts donne la liste.
--
-- CE QUE CHAQUE MAGASIN DIT AU PANIER, et qui ne ment pas : on compte les articles
-- que CE magasin ne peut pas servir en entier avec ses propres pièces.
--   · aucun : la commande est prête dans son délai de préparation ;
--   · un ou plusieurs : ils viennent d'un autre lieu, la commande est prête dans
--     le délai « s'il faut faire venir une pièce », que le commerçant fixe.
-- Une fois la commande passée, le délai se relit sur les pièces réellement prises
-- (stock_mouvement_lieux) : si le dernier exemplaire de Gabès est parti entre-temps,
-- la page de fin l'annonce.
--
-- LA COMMANDE garde le magasin choisi : commandes.lieu_id, et commandes.magasin
-- (son nom et son adresse au moment de l'achat, pour les commandes d'un magasin
-- fermé depuis). Une commande sans `magasin` se retire à l'adresse des réglages.


-- ---------------------------------------------------------------------
-- Un lieu ouvert au retrait
-- ---------------------------------------------------------------------
alter table public.lieux_stock
  add column retrait                boolean  not null default false,
  add column adresse                text     constraint lieux_stock_adresse check (char_length(adresse) between 3 and 200),
  add column ville                  text     constraint lieux_stock_ville check (char_length(ville) between 2 and 80),
  add column gouvernorat            text     references public.gouvernorats (code),
  add column telephone              text     constraint lieux_stock_telephone check (telephone ~ '^\+216[0-9]{8}$'),
  add column horaires               text     constraint lieux_stock_horaires check (char_length(horaires) between 2 and 200),
  add column delai_heures           smallint not null default 24 constraint lieux_stock_delai check (delai_heures between 1 and 720),
  add column delai_transfert_heures smallint not null default 48,
  add constraint lieux_stock_delai_transfert check (delai_transfert_heures between delai_heures and 720),
  add constraint lieux_stock_retrait_adresse check (not retrait or (adresse is not null and ville is not null));
comment on column public.lieux_stock.retrait is
  'Les clients peuvent y retirer leur commande (module retrait_magasin). Dès qu''un lieu l''est, les réglages retrait.* ne servent plus.';
comment on column public.lieux_stock.delai_transfert_heures is
  'Le délai annoncé quand un article vient d''un autre lieu ; jamais plus court que delai_heures.';

-- Les lieux servent-ils ? Le réglage allumé, et au moins un lieu nommé.
create function private.lieux_actifs(p_boutique_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.lieux_stock x where x.boutique_id = p_boutique_id)
     and coalesce((private.reglage(p_boutique_id, 'stock.lieux') #>> '{}')::boolean, false);
$$;
revoke execute on function private.lieux_actifs(uuid) from public, anon, authenticated;

-- Un lieu, tel qu'il se lit comme magasin (mêmes noms que private.magasin, plus les siens).
create function private.magasin_du_lieu(p_l public.lieux_stock)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_l.id, 'nom', p_l.nom, 'adresse', p_l.adresse, 'ville', p_l.ville,
    'gouvernorat', (select g.nom_fr from public.gouvernorats g where g.code = p_l.gouvernorat),
    'telephone', p_l.telephone, 'horaires', p_l.horaires,
    'delai_heures', p_l.delai_heures, 'delai_transfert_heures', p_l.delai_transfert_heures);
$$;
revoke execute on function private.magasin_du_lieu(public.lieux_stock) from public, anon, authenticated;

-- Les magasins de retrait de la boutique, dans son ordre ; null : aucun lieu ouvert (les réglages retrait.*).
create function private.magasins_ouverts(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.lieux_actifs(p_boutique_id) then (
    select jsonb_agg(private.magasin_du_lieu(x) order by x.position, x.created_at)
      from public.lieux_stock x where x.boutique_id = p_boutique_id and x.retrait) end;
$$;
revoke execute on function private.magasins_ouverts(uuid) from public, anon, authenticated;

-- Le retrait que la boutique propose : son premier magasin ouvert, sinon l'adresse des réglages.
create or replace function private.retrait_propose(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from plateforme.modules_actifs ma
                            where ma.boutique_id = p_boutique_id and ma.module = 'retrait_magasin' and ma.actif)
              then coalesce(private.magasins_ouverts(p_boutique_id) -> 0, private.magasin(p_boutique_id)) end
$$;

-- Ce que chaque magasin a pour ce panier : le nombre d'articles à y faire venir d'un autre lieu, et le
-- délai qui en découle. Les lignes sont celles d'un chiffrage ; une précommande attend son arrivage de
-- toute façon, une ligne indisponible a son propre message : ni l'une ni l'autre ne comptent.
create function private.magasins_du_panier(p_boutique_id uuid, p_lignes jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with demandees as (
    select (l ->> 'variante_id')::uuid as variante_id, sum((l ->> 'quantite')::integer)::integer as quantite
      from jsonb_array_elements(case when jsonb_typeof(p_lignes) = 'array' then p_lignes else '[]'::jsonb end) l
     where coalesce((l ->> 'disponible')::boolean, false) and jsonb_typeof(l -> 'precommande') is distinct from 'object'
     group by 1
  )
  select jsonb_agg(private.magasin_du_lieu(x) || jsonb_build_object(
           'a_faire_venir', m.n,
           'pret_heures', case when m.n = 0 then x.delai_heures else x.delai_transfert_heures end)
         order by x.position, x.created_at)
    from public.lieux_stock x
    cross join lateral (
      select count(*)::integer as n
        from demandees d
        left join public.stock_lieux s on s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.variante_id = d.variante_id
       where coalesce(s.quantite, 0) < d.quantite) m
   where x.boutique_id = p_boutique_id and x.retrait;
$$;
revoke execute on function private.magasins_du_panier(uuid, jsonb) from public, anon, authenticated;

-- Le chiffrage, complété des magasins (et rien d'ajouté sans magasin ouvert, ou sans le module).
create function private.avec_magasins(p_boutique_id uuid, p_devis jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.magasins_ouverts(p_boutique_id) is not null and private.retrait_propose(p_boutique_id) is not null
              then p_devis || jsonb_build_object('magasins', private.magasins_du_panier(p_boutique_id, p_devis -> 'lignes'))
              else p_devis end;
$$;
revoke execute on function private.avec_magasins(uuid, jsonb) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- La commande sait dans quel magasin elle se retire
-- ---------------------------------------------------------------------
alter table public.commandes
  add column lieu_id uuid,
  add column magasin jsonb,
  add constraint commandes_lieu_fk foreign key (boutique_id, lieu_id)
    references public.lieux_stock (boutique_id, id) on delete set null (lieu_id),
  add constraint commandes_magasin_retrait check (magasin is null or mode_livraison = 'retrait');
create index commandes_lieu_idx on public.commandes (boutique_id, lieu_id, created_at desc) where lieu_id is not null;
comment on column public.commandes.lieu_id is 'Le lieu de stock de la commande : le magasin où elle se retire.';
comment on column public.commandes.magasin is
  'Le magasin de retrait choisi, tel qu''il était à la commande (relu sur le lieu tant qu''il existe) ; null : l''adresse des réglages retrait.*.';

-- Le magasin choisi par l'acheteur ou par l'équipe. Un seul ouvert : rien à choisir.
create function private.magasin_choisi(p_boutique_id uuid, p_mode text, p_choix text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ouverts jsonb;
  v_choix   text := nullif(btrim(coalesce(p_choix, '')), '');
begin
  if p_mode is distinct from 'retrait' then return null; end if;
  v_ouverts := private.magasins_ouverts(p_boutique_id);
  if v_ouverts is null then return null; end if;
  if v_choix is null and jsonb_array_length(v_ouverts) = 1 then
    return (v_ouverts #>> '{0,id}')::uuid;
  elsif v_choix is null then
    raise exception 'Choisissez le magasin où retirer la commande' using errcode = 'check_violation', hint = 'magasin';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_ouverts) m where m ->> 'id' = v_choix) then
    raise exception 'Ce magasin ne propose plus le retrait : choisissez-en un autre' using errcode = 'check_violation', hint = 'magasin';
  end if;
  return v_choix::uuid;
end;
$$;
revoke execute on function private.magasin_choisi(uuid, text, text) from public, anon, authenticated;

-- Le magasin s'écrit sur la commande (le lieu ouvert au retrait qu'elle a pris).
create function private.commande_note_magasin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mode_livraison = 'retrait' and new.lieu_id is not null then
    new.magasin := coalesce((select private.magasin_du_lieu(x) from public.lieux_stock x
                              where x.boutique_id = new.boutique_id and x.id = new.lieu_id
                                and (x.retrait or (new.sur_place and x.adresse is not null and x.ville is not null))), new.magasin);
  end if;
  return new;
end;
$$;
revoke execute on function private.commande_note_magasin() from public, anon, authenticated;
create trigger commandes_note_magasin before insert or update of lieu_id on public.commandes
  for each row execute function private.commande_note_magasin();

-- Où cette commande se retire, et dans quel délai : le lieu d'aujourd'hui (ses horaires ont pu changer), à
-- défaut ce que la commande en a gardé ; sans magasin, l'adresse des réglages, comme avant. Le délai suit les
-- pièces réellement prises : une seule venue d'un autre lieu, et c'est le délai « s'il faut faire venir ».
create function private.magasin_de_commande(p_c public.commandes)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_m      jsonb;
  v_ailleurs integer;
begin
  if p_c.mode_livraison <> 'retrait' then return null; end if;
  if p_c.magasin is null then return private.magasin(p_c.boutique_id); end if;
  select private.magasin_du_lieu(x) into v_m from public.lieux_stock x
   where x.boutique_id = p_c.boutique_id and x.id = p_c.lieu_id and x.adresse is not null and x.ville is not null;
  v_m := coalesce(v_m, p_c.magasin);
  select count(*)::integer into v_ailleurs from (
    select m.variante_id
      from public.stock_mouvements m
      join public.stock_mouvement_lieux ml on ml.boutique_id = m.boutique_id and ml.mouvement_id = m.id
     where m.boutique_id = p_c.boutique_id and m.commande_id = p_c.id and ml.lieu_id is distinct from p_c.lieu_id
     group by m.variante_id, ml.lieu_id having sum(ml.delta) < 0) a;
  return v_m || jsonb_build_object('a_faire_venir', v_ailleurs,
    'delai_heures', case when v_ailleurs = 0 then (v_m ->> 'delai_heures')::integer else (v_m ->> 'delai_transfert_heures')::integer end);
end;
$$;
revoke execute on function private.magasin_de_commande(public.commandes) from public, anon, authenticated;
-- (les pièces d'une commande se cherchent par la commande : la fiche, la page de fin et le suivi les lisent)
create index stock_mouvements_commande_idx on public.stock_mouvements (boutique_id, commande_id) where commande_id is not null;


-- ---------------------------------------------------------------------
-- Tous les lecteurs du retrait
-- ---------------------------------------------------------------------
-- D'autres chantiers récrivent peut-être les mêmes fonctions en ce moment : on remplace ici une phrase dans la
-- version en place, au lieu de recopier la fonction entière (et de défaire leur travail). Une phrase absente,
-- ou trouvée deux fois, arrête la migration.
create or replace function pg_temp.retouche(p_fonction text, variadic p_avant_apres text[])
returns void
language plpgsql
as $$
declare
  v_corps text := pg_get_functiondef(p_fonction::regprocedure);
  v_avant text;
  v_fois  integer;
begin
  -- Les phrases vont par deux : ce qu'on remplace, ce qu'on met à la place.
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

-- Le cadre de la vitrine : les magasins, seulement s'il y en a d'ouverts.
select pg_temp.retouche('private.cadre_boutique(uuid)',
  $a$'conseils', (select count(*) from public.conseils c where c.boutique_id = b.id and c.publie)
  )$a$,
  $b$'conseils', (select count(*) from public.conseils c where c.boutique_id = b.id and c.publie)
  )
  -- Ses magasins de retrait, quand un lieu de stock est ouvert au retrait (…_magasins_retrait).
  || case when private.magasins_ouverts(b.id) is not null and private.retrait_propose(b.id) is not null
          then jsonb_build_object('magasins', private.magasins_ouverts(b.id)) else '{}'::jsonb end$b$);

-- Le tunnel : ce que chaque magasin a pour ce panier.
select pg_temp.retouche('public.devis_commande(uuid,jsonb,text,text,text)',
  $a$return private.devis_stock_public(p_boutique_id, private.applique_code($a$,
  $b$return private.avec_magasins(p_boutique_id, private.devis_stock_public(p_boutique_id, private.applique_code($b$,
  $a$p_code, v_client, v_tel));$a$, $b$p_code, v_client, v_tel)));$b$);
select pg_temp.retouche('public.chiffre_devis(uuid,text,text,text)',
  $a$return v_res || jsonb_build_object('devis',$a$,
  $b$return private.avec_magasins(p_boutique_id, v_res) || jsonb_build_object('devis',$b$);

-- La commande passée : le magasin choisi (celui d'un devis accepté passe par ici aussi).
select pg_temp.retouche('public.passer_commande(uuid,text,jsonb,jsonb,jsonb,bigint,text,text,text)',
  $a$  v_article   text;
begin$a$,
  $b$  v_article   text;
  v_magasin   uuid;
begin$b$,
  $a$    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
$a$,
  $b$    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
    v_magasin := private.magasin_choisi(p_boutique_id, v_mode, v_adresse ->> 'magasin');
$b$,
  $a$transporteur, note_client, jeton_suivi_hash, conditions_acceptees)$a$,
  $b$transporteur, note_client, jeton_suivi_hash, conditions_acceptees, lieu_id)$b$,
  $a$'retour_frais', private.reglage(p_boutique_id, 'legal.retour_frais') #>> '{}'))$a$,
  $b$'retour_frais', private.reglage(p_boutique_id, 'legal.retour_frais') #>> '{}'), v_magasin)$b$);

-- La page de fin et le suivi, « Mes commandes », la fiche du backoffice.
select pg_temp.retouche('public.commande_suivie(uuid,text,text)',
  $a$case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end$a$, $b$private.magasin_de_commande(c)$b$);
select pg_temp.retouche('private.commande_pour_acheteur(uuid,uuid)',
  $a$case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end$a$, $b$private.magasin_de_commande(c)$b$);
select pg_temp.retouche('public.gestion_commande(uuid,text)',
  $a$case when c.mode_livraison = 'retrait' then private.magasin(c.boutique_id) end$a$, $b$private.magasin_de_commande(c)$b$);

-- Les e-mails et les messages : le magasin choisi. À l'adresse des réglages, ils ne changent pas (null).
select pg_temp.retouche('public.courriels_commandes_file(uuid,integer)',
  $a$'cree_le', v_c.created_at),$a$,
  $b$'cree_le', v_c.created_at, 'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end),$b$);
select pg_temp.retouche('public.messages_commandes_file(uuid,integer)',
  $a$'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi));$a$,
  $b$'transporteur', v_c.transporteur, 'numero_suivi', v_c.numero_suivi,
                                     'magasin', case when v_c.magasin is not null then private.magasin_de_commande(v_c) end));$b$);

-- Le module n'attend plus l'adresse des réglages quand un lieu est ouvert.
select pg_temp.retouche('private.module_manque(uuid,text)',
  $a$      case when coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.adresse') #>> '{}'), ''), '') = ''
             or coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.ville') #>> '{}'), ''), '') = ''$a$,
  $b$      case when private.magasins_ouverts(p_boutique_id) is null
            and (coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.adresse') #>> '{}'), ''), '') = ''
             or coalesce(nullif(btrim(private.reglage(p_boutique_id, 'retrait.ville') #>> '{}'), ''), '') = '')$b$);

-- La saisie par l'équipe : la liste des magasins, ce que chacun a pour la commande, et le choix gardé.
select pg_temp.retouche('public.gestion_saisie(uuid)',
  $a$'retrait', private.retrait_propose(p_boutique_id),$a$,
  $b$'retrait', private.retrait_propose(p_boutique_id),
    'magasins', case when private.retrait_propose(p_boutique_id) is not null then private.magasins_ouverts(p_boutique_id) end,$b$);
select pg_temp.retouche('public.gestion_chiffrer_saisie(uuid,text,jsonb,jsonb,jsonb)',
  $a$return private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements);$a$,
  $b$return private.avec_magasins(p_boutique_id, private.chiffre_saisie(p_boutique_id, v_client_id, p_lignes, p_livraison, p_ajustements));$b$);
select pg_temp.retouche('public.gestion_saisir_commande(uuid,text,text,jsonb,jsonb,jsonb,jsonb,boolean,text,bigint)',
  $a$  v_statut    text;
begin$a$,
  $b$  v_statut    text;
  v_magasin   uuid;
begin$b$,
  $a$    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
$a$,
  $b$    v_ligne1 := null; v_ligne2 := null; v_ville := null; v_gouv := null; v_cp := null;
    v_magasin := private.magasin_choisi(p_boutique_id, v_mode, v_adresse ->> 'magasin');
$b$,
  $a$total_millimes, transporteur, note_interne)$a$, $b$total_millimes, transporteur, note_interne, lieu_id)$b$,
  $a$    v_note)
  returning * into v_commande;$a$, $b$    v_note, v_magasin)
  returning * into v_commande;$b$);


-- ---------------------------------------------------------------------
-- Régler un lieu : son retrait
-- ---------------------------------------------------------------------
create or replace function public.gestion_lieux(p_boutique_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.catalogue_exige(p_boutique_id);
  return jsonb_build_object(
    'actif', coalesce((private.reglage(p_boutique_id, 'stock.lieux') #>> '{}')::boolean, false),
    -- Le retrait en magasin est-il ouvert à cette boutique, et l'adresse de ses réglages (reprise au premier magasin).
    'retrait_module', exists (select 1 from plateforme.modules_actifs ma
                               where ma.boutique_id = p_boutique_id and ma.module = 'retrait_magasin' and ma.actif),
    'retrait_reglages', private.magasin(p_boutique_id),
    'lieux', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'nom', x.nom, 'sert_les_commandes', x.sert_les_commandes, 'recoit_les_arrivages', x.recoit_les_arrivages,
               'retrait', x.retrait, 'adresse', x.adresse, 'ville', x.ville, 'gouvernorat', x.gouvernorat, 'telephone', x.telephone,
               'horaires', x.horaires, 'delai_heures', x.delai_heures, 'delai_transfert_heures', x.delai_transfert_heures,
               'pieces', (select coalesce(sum(s.quantite), 0)::int from public.stock_lieux s where s.boutique_id = x.boutique_id and s.lieu_id = x.id),
               'references', (select count(*)::int from public.stock_lieux s where s.boutique_id = x.boutique_id and s.lieu_id = x.id and s.quantite > 0))
             order by x.position, x.created_at)
        from public.lieux_stock x where x.boutique_id = p_boutique_id), '[]'::jsonb));
end;
$$;

-- Ouvrir (ou fermer) le retrait d'un lieu, avec ce que l'acheteur lira.
create function public.gestion_regler_retrait_lieu(p_boutique_id uuid, p_lieu_id uuid, p_ouvert boolean, p_retrait jsonb default '{}')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r         jsonb := case when jsonb_typeof(p_retrait) = 'object' then p_retrait else '{}'::jsonb end;
  v_l         public.lieux_stock;
  v_adresse   text := nullif(btrim(coalesce(v_r ->> 'adresse', '')), '');
  v_ville     text := nullif(btrim(coalesce(v_r ->> 'ville', '')), '');
  v_gouv      text := nullif(btrim(coalesce(v_r ->> 'gouvernorat', '')), '');
  v_tel       text := nullif(btrim(coalesce(v_r ->> 'telephone', '')), '');
  v_horaires  text := nullif(btrim(coalesce(v_r ->> 'horaires', '')), '');
  v_delai     text := nullif(btrim(coalesce(v_r ->> 'delai_heures', '')), '');
  v_transfert text := nullif(btrim(coalesce(v_r ->> 'delai_transfert_heures', '')), '');
  v_ici       integer;
  v_venir     integer;
begin
  perform private.catalogue_exige(p_boutique_id, '{proprietaire,admin}');
  select * into v_l from public.lieux_stock x where x.boutique_id = p_boutique_id and x.id = p_lieu_id for update;
  if not found then
    raise exception 'Lieu de stock introuvable' using errcode = 'no_data_found', hint = 'lieu';
  end if;
  if not coalesce(p_ouvert, false) then
    -- Fermé : l'adresse reste écrite, pour les commandes qui s'y retirent encore et pour rouvrir.
    update public.lieux_stock set retrait = false where boutique_id = p_boutique_id and id = p_lieu_id;
    if v_l.retrait then
      perform private.console_trace(auth.uid(), p_boutique_id, 'lieu.retrait_ferme', v_l.nom, null, null);
    end if;
    return jsonb_build_object('nom', v_l.nom, 'ouvert', false);
  end if;

  if not exists (select 1 from plateforme.modules_actifs ma
                  where ma.boutique_id = p_boutique_id and ma.module = 'retrait_magasin' and ma.actif) then
    raise exception 'Le retrait en magasin n''est pas ouvert à cette boutique : demandez-le à SkanEcom'
      using errcode = 'check_violation', hint = 'retrait';
  end if;
  if v_adresse is null or char_length(v_adresse) not between 3 and 200 then
    raise exception 'Écrivez l''adresse où le client vient retirer sa commande' using errcode = 'check_violation', hint = 'adresse';
  end if;
  if v_ville is null or char_length(v_ville) not between 2 and 80 then
    raise exception 'Écrivez la ville du magasin' using errcode = 'check_violation', hint = 'ville';
  end if;
  if v_gouv is not null and not exists (select 1 from public.gouvernorats g where g.code = v_gouv and g.actif) then
    raise exception 'Gouvernorat inconnu' using errcode = 'check_violation', hint = 'gouvernorat';
  end if;
  if v_tel is not null then
    v_tel := private.telephone_tunisien(v_tel);
    if v_tel is null then
      raise exception 'Le téléphone du magasin compte 8 chiffres' using errcode = 'check_violation', hint = 'telephone';
    end if;
  end if;
  if char_length(coalesce(v_horaires, '')) > 200 then
    raise exception 'Les horaires comptent 200 caractères au plus' using errcode = 'check_violation', hint = 'horaires';
  end if;
  if coalesce(v_delai, '1') !~ '^[0-9]{1,3}$' or coalesce(v_transfert, '1') !~ '^[0-9]{1,3}$'
     or coalesce(v_delai, '1')::integer not between 1 and 720 or coalesce(v_transfert, '1')::integer not between 1 and 720 then
    raise exception 'Un délai compte de 1 à 720 heures (30 jours)' using errcode = 'check_violation', hint = 'delai';
  end if;
  v_ici := coalesce(v_delai::integer, v_l.delai_heures);
  -- (sans autre lieu, l'écran ne demande pas le second délai : il suit le premier)
  v_venir := coalesce(v_transfert::integer, greatest(v_l.delai_transfert_heures, v_ici));
  if v_venir < v_ici then
    raise exception 'Faire venir un article d''un autre lieu ne peut pas être plus rapide que préparer sur place'
      using errcode = 'check_violation', hint = 'delai';
  end if;

  update public.lieux_stock set
    retrait = true, adresse = v_adresse, ville = v_ville, gouvernorat = v_gouv, telephone = v_tel, horaires = v_horaires,
    delai_heures = v_ici, delai_transfert_heures = v_venir
  where boutique_id = p_boutique_id and id = p_lieu_id;
  perform private.console_trace(auth.uid(), p_boutique_id, case when v_l.retrait then 'lieu.retrait_modifie' else 'lieu.retrait_ouvert' end,
    v_l.nom, null, jsonb_build_object('adresse', v_adresse, 'ville', v_ville, 'horaires', v_horaires));
  return jsonb_build_object('nom', v_l.nom, 'ouvert', true, 'ville', v_ville);
end;
$$;
revoke execute on function public.gestion_regler_retrait_lieu(uuid, uuid, boolean, jsonb) from public, anon;
grant  execute on function public.gestion_regler_retrait_lieu(uuid, uuid, boolean, jsonb) to authenticated, service_role;

-- Un magasin où des clients doivent encore venir ne se retire pas.
select pg_temp.retouche('public.gestion_retirer_lieu(uuid,uuid)',
  $a$  delete from public.lieux_stock x where$a$,
  $b$  if exists (select 1 from public.commandes c where c.boutique_id = p_boutique_id and c.lieu_id = p_lieu_id
                                              and c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')) then
    raise exception 'Des commandes en cours sont attachées à ce lieu : terminez-les, ou confiez-les à un autre' using errcode = 'check_violation', hint = 'commandes';
  end if;
  delete from public.lieux_stock x where$b$);
