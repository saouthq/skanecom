-- =====================================================================
-- L'ARGENT DE SKANECOM, MOIS PAR MOIS ; CE QUI EST MIS DE CÔTÉ ; « IL DIT AVOIR
-- PAYÉ » (alpha, console N093, N122, N123)
--
-- « Combien SkanEcom m'a rapporté en décembre et en janvier ? » : Revenus
-- répondait pour le mois en cours, et « Ce mois est passé » pour les autres,
-- alors que la console garde ligne à ligne ce que SkanFact lui a montré
-- (plateforme.facturation_pieces, facturation_reglements). Chaque mois dit donc
-- ce qui a été facturé, ce qui est rentré, et ce qui restait dû le dernier soir.
-- La limite est dite : SkanFact ne montre à la console que les factures encore à
-- payer et le dernier règlement. Une facture sortie de sa liste sans que son
-- règlement ait été vu ne se compte pas dans le dû, et la page en donne le nombre.
--
-- Une facture « Ne pas la payer » sortait du total sans laisser de trace :
-- 236,810 TND de moins, et l'avoir qui l'annule jamais fait. Elle reste écrite,
-- « mise de côté », jusqu'à ce que SkanFact ne la réclame plus.
--
-- « Il dit avoir payé » : au téléphone, un client donne une date et une
-- référence. Rien pour le noter, et le message prêt le relançait quand même.
-- La facture reste due, au millime, jusqu'au règlement saisi dans SkanFact ;
-- seule la relance s'arrête, et cela se voit partout où la facture se lit.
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
-- 1. « Il dit avoir payé »
-- ---------------------------------------------------------------------
create table plateforme.factures_dites_payees (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  numero      text not null check (char_length(numero) between 1 and 60),
  -- Le jour où il dit avoir payé ; note_le : quand on nous l'a dit.
  le          date not null,
  moyen       text not null check (moyen in ('virement', 'versement', 'cheque', 'especes', 'autre')),
  reference   text check (char_length(reference) between 1 and 80),
  par         uuid references auth.users (id) on delete set null,
  note_le     timestamptz not null default now(),
  primary key (boutique_id, numero)
);
alter table plateforme.factures_dites_payees enable row level security;
revoke all on plateforme.factures_dites_payees from public, anon, authenticated;
comment on table plateforme.factures_dites_payees is 'Le client dit avoir payé cette facture d''abonnement : la relance s''arrête, la facture reste due jusqu''au règlement dans SkanFact.';

-- La facture telle que la console la suit : la consigne, et ce que le client dit avoir payé (par client SkanFact, comme la consigne).
create or replace function private.factures_suivies(p_boutique_id uuid, p_factures jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_boutiques uuid[] := private.boutiques_du_client(p_boutique_id);
begin
  if jsonb_typeof(p_factures) is distinct from 'array'
     or not (exists (select 1 from plateforme.factures_consignes c where c.boutique_id = any (v_boutiques))
             or exists (select 1 from plateforme.factures_dites_payees d where d.boutique_id = any (v_boutiques))) then
    return p_factures;
  end if;
  return coalesce((
    select jsonb_agg(f || case when c.numero is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
                       'consigne', case when c.genre is not null then jsonb_strip_nulls(jsonb_build_object('genre', c.genre, 'mot', c.mot, 'le', c.le)) end,
                       'pdf', p.nom,
                       'echeance_dite', case when c.genre = 'repoussee' then f ->> 'echeance' end,
                       'echeance', coalesce(c.echeance::text, f ->> 'echeance'))) end
                     || case when d.numero is null then '{}'::jsonb else jsonb_build_object('dite_payee', jsonb_strip_nulls(jsonb_build_object(
                       'le', d.le, 'moyen', d.moyen, 'reference', d.reference, 'note_le', d.note_le, 'par', private.nom_affiche(d.par)))) end order by rang)
      from jsonb_array_elements(p_factures) with ordinality x(f, rang)
      left join lateral (select k.* from plateforme.factures_consignes k where k.boutique_id = any (v_boutiques) and k.numero = f ->> 'numero' order by k.le desc, k.boutique_id limit 1) c on true
      left join lateral (select k.* from plateforme.factures_dites_payees k where k.boutique_id = any (v_boutiques) and k.numero = f ->> 'numero' order by k.note_le desc, k.boutique_id limit 1) d on true
      left join plateforme.ticket_fichiers p on p.chemin = c.pdf), '[]'::jsonb);
