-- =====================================================================
-- SkanEcom · Migration : UN ÉCHANGE SUR UNE VENTE PAS ENCORE RÉGLÉE
-- =====================================================================
-- Un client qui règle plus tard échange contre une pièce moins chère :
-- l'écran disait « À rendre au client » et la base laissait sortir les
-- espèces, à quelqu'un qui n'avait encore rien payé (relecture de la
-- facture simple). Annuler l'échange en gardant la pièce faisait de même,
-- pour la pièce entière. Une seule règle maintenant, pour le retour,
-- l'échange, son annulation, le service après-vente et la reprise par le
-- livreur : ce qui revient au client se déduit d'abord de ce qu'il doit,
-- et le reste seul lui est rendu, dans le même geste ; on ne rend que de
-- l'argent reçu, une seule fois. La pièce reçue en échange, rapportée à
-- son tour : ce qu'il doit sur la vente d'origine se déduit aussi, là-bas,
-- toujours dans le même geste.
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

-- Un remboursement garde une seule ligne : montant_millimes, tout ce qui revient au client (ses factures, sa TVA) ;
-- deduit_millimes, la part déduite de ce qu'il devait. L'argent sorti : la différence, comme le dit « mode ».
alter table public.commande_remboursements add column deduit_millimes bigint not null default 0;
update public.commande_remboursements set deduit_millimes = montant_millimes where mode = 'deduit';
alter table public.commande_remboursements add constraint commande_remboursements_deduit check (
  deduit_millimes between 0 and montant_millimes
  and (mode = 'deduit') = (montant_millimes > 0 and deduit_millimes = montant_millimes)
  and (deduit_millimes = 0 or mode in ('deduit', 'especes', 'virement', 'avoir')));
comment on column public.commande_remboursements.deduit_millimes is 'La part déduite de ce que le client devait encore ; le reste (montant - déduit) est sorti, comme le dit mode.';
-- Une pièce reçue en échange, rapportée : ce qu'il devait encore sur la vente d'origine s'y déduit, dans le même geste. Lui
-- faire noter là-bas un règlement d'abord le faisait refuser une fois sur deux (essais au hasard de la facture simple).
alter table public.commande_remboursements add column deduit_ailleurs jsonb not null default '{}' check (jsonb_typeof(deduit_ailleurs) = 'object');
comment on column public.commande_remboursements.deduit_ailleurs is 'Dans deduit_millimes, ce qui est déduit sur les ventes d''avant, d''où vient l''échange : { id de la commande : millimes }. Le reste, sur commande_id.';

-- Leur somme, tenue sur la commande : ce qu'il doit encore = total - réglé - déduit. « Total - rendu - réglé » prenait l'argent
-- ressorti pour une baisse de sa dette : un échange annulé, ou un règlement annulé, après des espèces rendues, et 57 dinars
-- n'étaient plus réclamés à personne (dernière relecture de la facture simple).
alter table public.commandes add column deduit_millimes bigint not null default 0 constraint commandes_deduit check (deduit_millimes >= 0);
comment on column public.commandes.deduit_millimes is 'Ce qui a été déduit de sa dette, tenu par déclencheur : commande_remboursements.deduit_millimes, ceux des échanges qui en viennent compris (deduit_ailleurs).';
update public.commandes c set deduit_millimes = x.s
  from (select r.boutique_id, r.commande_id, sum(r.deduit_millimes) as s from public.commande_remboursements r where r.deduit_millimes > 0 group by 1, 2) x
 where c.boutique_id = x.boutique_id and c.id = x.commande_id;

-- Il règle plus tard : ce qu'il doit encore sur cette commande.
create function private.doit_encore(p_c public.commandes)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_c.mode_paiement = 'echeance' then greatest(p_c.total_millimes - p_c.deduit_millimes - p_c.regle_millimes, 0) else 0 end::bigint;
$$;
revoke execute on function private.doit_encore(public.commandes) from public, anon, authenticated, service_role;

-- Où se déduit un remboursement : sur sa commande d'abord, puis, pour un échange, sur les ventes d'avant encore dues.
create function private.deduit_ou()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k       public.commandes;
  v_reste bigint;
  v_part  bigint;
begin
  select * into k from public.commandes c where c.boutique_id = new.boutique_id and c.id = new.commande_id;
  v_reste := new.deduit_millimes - private.doit_encore(k);
  for i in 1 .. 20 loop
    exit when v_reste <= 0 or k.echange_de is null;
    select * into k from public.commandes c where c.boutique_id = new.boutique_id and c.id = k.echange_de for update;
    v_part := least(v_reste, private.doit_encore(k));
    if v_part > 0 then
      new.deduit_ailleurs := new.deduit_ailleurs || jsonb_build_object(k.id::text, v_part);
      v_reste := v_reste - v_part;
    end if;
  end loop;
  if v_reste > 0 then
    raise exception 'Ce qu''il doit vient de changer : rechargez la page' using errcode = 'check_violation', hint = 'montant';
  end if;
  return new;
end;
$$;
revoke execute on function private.deduit_ou() from public, anon, authenticated, service_role;
create trigger commande_remboursements_deduit_ou before insert on public.commande_remboursements
  for each row when (new.deduit_millimes > 0) execute function private.deduit_ou();

-- Un remboursement et ce qu'il déduit, commande par commande.
create function private.deductions_de(p_r public.commande_remboursements)
returns table (commande_id uuid, millimes bigint)
language sql immutable set search_path = '' as $$
  select p_r.commande_id, p_r.deduit_millimes - coalesce((select sum(e.value::bigint) from jsonb_each_text(p_r.deduit_ailleurs) e), 0)::bigint
  union all
  select e.key::uuid, e.value::bigint from jsonb_each_text(p_r.deduit_ailleurs) e;
