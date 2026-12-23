-- =====================================================================
-- SkanEcom — UN DEVIS ENVOYÉ S'ACCEPTE, MÊME S'IL MANQUE DES PIÈCES (alpha, N043)
-- =====================================================================
--
-- Bâtiplus reçoit un devis de 60 gaines, 3 390,000 TND, avec le mot de la
-- boutique : « 10 en stock à Sfax aujourd'hui, les 50 autres arrivent la
-- première semaine de janvier ». « Accepter et commander » : refusé, « il n'en
-- reste que 10 ». La boutique s'est engagée en connaissant son stock : son
-- client doit pouvoir dire oui. (L'autre façon, lui demander de confirmer
-- d'abord, lui ferait attendre une réponse qu'elle a déjà donnée.)
--
-- La commande naît tout de suite, et sait ce qui manque. On reprend ce que font
-- les précommandes sur arrivage :
--
--   · la ligne se coupe en deux : les 10 pièces en stock sont réservées, les 50
--     autres attendent (commande_lignes.precommande), sur l'arrivage qui les
--     couvre s'il y en a un d'annoncé, sinon sans date. La commande est
--     en_attente_arrivage : hors de « À préparer », elle ne part pas avant que
--     tout soit là (private.garde_arrivage) ;
--   · la même pièce n'est promise qu'une fois : ce qui attend est déduit de ce
--     qui se précommande encore à la vitrine (private.capacite_precommande), et
--     la date annoncée compte ce qui est déjà promis avant elle ;
--   · chaque pièce qui arrive (réception, inventaire, annulation d'une autre
--     commande) est mise de côté pour ce devis, même s'il en manque encore : 30
--     sur 50, et la vitrine ne les revend pas. Les deux moitiés de la ligne se
--     rejoignent quand tout est là ;
--   · le stock ne devient jamais négatif : rien n'est retiré de ce qu'on n'a pas.
--
-- Ne valent que pour un devis désigné par ses propres fonctions (accepter_devis,
-- devis_lien_accepter, gestion_accorder_devis) : le panier de la vitrine garde
-- ses règles. Au comptoir, on ne remet que ce qu'on a.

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
      raise exception 'Retouche de % : « % » trouvé % fois au lieu d''une', p_fonction, v_avant, v_fois;
    end if;
    v_corps := replace(v_corps, v_avant, p_avant_apres[i + 1]);
  end loop;
  execute v_corps;
end;
$$;

-- ---------------------------------------------------------------------
-- Quand viendront-elles
-- ---------------------------------------------------------------------
-- L'arrivage annoncé qui couvre p_manque pièces de plus, une fois servi tout ce qui attend déjà ; rien s'il n'y en a pas.
create function private.arrivage_pour(p_boutique_id uuid, p_variante_id uuid, p_manque integer)
returns table (arrivage_id uuid, date_prevue date)
language sql
stable
security definer
rows 1  -- (mille par défaut : le chiffrage de chaque panier semblait si cher que Postgres le compilait, une seconde et demie)
set search_path = ''
as $$
  select x.id, x.date_prevue
    from (select a.id, a.date_prevue, sum(al.quantite) over (order by a.date_prevue, a.created_at, a.id) as cumul
            from public.arrivage_lignes al
            join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id and a.statut = 'attendu'
           where al.boutique_id = p_boutique_id and al.variante_id = p_variante_id) x
   where x.cumul >= p_manque + coalesce((
           select sum(cl.quantite) from public.commande_lignes cl
             join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
            where cl.boutique_id = p_boutique_id and cl.variante_id = p_variante_id and cl.precommande and cl.precommande_servie_le is null
              and c.statut in ('a_arbitrer', 'recue', 'confirmee')), 0)
   order by x.cumul
   limit 1;
$$;