end;
$$;

-- Dite payée, elle reste due et échue, au millime ; elle ne fait plus de son client un retardataire.
select pg_temp.retouche('private.situation_du_jour(jsonb, jsonb)',
$a$  if v_dites then v_retard := null; end if;$a$,
$b$  if v_dites or exists (select 1 from jsonb_array_elements(p_factures) f where f ? 'dite_payee') then v_retard := null; end if;$b$,
$a$   where f ->> 'echeance' < v_auj and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' order by$a$,
$b$   where f ->> 'echeance' < v_auj and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' and not f ? 'dite_payee' order by$b$);

-- p_le null : finalement, il n'a pas payé (ou on s'est trompé de facture) ; la relance reprend.
create function public.console_facture_dite_payee(p_acteur uuid, p_boutique_id uuid, p_numero text, p_le date default null, p_moyen text default null, p_reference text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_boutiques uuid[] := private.boutiques_du_client(p_boutique_id);
  v_avant     plateforme.factures_dites_payees;
begin
  perform private.console_exige_admin(p_acteur);
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for update;
  select * into v_avant from plateforme.factures_dites_payees d where d.boutique_id = any (v_boutiques) and d.numero = p_numero order by d.note_le desc limit 1;
  if p_le is null then
    if v_avant.numero is null then return false; end if;
    delete from plateforme.factures_dites_payees d where d.boutique_id = any (v_boutiques) and d.numero = p_numero;
    perform private.console_trace(p_acteur, p_boutique_id, 'facturation.dite_payee', p_numero || ' : finalement, pas payée', to_jsonb(v_avant) - 'par' - 'boutique_id', null);
    return true;
  end if;
  if not exists (select 1 from plateforme.facturation_situations s, jsonb_array_elements(s.factures) f where s.boutique_id = p_boutique_id and f ->> 'numero' = p_numero) then
    raise exception 'Cette facture n''est plus à payer : relisez SkanFact' using errcode = 'no_data_found', hint = 'facture';
  end if;
  if p_le > private.jour_tunis() or p_le < private.jour_tunis() - 366 then
    raise exception 'Choisissez le jour où il dit avoir payé, aujourd''hui au plus tard' using errcode = 'check_violation', hint = 'le';
  end if;
  if p_moyen is null or p_moyen not in ('virement', 'versement', 'cheque', 'especes', 'autre') then
    raise exception 'Dites comment il a payé' using errcode = 'check_violation', hint = 'moyen';
  end if;
  if char_length(v_reference) > 80 then
    raise exception 'La référence fait 80 caractères au plus' using errcode = 'check_violation', hint = 'reference';
  end if;
  -- (deux clics : la même chose, dite une fois)
  if (v_avant.le, v_avant.moyen, v_avant.reference) is not distinct from (p_le, p_moyen, v_reference) then return false; end if;
  insert into plateforme.factures_dites_payees (boutique_id, numero, le, moyen, reference, par)
  values (coalesce(v_avant.boutique_id, p_boutique_id), p_numero, p_le, p_moyen, v_reference, p_acteur)
  on conflict (boutique_id, numero) do update set le = excluded.le, moyen = excluded.moyen, reference = excluded.reference, par = excluded.par, note_le = now();
  perform private.console_trace(p_acteur, p_boutique_id, 'facturation.dite_payee', p_numero || ' : il dit l''avoir payée le ' || to_char(p_le, 'DD/MM/YYYY'),
    null, jsonb_strip_nulls(jsonb_build_object('le', p_le, 'moyen', p_moyen, 'reference', v_reference)));
  return true;
end;
$$;
revoke execute on function public.console_facture_dite_payee(uuid, uuid, text, date, text, text) from public, anon, authenticated;
grant execute on function public.console_facture_dite_payee(uuid, uuid, text, date, text, text) to service_role;

-- Le commerçant lit que c'est noté : il ne se demande pas si son virement est arrivé.
select pg_temp.retouche('public.gestion_abonnement(uuid)',
$a$'consigne', x -> 'consigne', 'pdf', x ->> 'pdf')$a$,
$b$'consigne', x -> 'consigne', 'pdf', x ->> 'pdf', 'dite_payee', (x -> 'dite_payee') - 'par' - 'note_le')$b$);