$$;
revoke execute on function private.deductions_de(public.commande_remboursements) from public, anon, authenticated, service_role;
create function private.commande_deduit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.commande_remboursements := case when tg_op = 'DELETE' then old else new end;
  s integer := case when tg_op = 'DELETE' then -1 else 1 end;
  d record;
begin
  for d in select x.commande_id, x.millimes from private.deductions_de(r) x where x.millimes > 0 loop
    update public.commandes c set deduit_millimes = c.deduit_millimes + s * d.millimes where c.boutique_id = r.boutique_id and c.id = d.commande_id;
    -- La vente d'avant dit d'où vient la déduction ; son retour à elle, lui, s'y écrit déjà.
    if d.commande_id <> r.commande_id and exists (select 1 from plateforme.boutiques b where b.id = r.boutique_id) then
      insert into public.commande_evenements (boutique_id, commande_id, statut_avant, statut_apres, commentaire, auteur_id)
      select c.boutique_id, c.id, c.statut, c.statut,
             case when s > 0 then 'Déduit de ce qu''il devait : ' || private.montant_lisible(d.millimes) || ', qui lui revenaient sur la commande ' || e.numero
                  else 'De nouveau à régler : ' || private.montant_lisible(d.millimes) || ', le remboursement de la commande ' || e.numero || ' est annulé' end,
             private.auteur()
        from public.commandes c join public.commandes e on e.boutique_id = c.boutique_id and e.id = r.commande_id
       where c.boutique_id = r.boutique_id and c.id = d.commande_id;
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function private.commande_deduit() from public, anon, authenticated, service_role;
create trigger commande_remboursements_deduit after insert or delete on public.commande_remboursements
  for each row execute function private.commande_deduit();
-- (un remboursement s'enregistre ou s'efface ; ce qu'il déduit ne se corrige pas après coup)
create function private.deduit_immuable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Ce qui est déduit ne se corrige pas : annulez le remboursement' using errcode = 'check_violation';
end;
$$;
revoke execute on function private.deduit_immuable() from public, anon, authenticated, service_role;
create trigger commande_remboursements_deduit_immuable before update of deduit_millimes, deduit_ailleurs, commande_id on public.commande_remboursements
  for each row when (new.deduit_millimes <> old.deduit_millimes or new.deduit_ailleurs <> old.deduit_ailleurs or (new.commande_id <> old.commande_id and old.deduit_millimes > 0))
  execute function private.deduit_immuable();

-- La même somme partout où elle s'écrivait : « payée », le tableau de bord, les dettes, le règlement à noter, la fiche du client.
select pg_temp.retouche('private.commande_reglement()',
  $a$new.regle_millimes >= new.total_millimes - new.rembourse_millimes$a$, $b$new.regle_millimes >= new.total_millimes - new.deduit_millimes$b$);
drop trigger commandes_reglement on public.commandes;
create trigger commandes_reglement before insert or update of statut, mode_paiement, statut_paiement, regle_millimes, total_millimes, rembourse_millimes, deduit_millimes, reglement_moyen, reglement_delai, echeance_le
  on public.commandes for each row execute function private.commande_reglement();
select pg_temp.retouche('private.du_par_client(uuid, uuid)',
  $a$c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste$a$, $b$c.total_millimes - c.deduit_millimes - c.regle_millimes as reste$b$);
select pg_temp.retouche('public.gestion_reglement_commande(uuid, text)',
  $a$'rembourse_millimes', v_c.rembourse_millimes, 'regle_millimes'$a$, $b$'rembourse_millimes', v_c.rembourse_millimes, 'deduit_millimes', v_c.deduit_millimes,
    -- (ce qui est sorti : une part peut être déduite sur la vente d'origine d'un échange)
    'rendu_millimes', coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id = v_c.id), 0), 'regle_millimes'$b$,
  $a$case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) end$a$,
  $b$case when v_c.mode_paiement = 'echeance' then private.doit_encore(v_c) end$b$,
  $a$and v_c.total_millimes - v_c.rembourse_millimes > v_c.regle_millimes then$a$, $b$and private.doit_encore(v_c) > 0 then$b$);
select pg_temp.retouche('public.gestion_reglements_dus(uuid, uuid)',
  $a$c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste$a$, $b$c.total_millimes - c.deduit_millimes - c.regle_millimes as reste$b$,
  $a$c.total_millimes - c.rembourse_millimes - c.regle_millimes > 0$a$, $b$c.total_millimes - c.deduit_millimes - c.regle_millimes > 0$b$);
select pg_temp.retouche('public.gestion_noter_reglement(uuid, text[], text, bigint, date, text, text, text, date)',
  $a$c.client_id, c.mode_paiement, c.statut, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste$a$,
  $b$c.client_id, c.mode_paiement, c.statut, c.total_millimes - c.deduit_millimes - c.regle_millimes as reste$b$,
  $a$c.numero, c.statut, c.total_millimes - c.rembourse_millimes - c.regle_millimes as reste$a$,
  $b$c.numero, c.statut, c.total_millimes - c.deduit_millimes - c.regle_millimes as reste$b$);