-- La date où une commande aura tout ; null : une pièce au moins n'est encore annoncée sur aucun arrivage.
create function private.arrivage_prevu(p_boutique_id uuid, p_commande_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when bool_and(a.id is not null) then max(a.date_prevue) end
    from public.commande_lignes l
    left join public.arrivages a on a.boutique_id = l.boutique_id and a.id = l.precommande_arrivage_id and a.statut = 'attendu'
   where l.boutique_id = p_boutique_id and l.commande_id = p_commande_id and l.precommande and l.precommande_servie_le is null;
$$;

-- ---------------------------------------------------------------------
-- Le chiffrage d'un devis : complet, et ce qui manque
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.chiffre_sans_lots(uuid, jsonb, text, boolean)',
  -- Retiré de la vente depuis : la boutique l'a chiffré, elle le livre.
  $a$           coalesce(v.actif and p.publie, false) as vendable,$a$,
  $b$           coalesce((v.actif and p.publie) or dl.id is not null, false) as vendable,
           case when dl.id is not null then greatest(0, d.quantite - greatest(v.stock, 0)) else 0 end as manque,$b$,
  $a$    left join lateral (
      select a.id as arrivage_id,$a$,
  $b$    left join lateral (
      (select a.id as arrivage_id,$b$,
  $a$       where v_precommandes and v.stock < coalesce(v.quantite_min, 1)$a$,
  $b$       where v_precommandes and dl.id is null and v.stock < coalesce(v.quantite_min, 1)$b$,
  $a$       order by a.date_prevue, a.created_at, a.id
       limit 1
    ) pre on true$a$,
  $b$       order by a.date_prevue, a.created_at, a.id
       limit 1)
      union all
      select x.arrivage_id, x.date_prevue, null
        from private.arrivage_pour(p_boutique_id, v.id, d.quantite - greatest(v.stock, 0)) x
       where dl.id is not null and v.stock < d.quantite
    ) pre on true$b$,
  $a$           (l.vendable and l.arrivage_id is not null and coalesce(l.capacite, 0) >= l.quantite_min) as precommande,$a$,
  $b$           case when l.au_devis then l.manque > 0
                else l.vendable and l.arrivage_id is not null and coalesce(l.capacite, 0) >= l.quantite_min end as precommande,$b$,
  $a$(l.vendable and l.stock > 0 and l.stock >= l.quantite_min) or l.precommande,$a$,
  $b$(l.vendable and l.stock > 0 and l.stock >= l.quantite_min) or l.precommande or l.au_devis,$b$,
  $a$      'quantite_disponible',    case when l.precommande$a$,
  $b$      'quantite_disponible',    case when l.au_devis then l.quantite when l.precommande$b$,
  $a$jsonb_build_object('arrivage_id', l.arrivage_id, 'date_prevue', l.date_prevue) end,$a$,
  $b$jsonb_build_object('arrivage_id', l.arrivage_id, 'date_prevue', l.date_prevue)
                                     || case when l.au_devis then jsonb_build_object('manque', l.manque) else '{}'::jsonb end end,$b$,
  $a$    bool_and(l.vendable and (l.stock >= l.quantite or (l.precommande and l.capacite >= l.quantite))
             and l.quantite >= l.quantite_min and (v_devis_id is null or l.au_devis)),$a$,
  -- Au devis, la boutique s'est engagée : ni le stock du jour, ni le minimum de vente ne l'arrêtent.
  $b$    bool_and(case when v_devis_id is not null then l.au_devis
                  else l.vendable and (l.stock >= l.quantite or (l.precommande and l.capacite >= l.quantite)) and l.quantite >= l.quantite_min end),$b$,
  $a$jsonb_build_object('date_prevue', max((x #>> '{precommande,date_prevue}')::date))$a$,
  $b$jsonb_build_object('date_prevue', case when bool_and(x #>> '{precommande,date_prevue}' is not null) then max((x #>> '{precommande,date_prevue}')::date) end)$b$);

-- Les lignes à écrire : celle à qui il manque des pièces se coupe, ce qu'on a d'un côté, ce qui vient de l'autre.
create function private.lignes_a_ecrire(p_lignes jsonb)
returns setof jsonb
language sql
immutable
set search_path = ''
as $$
  select case when x.attend is null then t.l
              else t.l || jsonb_build_object('quantite', x.quantite, 'total_ligne_millimes', (t.l ->> 'prix_unitaire_millimes')::bigint * x.quantite,
                                             'precommande', case when x.attend then t.l -> 'precommande' end) end
    from (select l, n, (l ->> 'quantite')::integer as quantite, coalesce((l #>> '{precommande,manque}')::integer, 0) as manque
            from jsonb_array_elements(p_lignes) with ordinality as e(l, n)) t
    cross join lateral (
      select t.quantite, null::boolean as attend, 0 as rang where t.manque in (0, t.quantite)
      union all select t.quantite - t.manque, false, 1 where t.manque > 0 and t.manque < t.quantite
      union all select t.manque, true, 2 where t.manque > 0 and t.manque < t.quantite) x
   order by t.n, x.rang;
$$;
-- Avant d'accepter : des pièces de ce devis sont-elles à venir, et quand ({ date_prevue }, sans date si rien n'est annoncé) ;
-- null : tout est là. Combien, c'est à la boutique de le dire.
create function private.devis_a_venir(p_boutique_id uuid, p_devis_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when count(*) > 0 then jsonb_build_object('date_prevue', case when bool_and(a.date_prevue is not null) then max(a.date_prevue) end) end
    from public.devis_lignes l
    join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
    left join lateral private.arrivage_pour(p_boutique_id, v.id, l.quantite - greatest(v.stock, 0)) a on true
   where l.boutique_id = p_boutique_id and l.devis_id = p_devis_id and l.quantite > greatest(v.stock, 0);
$$;
revoke execute on function private.arrivage_pour(uuid, uuid, integer), private.arrivage_prevu(uuid, uuid), private.lignes_a_ecrire(jsonb), private.devis_a_venir(uuid, uuid) from public, anon, authenticated;
select pg_temp.retouche('public.devis_par_lien(uuid, text)',
  $a$      'commande', (select c.numero$a$, $b$      'a_venir', case when d.statut = 'envoye' then private.devis_a_venir(d.boutique_id, d.id) end,
      'commande', (select c.numero$b$);
select pg_temp.retouche('public.mes_devis(uuid)',
  $a$             'commande', (select c.numero$a$, $b$             'a_venir', case when private.statut_devis(d.statut, d.valide_jusqu_au) = 'envoye' then private.devis_a_venir(d.boutique_id, d.id) end,
             'commande', (select c.numero$b$);

select pg_temp.retouche('public.passer_commande(uuid, text, jsonb, jsonb, jsonb, bigint, text, text, text)',
  $a$  from jsonb_array_elements(v_devis -> 'lignes') l;$a$, $b$  from private.lignes_a_ecrire(v_devis -> 'lignes') l;$b$,
  -- Un devis rédigé par l'équipe pour ce client : ni plafond de pièces, ni commandes en attente à compter.
  $a$  if v_max > 0 and ($a$, $b$  if v_max > 0 and v_au_devis is null and ($b$,
  $a$  if v_plafond > 0 then$a$, $b$  if v_plafond > 0 and v_au_devis is null then$b$,
  $a$  if v_plafond > 0 and (select sum(d.quantite)$a$, $b$  if v_plafond > 0 and v_au_devis is null and (select sum(d.quantite)$b$,
  $a$
declare
$a$, $b$
declare
  v_au_devis text := nullif(current_setting('skanecom.devis_id', true), '');
$b$);
select pg_temp.retouche('public.gestion_saisir_commande(uuid, text, text, jsonb, jsonb, jsonb, jsonb, boolean, text, bigint)',
  $a$  from jsonb_array_elements(v_devis -> 'lignes') l;$a$, $b$  from private.lignes_a_ecrire(v_devis -> 'lignes') l;$b$);

-- ---------------------------------------------------------------------
-- Ce qui arrive va d'abord à qui attend
-- ---------------------------------------------------------------------
-- Une précommande ordinaire est servie en entier, ou passe son tour ; une ligne de devis prend ce qu'il y a.
create or replace function private.servir_precommandes(p_boutique_id uuid, p_variante_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ligne    record;
  v_stock    integer;
  v_pris     integer;
  v_soeur    uuid;
  v_ecriture text := current_setting('skanecom.ecriture_stock', true);
begin
  select v.stock into v_stock from public.variantes v
   where v.boutique_id = p_boutique_id and v.id = p_variante_id
   for update;
  if coalesce(v_stock, 0) <= 0 then
    return v_stock;
  end if;
  for v_ligne in
    select cl.id, cl.commande_id, cl.quantite, c.numero,
           exists (select 1 from public.devis d where d.boutique_id = c.boutique_id and d.commande_id = c.id) as au_devis
      from public.commande_lignes cl
      join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
     where cl.boutique_id = p_boutique_id and cl.variante_id = p_variante_id
       and cl.precommande and cl.precommande_servie_le is null
       and c.statut in ('a_arbitrer', 'recue', 'confirmee')
     order by c.created_at, c.numero, cl.created_at, cl.id
     for update of cl
  loop
    exit when v_stock <= 0;
    continue when v_ligne.quantite > v_stock and not v_ligne.au_devis;
    v_pris := least(v_ligne.quantite, v_stock);
    perform set_config('skanecom.ecriture_stock', 'on', true);
    update public.variantes set stock = stock - v_pris
     where boutique_id = p_boutique_id and id = p_variante_id
    returning stock into v_stock;
    perform set_config('skanecom.ecriture_stock', coalesce(v_ecriture, ''), true);
    insert into public.stock_mouvements
      (boutique_id, variante_id, delta, stock_apres, motif, commande_id, commentaire, auteur_id)
    values (p_boutique_id, p_variante_id, -v_pris, v_stock, 'vente', v_ligne.commande_id,
            case when v_ligne.au_devis then 'Devis accepté, commande ' else 'Précommande ' end || v_ligne.numero, private.auteur());

    -- La moitié déjà réservée de la même ligne, s'il y en a une : elle grandit de ce qui arrive.
    v_soeur := null;
    if v_ligne.au_devis then
      select s.id into v_soeur from public.commande_lignes s, public.commande_lignes l
       where l.id = v_ligne.id and s.boutique_id = p_boutique_id and s.commande_id = v_ligne.commande_id and s.variante_id = p_variante_id and s.id <> l.id
         and s.prix_unitaire_millimes = l.prix_unitaire_millimes and not (s.precommande and s.precommande_servie_le is null)
       limit 1;
    end if;
    if v_soeur is null and v_pris = v_ligne.quantite then
      update public.commande_lignes set precommande_servie_le = now()
       where boutique_id = p_boutique_id and id = v_ligne.id;
    else
      if v_soeur is null then
        -- Rien n'était en stock à la commande : la part qui arrive prend sa ligne, déjà servie.
        insert into public.commande_lignes (boutique_id, commande_id, variante_id, produit_nom, variante_libelle, sku, prix_unitaire_millimes, quantite,
                                            total_ligne_millimes, precommande, precommande_arrivage_id, precommande_servie_le)
        select l.boutique_id, l.commande_id, l.variante_id, l.produit_nom, l.variante_libelle, l.sku, l.prix_unitaire_millimes, v_pris,
               l.prix_unitaire_millimes * v_pris, true, l.precommande_arrivage_id, now()
          from public.commande_lignes l where l.id = v_ligne.id;
      else
        update public.commande_lignes set quantite = quantite + v_pris, total_ligne_millimes = prix_unitaire_millimes * (quantite + v_pris)
         where boutique_id = p_boutique_id and id = v_soeur;
      end if;
      if v_pris = v_ligne.quantite then
        delete from public.commande_lignes where boutique_id = p_boutique_id and id = v_ligne.id;
      else
        update public.commande_lignes set quantite = quantite - v_pris, total_ligne_millimes = prix_unitaire_millimes * (quantite - v_pris)
         where boutique_id = p_boutique_id and id = v_ligne.id;
      end if;
    end if;
    update public.commandes c
       set en_attente_arrivage = exists (select 1 from public.commande_lignes l
                                          where l.boutique_id = c.boutique_id and l.commande_id = c.id
                                            and l.precommande and l.precommande_servie_le is null)
     where c.boutique_id = p_boutique_id and c.id = v_ligne.commande_id;
  end loop;
  return v_stock;
end;
$$;

-- Un arrivage annoncé, changé, reçu ou annulé : chaque ligne de devis qui attend retrouve celui qui la couvre, la plus
-- ancienne d'abord. Une précommande de la vitrine garde l'arrivage qu'on lui a promis.
create function private.relie_attentes(p_boutique_id uuid, p_variante_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  with attentes as (
    select cl.id, cl.commande_id, cl.precommande_arrivage_id, sum(cl.quantite) over (order by c.created_at, c.numero, cl.created_at, cl.id) as cumul
      from public.commande_lignes cl
      join public.commandes c on c.boutique_id = cl.boutique_id and c.id = cl.commande_id
     where cl.boutique_id = p_boutique_id and cl.variante_id = p_variante_id and cl.precommande and cl.precommande_servie_le is null
       and c.statut in ('a_arbitrer', 'recue', 'confirmee')
  ), arrivees as (
    select a.id, sum(al.quantite) over (order by a.date_prevue, a.created_at, a.id) as cumul
      from public.arrivage_lignes al
      join public.arrivages a on a.boutique_id = al.boutique_id and a.id = al.arrivage_id and a.statut = 'attendu'
     where al.boutique_id = p_boutique_id and al.variante_id = p_variante_id
  ), voulues as (
    select t.id, t.precommande_arrivage_id, (select r.id from arrivees r where r.cumul >= t.cumul order by r.cumul limit 1) as arrivage_id
      from attentes t
     where exists (select 1 from public.devis d where d.boutique_id = p_boutique_id and d.commande_id = t.commande_id)
  )
  update public.commande_lignes cl set precommande_arrivage_id = v.arrivage_id
    from voulues v where cl.boutique_id = p_boutique_id and cl.id = v.id and v.arrivage_id is distinct from v.precommande_arrivage_id;
$$;
create function private.arrivage_relie()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variante uuid;
begin
  if tg_table_name = 'arrivage_lignes' then
    perform private.relie_attentes(coalesce(new.boutique_id, old.boutique_id), coalesce(new.variante_id, old.variante_id));
  else
    for v_variante in select al.variante_id from public.arrivage_lignes al where al.boutique_id = new.boutique_id and al.arrivage_id = new.id and al.variante_id is not null order by 1 loop
      perform private.relie_attentes(new.boutique_id, v_variante);
    end loop;
  end if;
  return null;
end;
$$;
revoke execute on function private.relie_attentes(uuid, uuid), private.arrivage_relie() from public, anon, authenticated;
create trigger arrivage_lignes_relie after insert or delete or update of quantite, variante_id on public.arrivage_lignes for each row execute function private.arrivage_relie();
create trigger arrivages_relie after update of statut, date_prevue on public.arrivages for each row
  when (old.statut is distinct from new.statut or old.date_prevue is distinct from new.date_prevue) execute function private.arrivage_relie();

-- ---------------------------------------------------------------------
-- La commande le dit : à la boutique, et à son client
-- ---------------------------------------------------------------------
-- « arrivage_prevu » : la date où tout sera là, null si une pièce n'est annoncée nulle part ; « attend_pieces » : elle attend.
do $x$
declare
  v_f     text;
  v_corps text;
  v_apres text;
begin
  foreach v_f in array array['public.gestion_commande(uuid, text)', 'public.commande_suivie(uuid, text, text)', 'private.commande_pour_acheteur(uuid, uuid)', 'public.gestion_liste_commandes(uuid, text, text, integer, integer, boolean, uuid)'] loop
    v_corps := pg_get_functiondef(v_f::regprocedure);
    v_apres := regexp_replace(v_corps, $r$'arrivage_prevu',\s+?case when (\w)\.en_attente_arrivage then \(\s*select max\(a\.date_prevue\).*?precommande_servie_le is null\) end,$r$,
      $n$'attend_pieces', \1.en_attente_arrivage, 'arrivage_prevu', case when \1.en_attente_arrivage then private.arrivage_prevu(\1.boutique_id, \1.id) end,$n$);
    if v_apres = v_corps then
      raise exception 'Retouche de % : « arrivage_prevu » introuvable', v_f;
    end if;
    execute v_apres;
  end loop;
end;
$x$;
-- Dans l'e-mail, « à recevoir » : ce qui n'est pas encore arrivé, pas ce qui a été servi depuis.
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$'precommande', l.precommande)$a$, $b$'precommande', l.precommande and l.precommande_servie_le is null)$b$);
