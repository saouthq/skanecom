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
-- l'argent reçu, une seule fois. La pièce reçue en échange d'une vente
-- jamais réglée, rapportée à son tour, ne se rembourse pas non plus.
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

-- Il règle plus tard : ce qu'il doit encore sur cette commande.
create function private.doit_encore(p_c public.commandes)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_c.mode_paiement = 'echeance' then greatest(p_c.total_millimes - p_c.rembourse_millimes - p_c.regle_millimes, 0) else 0 end::bigint;
$$;
revoke execute on function private.doit_encore(public.commandes) from public, anon, authenticated, service_role;

-- Ce qu'on peut lui rendre, quand cette commande ou celle d'où vient l'échange se règle plus tard ; null : payée à la
-- livraison, rien de particulier. recu_millimes : ce qui est vraiment entré sur la vente et ses échanges, avoirs dépensés
-- compris, moins ce qui en est déjà ressorti (la même somme ne sort pas deux fois). origine : une vente d'avant, pas
-- encore réglée. p_sauf : un échange qu'on annule, son argent repart avec lui. Les écrans et la règle
-- (private.controle_rendu) lisent la même chose.
create function private.peut_rendre(p_c public.commandes, p_sauf uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k         public.commandes := p_c;
  v_plus_tard boolean := p_c.mode_paiement = 'echeance';
  v_origine jsonb;
  v_recu    bigint;
begin
  for i in 1 .. 20 loop
    exit when k.echange_de is null;
    select * into k from public.commandes c where c.boutique_id = p_c.boutique_id and c.id = k.echange_de;
    v_plus_tard := v_plus_tard or k.mode_paiement = 'echeance';
    if v_origine is null and private.doit_encore(k) > 0 then
      v_origine := jsonb_build_object('numero', k.numero, 'du_millimes', private.doit_encore(k));
    end if;
  end loop;
  if not v_plus_tard then return null; end if;
  with recursive famille as (
    select k.id
    union
    select c.id from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.echange_de = f.id and c.statut not in ('annulee', 'refusee')
                                               and c.id is distinct from p_sauf
  )
  select sum(case when c.mode_paiement = 'echeance' then c.regle_millimes when c.statut = 'livree' or c.statut_paiement = 'paye' then c.total_millimes else 0 end
             + private.regle_par_avoir(c)
             - coalesce((select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = c.boutique_id and r.commande_id = c.id), 0))
    into v_recu from famille f join public.commandes c on c.boutique_id = p_c.boutique_id and c.id = f.id;
  return jsonb_build_object('du_millimes', private.doit_encore(p_c), 'regle_millimes', p_c.regle_millimes, 'par_avoir_millimes', private.regle_par_avoir(p_c),
                            'recu_millimes', greatest(v_recu, 0), 'origine', v_origine);
end;
$$;
revoke execute on function private.peut_rendre(public.commandes, uuid) from public, anon, authenticated, service_role;

-- Ce qui revient au client, et comment : ce qu'il doit encore se déduit d'abord, le reste seul lui est rendu, et
-- seulement de l'argent reçu. Lui rendre tout effaçait aussi sa dette, et la boutique le perdait deux fois ; lui faire
-- noter un règlement qu'il n'a pas fait pour pouvoir rendre faisait sortir trop (relecture des écrans). Rend la part déduite.
create function private.controle_rendu(p_c public.commandes, p_mode text, p_montant bigint)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_du     bigint := private.doit_encore(p_c);
  v_deduit bigint := least(p_montant, v_du);
  v_reste  bigint := p_montant - v_deduit;  -- ce qui sort
  d        jsonb;
  v_recu   bigint;
  v_noter  bigint;
begin
  if p_mode is null or p_mode not in ('deduit', 'especes', 'virement', 'avoir') then return 0; end if;
  if p_mode = 'deduit' and v_reste > 0 then
    raise exception 'C''est plus qu''il ne doit encore sur cette commande : %', private.montant_lisible(v_du)
      || case when v_du > 0 then '. Dites comment vous lui rendez le reste, ' || private.montant_lisible(v_reste) else '' end
      using errcode = 'check_violation', hint = 'montant';
  end if;
  if v_reste = 0 then return v_deduit; end if;
  d := private.peut_rendre(p_c);
  if d is null then return 0; end if;
  if p_mode <> 'avoir' and p_c.mode_paiement = 'echeance' and p_c.echange_de is null and p_c.regle_millimes = 0 and private.regle_par_avoir(p_c) > 0 then
    raise exception 'Il a réglé avec un avoir : rendez-lui % en avoir', private.montant_lisible(v_reste) using errcode = 'check_violation', hint = 'mode';
  end if;
  v_recu := (d ->> 'recu_millimes')::bigint;
  -- Une pièce reçue en échange : ce que le client a donné pour elle est resté à la vente d'origine. Y a-t-il été payé ?
  if v_reste > v_recu and d ->> 'origine' is not null then
    v_noter := least(v_reste - v_recu, (d #>> '{origine,du_millimes}')::bigint);
    raise exception 'La commande d''origine, %, n''est pas encore réglée. Notez-y d''abord % de règlement, puis rendez-lui % ici : %',
      d #>> '{origine,numero}', private.montant_lisible(v_noter), private.montant_lisible(p_montant),
      case when v_reste > v_noter then 'il n''en sort que ' || private.montant_lisible(v_reste - v_noter) else 'rien ne sort de la caisse' end
      using errcode = 'check_violation', hint = 'mode';
  elsif v_reste > v_recu then
    raise exception 'On ne rend que de l''argent reçu : % au plus, %', private.montant_lisible(v_du + v_recu),
      case when v_du > 0 then 'dont ' || private.montant_lisible(v_du) || ' déduits de ce qu''il doit' else 'le reste lui a déjà été rendu' end
      using errcode = 'check_violation', hint = 'montant';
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
    v_deduit := private.controle_rendu(v_c, v_rendre_mode, (v_ch ->> 'a_rendre_millimes')::bigint);
    if v_deduit = (v_ch ->> 'a_rendre_millimes')::bigint then v_rendre_mode := 'deduit'; end if;
  end if;$b$,
  $a$  v_remb2   uuid;$a$, $b$  v_remb2   uuid;
  v_deduit  bigint := 0;$b$,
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
  $b$  if v_rendre > 0 and private.doit_encore(v_c) > 0 then
    raise exception 'Il doit encore % sur cette commande : le livreur ne lui remet rien, vous ferez le compte quand la pièce sera revenue', private.montant_lisible(private.doit_encore(v_c))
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
  $a$(select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'avoir')$a$,
  $b$(select sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'avoir')$b$,
  $a$(select sum(r.montant_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees) and r.mode = 'deduit')$a$,
  $b$(select sum(r.deduit_millimes) from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.commande_id in (select id from livrees))$b$);
select pg_temp.retouche('private.caisse_du_jour(uuid, uuid, date)',
  $a$sum(r.montant_millimes) from public.commande_remboursements r$a$, $b$sum(r.montant_millimes - r.deduit_millimes) from public.commande_remboursements r$b$);
select pg_temp.retouche('public.gestion_sortie_caisse(uuid, text, boolean, uuid)',
  $a$jsonb_build_object('montant', v_r.montant_millimes,$a$, $b$jsonb_build_object('montant', v_r.montant_millimes - v_r.deduit_millimes,$b$);
-- Le code d'un avoir, et l'e-mail qui l'annonce : ce qui est rendu, pas ce qui est déduit.
select pg_temp.retouche('private.avoir_creer()',
  $a$new.montant_millimes < 1000$a$, $b$new.montant_millimes - new.deduit_millimes < 1000$b$,
  $a$least(new.montant_millimes, 100000000)$a$, $b$least(new.montant_millimes - new.deduit_millimes, 100000000)$b$);
select pg_temp.retouche('private.avoir_previent()',
  $a$'montant_millimes', new.montant_millimes,$a$, $b$'montant_millimes', new.montant_millimes - new.deduit_millimes,$b$);
-- SkanFact : l'avoir porte tout ce qui revient ; le remboursement, l'argent sorti. Le déduit touche la commande du
-- remboursement : la part d'une autre facture (un échange) est toute en argent.
select pg_temp.retouche('public.skanfact_file(uuid, text)',
  $a$'montant', coalesce(s.montant_millimes, r.montant_millimes),
                     'servi'$a$,
  $b$'montant', greatest(coalesce(s.montant_millimes, r.montant_millimes) - case when r.commande_id = s.commande_id then r.deduit_millimes else 0 end, 0),
                     'servi'$b$,
  $a$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,$a$,
  $b$jsonb_build_object('montant', coalesce(e.montant_millimes, r.montant_millimes), 'mode', r.mode,
                                   'argent', greatest(coalesce(e.montant_millimes, r.montant_millimes) - case when r.commande_id = e.commande_id then r.deduit_millimes else 0 end, 0),$b$);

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
  $b$jsonb_build_object('montant_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'mode', r.mode, 'le', r.created_at,$b$);
select pg_temp.retouche('public.gestion_sav(uuid, text)',
  $a$                 'du_millimes', case when v_c.mode_paiement = 'echeance' then greatest(v_c.total_millimes - v_c.rembourse_millimes - v_c.regle_millimes, 0) else 0 end,
                 'regle_millimes', v_c.regle_millimes,$a$, $b$                 'rendre', private.peut_rendre(v_c),$b$,
  $a$'montant_millimes', r.montant_millimes, 'le', rt.created_at,$a$, $b$'montant_millimes', r.montant_millimes, 'deduit_millimes', r.deduit_millimes, 'le', rt.created_at,$b$);
-- La facture simple : l'avoir à faire, et l'avoir lui-même, disent ce qui a été déduit et ce qui a été rendu.
select pg_temp.retouche('public.gestion_facture_commande(uuid, text)',
  $a$                                   'mode', (select r.mode from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = a.remboursement_id)) order by a.le)$a$,
  $b$                                   'mode', (select r.mode from public.commande_remboursements r where r.boutique_id = p_boutique_id and r.id = a.remboursement_id),
                                   'deduit_millimes', (select least(r.deduit_millimes, a.montant) from public.commande_remboursements r
                                                        where r.boutique_id = p_boutique_id and r.id = a.remboursement_id and r.commande_id = v_c.id)) order by a.le)$b$);
select pg_temp.retouche('public.gestion_faire_avoir(uuid, text, uuid, text, text)',
  $a$jsonb_build_object('mode', v_r.mode, 'le', v_r.created_at,$a$,
  $b$jsonb_build_object('mode', case when v_r.commande_id = v_c.id and v_r.deduit_millimes >= v_montant then 'deduit' else v_r.mode end, 'le', v_r.created_at,
                                        'deduit_millimes', case when v_r.commande_id = v_c.id then least(v_r.deduit_millimes, v_montant) else 0 end,$b$);

-- Le client lisait « reste 87 à régler » alors que 57 venaient d'être déduits : ce qu'il doit vraiment.
select pg_temp.retouche('private.reglement_convenu(public.commandes)',
  $a$'regle_millimes', p_c.regle_millimes)$a$, $b$'regle_millimes', p_c.regle_millimes, 'reste_millimes', private.doit_encore(p_c))$b$);