-- Ce que les remboursements de cette commande ont déduit, ici ou sur les ventes d'avant : revenu au client sans qu'un dinar sorte.
-- (en plpgsql : une fonction SQL appelée par une autre est relue à chaque ligne, une seconde de plus à 5 000 commandes)
create function private.deduit_des_rendus(p_c public.commandes)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if p_c.rembourse_millimes = 0 then return 0; end if;
  return coalesce((select sum(r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id), 0);
end;
$$;
revoke execute on function private.deduit_des_rendus(public.commandes) from public, anon, authenticated, service_role;
-- Ce qui est vraiment rentré : la vente, moins ce qui est revenu, moins ce qu'il doit encore. La pièce d'un échange rapportée et
-- déduite sur la vente d'avant n'a rien fait sortir : « Aujourd'hui » disait -107,000, et la vente d'avant 107 de trop.
drop function private.encaisse_de(public.mode_paiement, bigint, bigint, bigint);
create function private.encaisse_de(p_c public.commandes)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  return p_c.total_millimes - p_c.rembourse_millimes - private.doit_encore(p_c) + private.deduit_des_rendus(p_c) - p_c.deduit_millimes;
end;
$$;
revoke execute on function private.encaisse_de(public.commandes) from public, anon, authenticated, service_role;
do $$
declare f text;
begin
  foreach f in array array['public.gestion_aujourdhui', 'public.gestion_client', 'public.gestion_liste_clients'] loop
    perform pg_temp.retouche(f::regproc::regprocedure::text,
      'private.encaisse_de(c.mode_paiement, c.total_millimes, c.rembourse_millimes, c.regle_millimes)', 'private.encaisse_de(c)');
  end loop;
end $$;
-- « 0,000 gardés, 57,000 rendus » : rien n'était sorti, tout était déduit.
select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$'rembourse', coalesce(sum(c.rembourse_millimes) filter (where c.statut = 'livree'), 0))$a$,
  $b$'rembourse', coalesce(sum(c.rembourse_millimes - private.deduit_des_rendus(c)) filter (where c.statut = 'livree'), 0),
        'deduit', coalesce(sum(c.deduit_millimes) filter (where c.statut = 'livree'), 0))$b$);

-- Ce qu'on peut lui rendre, quand cette commande ou celle d'où vient l'échange se règle plus tard, ou a été réglée avec un
-- avoir ; null : payée à la livraison, rien de particulier. du_millimes : tout ce qui se déduit, dettes par dettes (celle-ci, puis les ventes d'avant).
-- recu_millimes : ce qui est vraiment entré sur la vente et ses échanges, avoirs dépensés compris, moins ce qui en est déjà
-- ressorti (la même somme ne sort pas deux fois) ; argent_millimes : la même chose sans les avoirs. p_sauf : un échange
-- qu'on annule, son argent repart avec lui. Les écrans et la règle (private.controle_rendu) lisent la même chose.
create function private.peut_rendre(p_c public.commandes, p_sauf uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k           public.commandes := p_c;
  v_a_dire    boolean := p_c.mode_paiement = 'echeance' or private.regle_par_avoir(p_c) > 0;
  v_dettes    jsonb := '[]';
  v_du        bigint := private.doit_encore(p_c);
  v_recu      bigint;
  v_argent    bigint;
begin
  if v_du > 0 then v_dettes := jsonb_build_array(jsonb_build_object('numero', p_c.numero, 'du_millimes', v_du)); end if;
  for i in 1 .. 20 loop
    exit when k.echange_de is null;
    select * into k from public.commandes c where c.boutique_id = p_c.boutique_id and c.id = k.echange_de;
    v_a_dire := v_a_dire or k.mode_paiement = 'echeance' or private.regle_par_avoir(k) > 0;
    if private.doit_encore(k) > 0 then
      v_dettes := v_dettes || jsonb_build_object('numero', k.numero, 'du_millimes', private.doit_encore(k));
      v_du := v_du + private.doit_encore(k);
    end if;
  end loop;
  if not v_a_dire then return null; end if;
  with recursive famille as (
    select k.id
    union
    select c.id from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.echange_de = f.id and c.statut not in ('annulee', 'refusee')
                                               and c.id is distinct from p_sauf
  ), x as (
    select case when c.mode_paiement = 'echeance' then c.regle_millimes when c.statut = 'livree' or c.statut_paiement = 'paye' then c.total_millimes else 0 end as argent,
           private.regle_par_avoir(c) as avoir,
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = c.boutique_id and r.commande_id = c.id), 0) as sorti,
           coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = c.boutique_id and r.commande_id = c.id and r.mode = 'avoir'), 0) as en_avoir
      from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.id = f.id
  )
  select greatest(sum(x.argent + x.avoir - x.sorti), 0), greatest(sum(x.argent - (x.sorti - x.en_avoir)), 0) into v_recu, v_argent from x;
  return jsonb_build_object('du_millimes', v_du, 'dettes', v_dettes, 'recu_millimes', v_recu, 'argent_millimes', least(v_argent, v_recu),
    -- Et jamais plus que ce que vaut encore la commande.
    'plafond_millimes', greatest(p_c.total_millimes + p_c.echange_credit_millimes + private.regle_par_avoir(p_c) - p_c.rembourse_millimes, 0));
end;
$$;
revoke execute on function private.peut_rendre(public.commandes, uuid) from public, anon, authenticated, service_role;

-- Ce qui revient au client, et comment : ce qu'il doit encore se déduit d'abord, sur cette commande puis sur les ventes d'où
-- vient l'échange ; le reste seul lui est rendu, et seulement de l'argent reçu. Lui rendre tout effaçait aussi sa dette, et
-- la boutique le perdait deux fois ; lui faire noter un règlement d'abord faisait sortir trop, ou refuser encore. Rend la part
-- déduite ; private.deduit_ou dit où.
create function private.controle_rendu(p_c public.commandes, p_mode text, p_montant bigint)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d        jsonb;
  v_du     bigint;
  v_deduit bigint;
  v_reste  bigint;  -- ce qui sort
  v_recu   bigint;
  v_max    bigint;