-- « À surveiller » : la plus ancienne échéance qu'on peut encore réclamer, et ce qui est dit payé sans que SkanFact le sache.
select pg_temp.retouche('public.console_pilotage()',
$a$                                                  where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer'),$a$,
$b$                                                  where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' and not f ? 'dite_payee'),$b$,
$a$                                                where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' order by f ->> 'echeance' limit 1),$a$,
$b$                                                where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' and not f ? 'dite_payee' order by f ->> 'echeance' limit 1),
                                    'dite_payee', (select (f -> 'dite_payee') || jsonb_build_object('numero', f ->> 'numero', 'reste', f ->> 'reste') from jsonb_array_elements(s.factures) f
                                                    where f ? 'dite_payee' and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' order by f #>> '{dite_payee,le}', f ->> 'numero' limit 1),$b$);

-- Les factures du mois : « Partie », et ce que le client en dit.
select pg_temp.retouche('public.console_echeances(uuid)',
$a$'consigne', f #>> '{consigne,genre}')$a$, $b$'consigne', f #>> '{consigne,genre}', 'dite_payee', f #>> '{dite_payee,le}')$b$);

create or replace function private.effacement_garde()
returns table (tableau text, pourquoi text) language sql immutable set search_path = '' as $$
  values
    ('plateforme.departs',                  'la preuve de l''effacement'),
    ('plateforme.pieces_conservees',        'les ventes, sans donnée d''acheteur : dix ans'),
    ('plateforme.journal_audit',            'le journal : qui a fait quoi, et quand'),
    ('plateforme.conditions_acceptations',  'la preuve du contrat'),
    ('plateforme.facturation_liens',        'le client et le contrat dans SkanFact'),
    ('plateforme.facturation_situations',   'ce que SkanEcom lui a facturé'),
    ('plateforme.facturation_pieces',       'ce que SkanEcom lui a facturé'),
    ('plateforme.facturation_reglements',   'ce qu''elle a réglé à SkanEcom'),
    ('plateforme.factures_consignes',       'ce que SkanEcom lui a dit de ses factures'),
    ('plateforme.factures_dites_payees',    'les factures SkanEcom qu''elle dit avoir payées'),
    ('plateforme.credits_envoi',            'les forfaits d''envoi vendus'),
    ('plateforme.consommations',            'les envois comptés, sans destinataire'),
    ('plateforme.skanfact_coupures',        'la clé de sa connexion SkanFact, le temps de la couper'),
    ('plateforme.prospects',                'votre fichier de prospects')
$$;

-- ---------------------------------------------------------------------
-- 2. Le livre, facture par facture
-- ---------------------------------------------------------------------
-- Une ligne par facture (deux boutiques d'un même client : une seule fois), avec ce qu'il en reste à la dernière lecture.
-- `sortie` : SkanFact ne la montre plus, elle est réglée ou annulée.
create function private.livre_des_pieces()
returns table (boutique_id uuid, client uuid, numero text, le date, net bigint, reste bigint, annulee boolean, sortie boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  with lues as materialized (
    select distinct on (l.client) l.client, s.factures
      from plateforme.facturation_liens l join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
     order by l.client, s.lue_le desc nulls last, l.boutique_id
  ), encore as materialized (
    select x.client, coalesce(f ->> 'id', f ->> 'numero') as piece, private.dinars_en_millimes(f ->> 'reste') as reste
      from lues x cross join lateral jsonb_array_elements(case when jsonb_typeof(x.factures) = 'array' then x.factures else '[]'::jsonb end) f
  )
  select distinct on (p.client, p.piece) p.boutique_id, p.client, p.numero, p.le, p.net_millimes, coalesce(e.reste, 0),
         exists (select 1 from plateforme.factures_consignes c where c.boutique_id = private.consigne_ou(p.boutique_id, p.numero) and c.numero = p.numero and c.genre = 'ne_pas_payer'),
         e.piece is null
    from plateforme.facturation_pieces p
    join plateforme.facturation_liens l on l.boutique_id = p.boutique_id and l.client = p.client
    join plateforme.boutiques b on b.id = p.boutique_id and not b.demonstration
    left join encore e on e.client = p.client and e.piece = p.piece
   order by p.client, p.piece, b.nom, p.boutique_id;
end;
$$;

create function private.livre_des_reglements()
returns table (boutique_id uuid, client uuid, le date, montant bigint, facture text)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select distinct on (p.client, p.le, p.montant_millimes, p.facture) p.boutique_id, p.client, p.le, p.montant_millimes, p.facture
    from plateforme.facturation_reglements p
    join plateforme.facturation_liens l on l.boutique_id = p.boutique_id and l.client = p.client
    join plateforme.boutiques b on b.id = p.boutique_id and not b.demonstration
   order by p.client, p.le, p.montant_millimes, p.facture, b.nom, p.boutique_id;
end;
$$;

-- Ce qui restait dû ce soir-là, facture par facture : son reste d'aujourd'hui, et ce qui a été réglé depuis.
-- Sortie de la liste sans règlement vu : on ne sait pas quand (reste null). Une facture à ne pas payer n'est plus due.
create function private.pieces_dues_le(p_jour date)
returns table (boutique_id uuid, client uuid, numero text, le date, net bigint, du bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  with r as materialized (select x.client, x.facture, x.le, x.montant from private.livre_des_reglements() x where x.facture <> '')
  select p.boutique_id, p.client, p.numero, p.le, p.net,
         case when p.sortie and not exists (select 1 from r where r.client = p.client and r.facture = p.numero) then null
              else least(p.net, p.reste + coalesce((select sum(r.montant) from r where r.client = p.client and r.facture = p.numero and r.le > p_jour), 0))::bigint end
    from private.livre_des_pieces() p
   where p.le <= p_jour and not p.annulee;
end;
$$;
revoke execute on function private.livre_des_pieces(), private.livre_des_reglements(), private.pieces_dues_le(date) from public, anon, authenticated, service_role;

-- Les mois, du premier que SkanFact a montré à celui-ci ; p_mois : le détail de l'un d'eux.
create function public.console_revenus_mois(p_acteur uuid, p_mois date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_ce_mois date := date_trunc('month', private.jour_tunis())::date;
  v_premier date;
  v_mois    date := date_trunc('month', p_mois)::date;
begin
  perform private.console_exige_admin(p_acteur);
  select date_trunc('month', min(x.le))::date into v_premier
    from (select p.le from private.livre_des_pieces() p union all select r.le from private.livre_des_reglements() r) x;
  -- (cinq ans au plus : au-delà, c'est le livre de SkanFact)
  v_premier := greatest(least(coalesce(v_premier, v_ce_mois), v_ce_mois), (v_ce_mois - interval '59 months')::date);
  return jsonb_build_object(
    'depuis', v_premier,
    'mois', (select jsonb_agg(private.mois_facture_encaisse(m::date) || (
                       select jsonb_build_object('du', coalesce(sum(d.du), 0), 'dues', count(*) filter (where d.du > 0), 'inconnues', count(*) filter (where d.du is null))
                         from private.pieces_dues_le(least((m + interval '1 month')::date - 1, private.jour_tunis())) d) order by m desc)
               from generate_series(v_premier::timestamp, v_ce_mois::timestamp, interval '1 month') m),
    'detail', case when v_mois is not null then jsonb_build_object(
      'mois', v_mois,
      'pieces', coalesce((select jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom, 'numero', p.numero, 'le', p.le, 'net', p.net, 'reste', p.reste, 'annulee', p.annulee, 'sortie', p.sortie) order by p.le, p.numero)
                            from private.livre_des_pieces() p join plateforme.boutiques b on b.id = p.boutique_id
                           where p.le >= v_mois and p.le < v_mois + interval '1 month'), '[]'::jsonb),
      'reglements', coalesce((select jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom, 'le', r.le, 'montant', r.montant, 'facture', nullif(r.facture, '')) order by r.le, b.nom)
                                from private.livre_des_reglements() r join plateforme.boutiques b on b.id = r.boutique_id
                               where r.le >= v_mois and r.le < v_mois + interval '1 month'), '[]'::jsonb),
      'dues', coalesce((select jsonb_agg(jsonb_build_object('slug', b.slug, 'nom', b.nom, 'numero', d.numero, 'le', d.le, 'net', d.net, 'du', d.du) order by d.le, d.numero)
                          from private.pieces_dues_le(least((v_mois + interval '1 month')::date - 1, private.jour_tunis())) d join plateforme.boutiques b on b.id = d.boutique_id
                         where d.du is distinct from 0), '[]'::jsonb)) end);
end;
$$;
revoke execute on function public.console_revenus_mois(uuid, date) from public, anon, authenticated;
grant execute on function public.console_revenus_mois(uuid, date) to service_role;

-- ---------------------------------------------------------------------
-- 3. Revenus : ce qui est mis de côté, ce qui est dit payé
-- ---------------------------------------------------------------------
-- Tant que SkanFact les réclame : l'avoir fait, ou le règlement saisi, elles sortent d'elles-mêmes.
create function private.factures_a_part()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select jsonb_build_object(
             'mis_de_cote', coalesce(jsonb_agg(x.ligne || jsonb_strip_nulls(jsonb_build_object('mot', x.f #>> '{consigne,mot}', 'le', x.f #>> '{consigne,le}')) order by x.f ->> 'datePiece', x.numero)
                              filter (where x.f #>> '{consigne,genre}' = 'ne_pas_payer'), '[]'::jsonb),
             'dites_payees', coalesce(jsonb_agg(x.ligne || ((x.f -> 'dite_payee') - 'note_le') order by x.f #>> '{dite_payee,le}', x.numero)
                               filter (where x.f ? 'dite_payee' and coalesce(x.f #>> '{consigne,genre}', '') <> 'ne_pas_payer'), '[]'::jsonb))
      from (select distinct on (l.client, f ->> 'numero') f, f ->> 'numero' as numero,
                   jsonb_build_object('slug', b.slug, 'nom', b.nom, 'numero', f ->> 'numero', 'reste', f ->> 'reste', 'devise', f ->> 'devise') as ligne
              from plateforme.facturation_liens l
              join plateforme.boutiques b on b.id = l.boutique_id and not b.demonstration
              join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
             cross join lateral jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then private.factures_suivies(l.boutique_id, s.factures) else '[]'::jsonb end) f
             where s.lue_le = (select max(z.lue_le) from plateforme.facturation_liens y join plateforme.facturation_situations z on z.boutique_id = y.boutique_id where y.client = l.client)
             order by l.client, f ->> 'numero', b.nom) x
     where private.dinars_en_millimes(x.f ->> 'reste') > 0);
end;
$$;
revoke execute on function private.factures_a_part() from public, anon, authenticated, service_role;

select pg_temp.retouche('public.console_revenus(uuid)',
$a$    'formules', coalesce(($a$, $b$    'a_part', private.factures_a_part(),
    'formules', coalesce(($b$);

notify pgrst, 'reload schema';