begin
  if p_mode is null or p_mode not in ('deduit', 'especes', 'virement', 'avoir') then return 0; end if;
  d := private.peut_rendre(p_c);
  v_du := coalesce((d ->> 'du_millimes')::bigint, 0);
  v_deduit := least(p_montant, v_du);
  v_reste := p_montant - v_deduit;
  if p_mode = 'deduit' and v_reste > 0 then
    raise exception 'C''est plus qu''il ne doit encore : %', private.montant_lisible(v_du)
      || case when v_du > 0 then '. Dites comment vous lui rendez le reste, ' || private.montant_lisible(v_reste) else '' end
      using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_reste = 0 then return v_deduit; end if;
  v_recu := (d ->> 'recu_millimes')::bigint;
  if v_reste > v_recu then   -- (d est null : payée à la livraison, rien de particulier)
    -- (jamais plus que ce que vaut encore la commande : « 57 au plus » se faisait refuser à 57)
    v_max := least(v_du + v_recu, (d ->> 'plafond_millimes')::bigint);
    if v_max <= 0 then
      raise exception 'Tout ce qu''il avait payé lui a déjà été rendu' using errcode = 'check_violation', hint = 'montant';
    elsif v_max = (d ->> 'plafond_millimes')::bigint then
      raise exception 'On ne rend pas plus que la commande : % au plus', private.montant_lisible(v_max) using errcode = 'check_violation', hint = 'montant';
    end if;
    raise exception 'On ne rend que de l''argent reçu : % au plus, %', private.montant_lisible(v_max),
      case when v_du > 0 then 'dont ' || private.montant_lisible(least(v_du, v_max)) || ' déduits de ce qu''il doit' else 'le reste lui a déjà été rendu' end
      using errcode = 'check_violation', hint = 'montant';
  end if;
  -- (pas de code sous 1 dinar, private.avoir_creer : cet avoir-là n'existait pas, et le client le perdait)
  if p_mode = 'avoir' and v_reste < 1000 then
    raise exception '% : trop peu pour un avoir, rendez-les en espèces',
      case when v_deduit > 0 then 'Il ne reste que ' || private.montant_lisible(v_reste) || ' à lui rendre' else private.montant_lisible(v_reste) end
      using errcode = 'check_violation', hint = 'mode';
  end if;
  -- Un avoir ne devient jamais de l'argent, même à travers un échange (la petite monnaie, si).
  if p_mode <> 'avoir' and v_reste >= 1000 and (d ->> 'argent_millimes')::bigint = 0 then
    raise exception 'Il a réglé avec un avoir : rendez-lui % en avoir', private.montant_lisible(v_reste) using errcode = 'check_violation', hint = 'mode';
  end if;
  return v_deduit;
end;
$$;
revoke execute on function private.controle_rendu(public.commandes, text, bigint) from public, anon, authenticated, service_role;

-- « 27,000 TND déduits de ce qu'il devait, 80,000 TND rendus en espèces » : l'historique d'une commande.
create function private.dit_rendu(p_mode text, p_montant bigint, p_deduit bigint)
returns text language sql immutable set search_path = '' as $$
  select concat_ws(', ', case when p_deduit > 0 then private.montant_lisible(p_deduit) || ' déduits de ce qu''il devait' end,
                         case when p_montant > p_deduit then private.montant_lisible(p_montant - p_deduit)
                                || case p_mode when 'especes' then ' rendus en espèces' when 'virement' then ' rendus par virement' else ' rendus en avoir' end end);
$$;
revoke execute on function private.dit_rendu(text, bigint, bigint) from public, anon, authenticated, service_role;

-- Une vente et ses échanges ont un seul compte : le geste les prend toutes, dans l'ordre des numéros, comme un règlement. Deux
-- gestes au même instant rendaient 321 dinars sur 214 reçus, ou s'attendaient l'un l'autre jusqu'à l'erreur.
create function private.verrouille_famille(p_boutique_id uuid, p_numero text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with recursive haut as (
    select c.id, c.echange_de from public.commandes c where c.boutique_id = p_boutique_id and c.numero = p_numero
    union
    select o.id, o.echange_de from haut h join public.commandes o on o.boutique_id = p_boutique_id and o.id = h.echange_de
  ), famille as (
    select h.id from haut h
    union
    select c.id from famille f join public.commandes c on c.boutique_id = p_boutique_id and c.echange_de = f.id
  )
  select array_agg(f.id) into v_ids from famille f;
  if cardinality(v_ids) > 1 then
    perform 1 from public.commandes c where c.boutique_id = p_boutique_id and c.id = any (v_ids) order by c.numero for update;
  end if;
end;
$$;
revoke execute on function private.verrouille_famille(uuid, text) from public, anon, authenticated, service_role;
select pg_temp.retouche('private.commande_a_gerer(uuid, text, text[], text)',
  $a$  select * into v_commande from public.commandes c$a$, $b$  perform private.verrouille_famille(p_boutique_id, p_numero);
  select * into v_commande from public.commandes c$b$);
select pg_temp.retouche('private.sav_rembourser(public.sav_demandes, jsonb, text)',
  $a$c.id = p_s.commande_id for update;$a$, $b$c.id = p_s.commande_id;
  perform private.verrouille_famille(p_s.boutique_id, v_numero);
  perform 1 from public.commandes c where c.boutique_id = p_s.boutique_id and c.id = p_s.commande_id for update;$b$);

-- ---------------------------------------------------------------------
-- Le retour, l'échange, son annulation, le livreur : la même règle
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.gestion_retour_client(uuid, text, jsonb, text, text, bigint, text)',
  $a$  -- Il règle plus tard : on déduit d'abord de ce qu'il doit ; on ne rend que de l'argent reçu.
  if v_mode = 'deduit' and (v_c.mode_paiement <> 'echeance' or v_rendu > v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes) then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %',
      private.montant_lisible(case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end)
      using errcode = 'check_violation', hint = 'montant';
  end if;
  -- (la part réglée avec un avoir, elle, est déjà réglée : elle peut redevenir un avoir, et rien de plus)
  if v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode = 'avoir' and private.regle_par_avoir(v_c) > 0 then
    if v_rendu > private.regle_par_avoir(v_c) then
      raise exception 'Il n''a encore réglé que %, avec un avoir : rendez cette somme au plus, le reste n''est plus dû',
        private.montant_lisible(private.regle_par_avoir(v_c)) using errcode = 'check_violation', hint = 'montant';
    end if;
  elsif v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 and v_mode in ('especes', 'virement', 'avoir') then
    raise exception 'Il n''a encore rien réglé : déduisez-le de ce qu''il doit' using errcode = 'check_violation', hint = 'mode';
  end if;$a$,
  $b$  -- Il règle plus tard : ce qu'il doit se déduit d'abord ; on ne rend que de l'argent reçu.
  v_deduit := private.controle_rendu(v_c, v_mode, v_rendu);
  if v_deduit > 0 and v_deduit = v_rendu then v_mode := 'deduit'; end if;$b$,
  $a$  v_remb     uuid;
begin$a$, $b$  v_remb     uuid;
  v_deduit   bigint;
begin$b$,
  $a$(boutique_id, commande_id, montant_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_mode, private.auteur())$a$,
  $b$(boutique_id, commande_id, montant_millimes, deduit_millimes, mode, auteur_id)
  values (p_boutique_id, v_c.id, v_rendu, v_deduit, v_mode, private.auteur())$b$,
  $a$'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode));$a$,
  $b$'raison', p_raison, 'rembourse_millimes', v_rendu, 'mode', v_mode) || case when v_deduit > 0 then jsonb_build_object('deduit_millimes', v_deduit) else '{}'::jsonb end);$b$,
  $a$'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode);$a$,
  $b$'remises_en_stock', v_remises, 'rembourse_millimes', v_rendu, 'mode', v_mode, 'deduit_millimes', v_deduit);$b$);
select pg_temp.retouche('private.retour_dit(uuid, uuid)',
  $a$' ; ' || private.montant_lisible(r.montant_millimes)
                   || case r.mode when 'especes' then ' rendus en espèces' when 'virement' then ' rendus par virement' when 'deduit' then ' déduits de ce qu''il doit' else ' rendus en avoir' end$a$,
  $b$' ; ' || private.dit_rendu(r.mode, r.montant_millimes, r.deduit_millimes)$b$);
select pg_temp.retouche('private.retour_a_annuler(uuid, public.commandes)',
  $a$'rendu_millimes', r.montant_millimes, 'mode', r.mode,$a$, $b$'rendu_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'mode', r.mode,$b$);

select pg_temp.retouche('public.gestion_echanger(uuid, text, text, jsonb, jsonb, text, text, jsonb, jsonb, boolean, bigint, bigint)',
  $a$v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun')) then
    raise exception 'Dites comment l''écart est rendu au client' using errcode = 'check_violation', hint = 'mode';
  end if;$a$,
  $b$v_rendre_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit')) then
    raise exception 'Dites comment l''écart est rendu au client' using errcode = 'check_violation', hint = 'mode';
  end if;
  if (v_ch ->> 'a_rendre_millimes')::bigint > 0 then
    -- Le même plafond qu'un retour : des retours payés trop cher, puis un échange, et il sortait plus que la vente.
    v_max := greatest(v_c.total_millimes + v_c.echange_credit_millimes + private.regle_par_avoir(v_c) - v_c.rembourse_millimes, 0);
    if v_rendre_mode <> 'aucun' and (v_ch ->> 'a_rendre_millimes')::bigint > v_max then
      raise exception 'On ne rend pas plus que la commande : %. Choisissez « Le client laisse la différence »',
        case when v_max > 0 then 'il n''en reste que ' || private.montant_lisible(v_max) else 'tout lui a déjà été rendu' end using errcode = 'check_violation', hint = 'mode';
    end if;
    v_deduit := private.controle_rendu(v_c, v_rendre_mode, (v_ch ->> 'a_rendre_millimes')::bigint);
    if v_deduit = (v_ch ->> 'a_rendre_millimes')::bigint then v_rendre_mode := 'deduit'; end if;
  end if;$b$,
  $a$  v_remb2   uuid;$a$, $b$  v_remb2   uuid;
  v_deduit  bigint := 0;
  v_max     bigint;$b$,
  $a$(boutique_id, commande_id, montant_millimes, mode, auteur_id, echange_id)
    values (p_boutique_id, v_c.id, (v_ch ->> 'a_rendre_millimes')::bigint, v_rendre_mode, private.auteur(), v_e.id)$a$,
  $b$(boutique_id, commande_id, montant_millimes, deduit_millimes, mode, auteur_id, echange_id)
    values (p_boutique_id, v_c.id, (v_ch ->> 'a_rendre_millimes')::bigint, v_deduit, v_rendre_mode, private.auteur(), v_e.id)$b$);

select pg_temp.retouche('public.gestion_annuler_echange(uuid, text, text, bigint, text, text)',
  $a$p_mode not in ('especes', 'virement', 'avoir', 'aucun') or$a$,
  $b$p_mode not in ('especes', 'virement', 'avoir', 'aucun', 'deduit') or$b$,
  $a$    select * into v_ancien from public.commande_remboursements x where$a$,
  $b$    v_deduit := private.controle_rendu(v_c, p_mode, coalesce(p_montant, 0));
    select * into v_ancien from public.commande_remboursements x where$b$,
  $a$  v_max    bigint;
begin$a$, $b$  v_max    bigint;
  v_deduit bigint;
begin$b$,
  $a$(boutique_id, commande_id, montant_millimes, mode, auteur_id)
    values (p_boutique_id, v_c.id, coalesce(p_montant, 0), p_mode, private.auteur())$a$,
  $b$(boutique_id, commande_id, montant_millimes, deduit_millimes, mode, auteur_id)
    values (p_boutique_id, v_c.id, coalesce(p_montant, 0), v_deduit, case when v_deduit > 0 and v_deduit = p_montant then 'deduit' else p_mode end, private.auteur())$b$,
  $a$private.montant_lisible(p_montant) || ' rendus ' || case p_mode when 'especes' then 'en espèces' when 'virement' then 'par virement' else 'en avoir' end else$a$,
  $b$private.dit_rendu(p_mode, p_montant, v_deduit) else$b$);

-- Le livreur qui passe reprendre une pièce : tant que le client doit, il ne lui remet rien ; le compte se fait au retour de
-- la pièce. (Un échange d'une vente réglée, au même prix, n'a rien « réglé » lui-même : c'est la règle qui le dit.)
select pg_temp.retouche('public.gestion_envoyer_reprendre(uuid, text, jsonb, text, bigint, text)',
  $a$  if v_rendre > 0 and v_c.mode_paiement = 'echeance' and v_c.regle_millimes = 0 then
    raise exception 'Il n''a encore rien réglé : le livreur n''a rien à lui rendre' using errcode = 'check_violation', hint = 'montant';
  end if;$a$,
  $b$  if v_rendre > 0 and coalesce((private.peut_rendre(v_c) ->> 'du_millimes')::bigint, 0) > 0 then
    raise exception 'Il vous doit encore % : le livreur ne lui remet rien, vous ferez le compte quand la pièce sera revenue', private.montant_lisible((private.peut_rendre(v_c) ->> 'du_millimes')::bigint)
      using errcode = 'check_violation', hint = 'montant';
  elsif v_rendre > 0 then
    perform private.controle_rendu(v_c, 'especes', v_rendre);
  end if;$b$);

-- ---------------------------------------------------------------------
-- L'argent sorti : ce qui n'a pas été déduit
-- ---------------------------------------------------------------------
select pg_temp.retouche('private.a_remettre(public.commandes)',
  $a$sum(x.montant_millimes) from public.commande_remboursements x$a$, $b$sum(x.montant_millimes - x.deduit_millimes) from public.commande_remboursements x$b$);
select pg_temp.retouche('private.argent_livre(uuid, timestamptz, timestamptz, uuid)',
  $a$greatest(c.total_millimes - c.rembourse_millimes - c.regle_millimes, 0)$a$, $b$greatest(c.total_millimes - c.deduit_millimes - c.regle_millimes, 0)$b$,
  $a$(select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'avoir')$a$,
  $b$(select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'avoir')$b$,
  $a$(select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'deduit')$a$,
  $b$(select sum(r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees))$b$,
  -- Ce qui est déduit sur les ventes de la période : pas la même somme, quand la pièce d'un échange est rapportée un autre mois.
  $a$private.regle_par_avoir(c) end as par_avoir,$a$, $b$private.regle_par_avoir(c) end as par_avoir, c.deduit_millimes as deduit_ici,$b$,
  $a$coalesce(sum(l.par_avoir), 0) as par_avoir,$a$, $b$coalesce(sum(l.par_avoir), 0) as par_avoir,
           coalesce(sum(l.deduit_ici), 0) as deduit_ici,$b$,
  $a$'deduit_millimes', t.deduit)$a$, $b$'deduit_millimes', t.deduit,
           'deduit_ici_millimes', t.deduit_ici)$b$);
select pg_temp.retouche('private.caisse_du_jour(uuid, uuid, date)',
  $a$sum(r.montant_millimes) from public.commande_remboursements r$a$, $b$sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r$b$);
-- « Sur 30 jours : -20,000 » : la pièce d'un échange fait sur place, rapportée et déduite sur la vente d'avant.
select pg_temp.retouche('private.au_magasin(uuid, uuid, date)',
  $a$c.rembourse_millimes + a.en_avoir) filter$a$, $b$c.rembourse_millimes + a.pas_sorti) filter$b$,
  $a$c.rembourse_millimes + a.en_avoir), 0)$a$, $b$c.rembourse_millimes + a.pas_sorti), 0)$b$,
  $a$(select coalesce(sum(x.montant_millimes), 0) as en_avoir$a$, $b$(select coalesce(sum(case when x.mode = 'avoir' then x.montant_millimes else x.deduit_millimes end), 0) as pas_sorti$b$,
  $a$x.commande_id = c.id and x.mode = 'avoir') a$a$, $b$x.commande_id = c.id) a$b$);
select pg_temp.retouche('public.gestion_sortie_caisse(uuid, text, boolean, uuid)',
  $a$jsonb_build_object('montant', v_r.montant_millimes,$a$, $b$jsonb_build_object('montant', v_r.montant_millimes - v_r.deduit_millimes,$b$);
-- Le code d'un avoir, et l'e-mail qui l'annonce : ce qui est rendu, pas ce qui est déduit.
select pg_temp.retouche('private.avoir_creer()',
  $a$new.montant_millimes < 1000$a$, $b$new.montant_millimes - new.deduit_millimes < 1000$b$,
  $a$least(new.montant_millimes, 100000000)$a$, $b$least(new.montant_millimes - new.deduit_millimes, 100000000)$b$);
select pg_temp.retouche('private.avoir_previent()',
  $a$'montant_millimes', new.montant_millimes,$a$, $b$'montant_millimes', new.montant_millimes - new.deduit_millimes,$b$);
-- Le fichier du comptable : « rendu » est de l'argent sorti ; ce qui a été déduit de sa dette se dit à part.
select pg_temp.retouche('private.gestion_export_jeux(uuid, text)',
  $a$'rendu', nullif(c.rembourse_millimes, 0), 'rendu_le', r.le,$a$,
  $b$'deduit', nullif(c.deduit_millimes, 0), 'rendu', nullif(c.rembourse_millimes - private.deduit_des_rendus(c), 0), 'rendu_le', r.le,$b$,
  $a$x.boutique_id = p_boutique_id and x.montant_millimes > 0 group by 1) r$a$, $b$x.boutique_id = p_boutique_id and x.montant_millimes > x.deduit_millimes group by 1) r$b$);
-- Son journal de TVA : « Rendu en espèces » pour toute la somme, quand une part en était déduite.
select pg_temp.retouche('private.tva_retours(uuid, uuid[])',
  $a$r.created_at, r.mode, x.taux, sum$a$, $b$r.created_at, case when r.deduit_millimes > 0 and r.mode <> 'deduit' then 'deduit_' || r.mode else r.mode end, x.taux, sum$b$);
-- La part déduite qui tombe sur une commande : ce qui y a été déduit d'abord ; ce qui dépasse ses pièces, sur l'autre. Un
-- échange qui coûtait 49, dont 6 de livraison, rapporté pour 150 : 43 sur l'échange, comme ses pièces (private.parts_rendues),
-- et 6 sur la vente d'origine, dont l'avoir disait 107 rendus pour 101.
create function private.deduit_de(p_boutique_id uuid, p_remboursement_id uuid, p_commande_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r       public.commande_remboursements;
  k       uuid;
  v_ids   uuid[] := '{}';
  v_parts bigint[] := '{}';   -- ce qui revient de chaque vente
  v_ici   bigint[] := '{}';   -- ce qui en est déduit
  v_reste bigint;
  v_plus  bigint;
begin
  select * into r from public.commande_remboursements x where x.boutique_id = p_boutique_id and x.id = p_remboursement_id;
  if coalesce(r.deduit_millimes, 0) = 0 then return 0; end if;
  k := r.commande_id;
  for i in 1 .. 20 loop
    exit when k is null;
    v_ids := v_ids || k;
    v_parts := v_parts || coalesce((select x.part from private.parts_rendues(p_boutique_id, k) x where x.remboursement_id = r.id), 0);
    v_ici := v_ici || least(v_parts[i], coalesce((select x.millimes from private.deductions_de(r) x where x.commande_id = k), 0));
    select c.echange_de into k from public.commandes c where c.boutique_id = p_boutique_id and c.id = k;
  end loop;
  v_reste := r.deduit_millimes - (select sum(x) from unnest(v_ici) x);
  for i in 1 .. cardinality(v_ids) loop
    v_plus := least(v_reste, v_parts[i] - v_ici[i]);
    if v_ids[i] = p_commande_id then return v_ici[i] + v_plus; end if;
    v_reste := v_reste - v_plus;
  end loop;
  return 0;
end;
$$;
revoke execute on function private.deduit_de(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- SkanFact : l'avoir porte tout ce qui revient ; le remboursement, l'argent sorti.
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$'montant', coalesce(s.montant_millimes, r.montant_millimes),
                     'servi'$a$,
  $b$'montant', greatest(coalesce(s.montant_millimes, r.montant_millimes) - private.deduit_de(r.boutique_id, r.id, s.commande_id), 0),
                     'servi'$b$,
  $a$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,$a$,
  $b$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,
                                   'argent', greatest(coalesce(e.montant_millimes, r.montant_millimes) - private.deduit_de(r.boutique_id, r.id, e.commande_id), 0),$b$);

-- ---------------------------------------------------------------------
-- Ce que lisent les écrans
-- ---------------------------------------------------------------------
-- Les écrans : ce qu'on peut rendre sur la commande, sur celle d'où vient un échange, au service après-vente ; et ce que
-- valent les pièces d'un échange qu'on annule en les gardant (« le client laisse la différence » : 107, pas 50).
select pg_temp.retouche('private.echange_lu(public.commandes)',
  $a$    'annulable', case when$a$,
  $b$    -- L'écart d'un compte professionnel se règle plus tard : ni « encaissé », ni « à encaisser à la livraison ».
    'reglement', private.reglement_convenu(p_e),
    'doit', (select private.peut_rendre(o, p_e.id) from public.commandes o where o.boutique_id = p_e.boutique_id and o.id = p_e.echange_de),
    'pieces_millimes', (select greatest(sum(private.prix_des_pieces(w.valeur, l.quantite, a.deja + t.quantite) - private.prix_des_pieces(w.valeur, l.quantite, a.deja))
                                        - coalesce((select sum(y.montant_millimes) from public.commande_remboursements y where y.boutique_id = p_e.boutique_id and y.echange_id = p_e.id), 0), 0)
                          from public.commandes o
                          cross join lateral private.valeurs_des_lignes(o) w
                          join public.commande_lignes l on l.boutique_id = o.boutique_id and l.id = w.ligne_id
                          join public.commande_retours t on t.boutique_id = o.boutique_id and t.ligne_id = l.id
                          join public.commande_remboursements x on x.boutique_id = t.boutique_id and x.id = t.remboursement_id and x.echange_id = p_e.id
                          cross join lateral (select coalesce(sum(z.quantite), 0)::integer as deja from public.commande_retours z
                                               where z.boutique_id = t.boutique_id and z.ligne_id = t.ligne_id and (z.created_at, z.id) < (t.created_at, t.id)) a
                         where o.boutique_id = p_e.boutique_id and o.id = p_e.echange_de),
    'annulable', case when$b$,
  $a$jsonb_build_object('montant_millimes', x.montant_millimes, 'mode', x.mode, 'code', p.code)$a$,
  $b$jsonb_build_object('montant_millimes', x.montant_millimes, 'deduit_millimes', x.deduit_millimes, 'mode', x.mode, 'code', p.code)$b$);
select pg_temp.retouche('private.echange_pour_acheteur(public.commandes)',
  $a$jsonb_build_object('montant_millimes', x.montant_millimes, 'mode', x.mode, 'code', cp.code)$a$,
  $b$jsonb_build_object('montant_millimes', x.montant_millimes, 'deduit_millimes', x.deduit_millimes, 'mode', x.mode, 'code', cp.code)$b$,
  -- Ce que l'ancienne pièce couvre : sans lui, l'écart offert passait pour payé et la livraison retenue pour offerte.
  $a$    'a_rendre', case when$a$, $b$    'echange_credit_millimes', case when p_c.echange_de is not null then p_c.echange_credit_millimes end,
    'a_rendre', case when$b$);
select pg_temp.retouche('public.courriels_commandes_file(uuid, integer)',
  $a$        'rendu', private.echange_pour_acheteur(v_c) -> 'rendu',$a$,
  $b$        'rendu', private.echange_pour_acheteur(v_c) -> 'rendu',
        'echange_credit_millimes', case when v_c.echange_de is not null then v_c.echange_credit_millimes end,$b$);
select pg_temp.retouche('private.compte_de_commande(public.commandes)',
  $a$'montant_millimes', r.montant_millimes, 'mode', r.mode, 'code', cp.code)$a$,
  $b$'montant_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'mode', r.mode, 'code', cp.code)$b$);
select pg_temp.retouche('public.gestion_echange(uuid, text)',
  $a$    'direction', private.est_membre($a$, $b$    'rendre', private.peut_rendre(v_c),
    -- Un écart à payer suivra les conditions du client (private.commande_reglement) ; null : à la livraison.
    'reglement', nullif(private.reglement_du_client(p_boutique_id, v_c.client_id), '{"moyen": "especes", "delai": 0}'::jsonb),
    'direction', private.est_membre($b$);
select pg_temp.retouche('public.gestion_retours_commande(uuid, text)',
  $a$    'par_avoir_millimes', private.regle_par_avoir(v_c),$a$, $b$    'par_avoir_millimes', private.regle_par_avoir(v_c), 'rendre', private.peut_rendre(v_c),$b$,
  $a$jsonb_build_object('montant_millimes', r.montant_millimes, 'mode', r.mode, 'le', r.created_at,$a$,
  $b$jsonb_build_object('montant_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'mode', r.mode, 'le', r.created_at,$b$,
  -- Ce qu'un échange rapporté depuis a déduit ici : le reçu disait « Reste payé 50,000 » à qui en avait donné 30.
  $a$    'remboursements', coalesce(($a$, $b$    'deduits_depuis', coalesce((
      select jsonb_agg(jsonb_build_object('numero', e.numero, 'montant_millimes', (r.deduit_ailleurs ->> v_c.id::text)::bigint, 'le', r.created_at) order by r.created_at)
        from public.commande_remboursements r join public.commandes e on e.boutique_id = r.boutique_id and e.id = r.commande_id
       where v_c.deduit_millimes > 0 and r.boutique_id = p_boutique_id and r.deduit_ailleurs ? v_c.id::text), '[]'::jsonb),
    'remboursements', coalesce(($b$);
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$                 'du_millimes', case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end,
                 'regle_millimes', v_c.regle_millimes,$a$, $b$                 'rendre', private.peut_rendre(v_c),$b$,
  $a$'montant_millimes', r.montant_millimes, 'le', rt.created_at,$a$, $b$'montant_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'le', rt.created_at,$b$);
-- La facture simple : l'avoir à faire, et l'avoir lui-même, disent ce qui a été déduit et ce qui a été rendu.
select pg_temp.retouche('public.gestion_facture_commande(uuid, text)',
  $a$                                   'mode', (select r.mode from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = a.remboursement_id)) order by a.le)$a$,
  $b$                                   'mode', (select r.mode from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = a.remboursement_id),
                                   'deduit_millimes', least(private.deduit_de(p_boutique_id, a.remboursement_id, v_c.id), a.montant)) order by a.le)$b$);
select pg_temp.retouche('public.gestion_faire_avoir(uuid, text, uuid, text, text)',
  $a$jsonb_build_object('mode', v_r.mode, 'le', v_r.created_at,$a$,
  $b$jsonb_build_object('mode', case when private.deduit_de(p_boutique_id, v_r.id, v_c.id) >= v_montant then 'deduit' else v_r.mode end, 'le', v_r.created_at,
                                        'deduit_millimes', least(private.deduit_de(p_boutique_id, v_r.id, v_c.id), v_montant),$b$);

-- Le client lisait « reste 87 à régler » alors que 57 venaient d'être déduits : ce qu'il doit vraiment.
select pg_temp.retouche('private.reglement_convenu(public.commandes)',
  $a$'regle_millimes', p_c.regle_millimes)$a$, $b$'regle_millimes', p_c.regle_millimes, 'reste_millimes', private.doit_encore(p_c))$b$);
