-- =====================================================================
-- Ce qui est vendu, facturé, encaissé ; la facture en retard qu'on relance ;
-- celle qu'on a dit de ne pas payer (alpha, console N107, N108, N112, N118,
-- et Mourad N066).
--
-- « Revenu mensuel attendu 635,336 HT, 6 boutiques payantes sur 6 », quand
-- une seule avait un contrat et n'avait encore rien payé : la page comptait
-- les formules, pas l'argent. Elle a besoin de trois nombres. SkanFact ne
-- dit que ce qui reste à payer et le dernier règlement : la base garde donc
-- ce que chaque lecture a montré, facture par facture, règlement par règlement.
--
-- Une facture en retard de 63 jours n'avait ni bouton « Relancer », ni trace
-- d'une relance. Et une facture que SkanEcom avait dit de ne pas payer
-- s'affichait « en retard » chez le commerçant : la console peut maintenant
-- l'écrire sur la facture elle-même, repousser son échéance, y joindre le PDF.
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
-- 1. Le livre : ce que chaque lecture de SkanFact a montré
-- ---------------------------------------------------------------------
-- (rangé par client SkanFact : une boutique reliée à un autre client ne garde pas les factures du premier, et deux
--  boutiques d'un même client ne comptent pas deux fois la même facture)
create table plateforme.facturation_pieces (
  boutique_id  uuid not null references plateforme.boutiques (id) on delete cascade,
  client       uuid not null,
  piece        text not null check (char_length(piece) between 1 and 100),
  numero       text check (char_length(numero) between 1 and 60),
  le           date not null,
  net_millimes bigint not null check (net_millimes >= 0),
  vue_le       timestamptz not null default now(),
  primary key (boutique_id, client, piece)
);
create index facturation_pieces_par_date on plateforme.facturation_pieces (le);
create table plateforme.facturation_reglements (
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  client           uuid not null,
  le               date not null,
  montant_millimes bigint not null check (montant_millimes > 0),
  facture          text not null default '' check (char_length(facture) <= 60),
  vu_le            timestamptz not null default now(),
  primary key (boutique_id, client, le, montant_millimes, facture)
);
create index facturation_reglements_par_date on plateforme.facturation_reglements (le);
comment on table plateforme.facturation_pieces is 'Les factures d''abonnement que SkanFact a montrées, une ligne chacune : payées, elles quittent sa liste, pas celle-ci.';
comment on table plateforme.facturation_reglements is 'Les règlements que SkanFact a montrés (« dernier règlement » de chaque lecture).';

-- ---------------------------------------------------------------------
-- 2. Ce qu'on a dit au client sur une facture, et les relances
-- ---------------------------------------------------------------------
create table plateforme.factures_consignes (
  boutique_id uuid not null references plateforme.boutiques (id) on delete cascade,
  numero      text not null check (char_length(numero) between 1 and 60),
  -- « ne_pas_payer » : elle sort du reste à payer et des retards ; « repoussee » : son échéance devient `echeance`.
  genre       text check (genre in ('ne_pas_payer', 'repoussee')),
  echeance    date,
  mot         text check (char_length(mot) between 1 and 300),
  -- Son PDF, déposé et chiffré comme un document d'assistance.
  pdf         text references plateforme.ticket_fichiers (chemin) on delete set null,
  par         uuid references auth.users (id) on delete set null,
  le          timestamptz not null default now(),
  primary key (boutique_id, numero),
  check ((genre = 'repoussee') = (echeance is not null) or genre is null)
);
create table plateforme.factures_relances (
  id               uuid primary key default gen_random_uuid(),
  boutique_id      uuid not null references plateforme.boutiques (id) on delete cascade,
  canal            text not null check (canal in ('email', 'whatsapp', 'appel')),
  numeros          text[] not null,
  montant_millimes bigint not null check (montant_millimes > 0),
  a_qui            text check (char_length(a_qui) between 1 and 300),
  par              uuid references auth.users (id) on delete set null,
  le               timestamptz not null default now()
);
create index factures_relances_par_boutique on plateforme.factures_relances (boutique_id, le desc);

alter table plateforme.facturation_pieces enable row level security;
alter table plateforme.facturation_reglements enable row level security;
alter table plateforme.factures_consignes enable row level security;
alter table plateforme.factures_relances enable row level security;
revoke all on plateforme.facturation_pieces, plateforme.facturation_reglements, plateforme.factures_consignes, plateforme.factures_relances from public, anon, authenticated;

-- Une boutique effacée : ce que SkanEcom lui a facturé reste, comme ses liens et ses situations. (Les relances partent :
-- elles portent le numéro ou l'adresse de la personne relancée.)
select pg_temp.retouche('private.effacement_garde()', $a$    ('plateforme.credits_envoi',$a$,
  $b$    ('plateforme.facturation_pieces',       'ce que SkanEcom lui a facturé'),
    ('plateforme.facturation_reglements',   'ce qu''elle a réglé à SkanEcom'),
    ('plateforme.factures_consignes',       'ce que SkanEcom lui a dit de ses factures'),
    ('plateforme.credits_envoi',$b$);

-- « 237.810 » → 237810 ; null si ce n'est pas un nombre.
create function private.dinars_en_millimes(p_texte text)
returns bigint language sql immutable set search_path = '' as $$
  select case when p_texte ~ '^\d{1,12}(\.\d{1,3})?$' then round(p_texte::numeric * 1000)::bigint end
$$;

create function private.livre_des_factures()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_client uuid := (select l.client from plateforme.facturation_liens l where l.boutique_id = new.boutique_id);
  v_regle  jsonb := new.situation -> 'dernierReglement';
begin
  if v_client is null then return null; end if;
  insert into plateforme.facturation_pieces (boutique_id, client, piece, numero, le, net_millimes)
  select distinct on (coalesce(f ->> 'id', f ->> 'numero')) new.boutique_id, v_client, coalesce(f ->> 'id', f ->> 'numero'), nullif(left(f ->> 'numero', 60), ''),
         (f ->> 'datePiece')::date, private.dinars_en_millimes(f ->> 'netAPayer')
    from jsonb_array_elements(new.factures) f
   where coalesce(f ->> 'id', f ->> 'numero', '') <> '' and f ->> 'datePiece' ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(f ->> 'devise', 'TND') = 'TND'
     and private.dinars_en_millimes(f ->> 'netAPayer') is not null
  on conflict (boutique_id, client, piece) do update
    set numero = excluded.numero, le = excluded.le, net_millimes = excluded.net_millimes
    where (facturation_pieces.numero, facturation_pieces.le, facturation_pieces.net_millimes) is distinct from (excluded.numero, excluded.le, excluded.net_millimes);
  if jsonb_typeof(v_regle) = 'object' and coalesce(v_regle ->> 'devise', 'TND') = 'TND' and v_regle ->> 'date' ~ '^\d{4}-\d{2}-\d{2}'
     and private.dinars_en_millimes(v_regle ->> 'montant') > 0 then
    insert into plateforme.facturation_reglements (boutique_id, client, le, montant_millimes, facture)
    values (new.boutique_id, v_client, left(v_regle ->> 'date', 10)::date, private.dinars_en_millimes(v_regle ->> 'montant'), coalesce(left(v_regle ->> 'facture', 60), ''))
    on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function private.dinars_en_millimes(text), private.livre_des_factures() from public, anon, authenticated, service_role;

create trigger livre_des_factures after insert or update on plateforme.facturation_situations
  for each row execute function private.livre_des_factures();
-- Ce qui est déjà lu entre au livre.
update plateforme.facturation_situations set lue_le = lue_le;

-- ---------------------------------------------------------------------
-- 3. La consigne suit la facture partout où elle se lit
-- ---------------------------------------------------------------------
create function private.factures_suivies(p_boutique_id uuid, p_factures jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_factures) is distinct from 'array'
     or not exists (select 1 from plateforme.factures_consignes c where c.boutique_id = p_boutique_id) then
    return p_factures;
  end if;
  return coalesce((
    select jsonb_agg(f || case when c.numero is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
                       'consigne', case when c.genre is not null then jsonb_strip_nulls(jsonb_build_object('genre', c.genre, 'mot', c.mot, 'le', c.le)) end,
                       'pdf', p.nom,
                       'echeance_dite', case when c.genre = 'repoussee' then f ->> 'echeance' end,
                       'echeance', coalesce(c.echeance::text, f ->> 'echeance'))) end order by rang)
      from jsonb_array_elements(p_factures) with ordinality x(f, rang)
      left join plateforme.factures_consignes c on c.boutique_id = p_boutique_id and c.numero = f ->> 'numero'
      left join plateforme.ticket_fichiers p on p.chemin = c.pdf), '[]'::jsonb);
end;
$$;
revoke execute on function private.factures_suivies(uuid, jsonb) from public, anon, authenticated, service_role;

-- La situation d'aujourd'hui (…_echu_du_jour) écoute aussi la consigne : dès qu'une facture en porte une, ses soldes et
-- son retard se recomptent sur les factures, sans croire l'échu que SkanFact avait compté avec elle.
create or replace function private.situation_du_jour(p_situation jsonb, p_factures jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_jour    constant date := private.jour_tunis();
  v_auj     constant text := v_jour::text;
  v_soldes  jsonb;
  v_retard  jsonb := case when jsonb_typeof(p_situation -> 'retard') = 'object' then p_situation -> 'retard' end;
  v_vieille jsonb;
  v_dites   boolean;
begin
  if p_situation is null or jsonb_typeof(p_factures) is distinct from 'array' then return p_situation; end if;
  v_dites := exists (select 1 from jsonb_array_elements(p_factures) f where f ? 'consigne');
  if jsonb_typeof(p_situation -> 'soldes') = 'array' then
    select coalesce(jsonb_agg(case when v_dites and y.dites > 0 then s || jsonb_build_object('reste', x.reste::text, 'facturesAPayer', x.n_reste, 'echu', x.echu::text, 'facturesEchues', x.n)
                                   when x.n > 0 and x.echu > coalesce((s ->> 'echu')::numeric, 0)
                                   then s || jsonb_build_object('echu', x.echu::text, 'facturesEchues', greatest(x.n, (s ->> 'facturesEchues')::integer)) else s end order by rang)
                      -- (plus rien à payer dans cette monnaie : la ligne part, et l'écran dit « À jour »)
                      filter (where not (v_dites and y.dites > 0 and x.n_reste = 0)), '[]'::jsonb)
      into v_soldes
      from jsonb_array_elements(p_situation -> 'soldes') with ordinality y0(s, rang)
     cross join lateral (select count(*) filter (where f ->> 'echeance' < v_auj)::integer as n, coalesce(sum((f ->> 'reste')::numeric) filter (where f ->> 'echeance' < v_auj), 0.000) as echu,
                                count(*)::integer as n_reste, coalesce(sum((f ->> 'reste')::numeric), 0.000) as reste
                           from jsonb_array_elements(p_factures) f
                          where f ->> 'devise' = s ->> 'devise' and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer') x
     cross join lateral (select count(*) as dites from jsonb_array_elements(p_factures) f where f ->> 'devise' = s ->> 'devise' and f ? 'consigne') y;
    p_situation := p_situation || jsonb_build_object('soldes', v_soldes);
  end if;
  select f into v_vieille from jsonb_array_elements(p_factures) f
   where f ->> 'echeance' < v_auj and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' order by f ->> 'echeance', f ->> 'numero' limit 1;
  if v_dites then v_retard := null; end if;
  if v_vieille is not null and (v_retard is null or v_vieille ->> 'echeance' < v_retard ->> 'depuis') then
    v_retard := jsonb_build_object('depuis', v_vieille -> 'echeance', 'numero', v_vieille -> 'numero', 'ecran', v_vieille -> 'ecran');
  end if;
  return p_situation || jsonb_build_object('retard', case when coalesce(v_retard ->> 'depuis', '') !~ '^\d{4}-\d{2}-\d{2}$' then v_retard
                                                          else v_retard || jsonb_build_object('jours', v_jour - (v_retard ->> 'depuis')::date) end);
end;
$$;
revoke execute on function private.situation_du_jour(jsonb, jsonb) from public, anon, authenticated, service_role;

-- Écrire la consigne d'une facture, ou l'enlever (p_genre null).
create function public.console_consigne_facture(p_acteur uuid, p_boutique_id uuid, p_numero text, p_genre text, p_echeance date default null, p_mot text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_f     jsonb;
  v_genre text := nullif(p_genre, '');
  v_mot   text := nullif(btrim(coalesce(p_mot, '')), '');
begin
  perform private.console_exige_super_admin(p_acteur);
  select f into v_f from plateforme.facturation_situations s, jsonb_array_elements(s.factures) f where s.boutique_id = p_boutique_id and f ->> 'numero' = p_numero;
  if v_f is null then
    raise exception 'Cette facture n''est plus à payer : relisez SkanFact' using errcode = 'no_data_found', hint = 'facture';
  end if;
  if v_genre is not null and v_genre not in ('ne_pas_payer', 'repoussee') then
    raise exception 'Dites ce que le client doit faire' using errcode = 'check_violation', hint = 'genre';
  end if;
  if v_genre = 'repoussee' and (p_echeance is null or p_echeance < private.jour_tunis() or p_echeance > private.jour_tunis() + 366) then
    raise exception 'Choisissez la nouvelle échéance, à partir d''aujourd''hui' using errcode = 'check_violation', hint = 'echeance';
  end if;
  if char_length(v_mot) > 300 then
    raise exception 'Le mot fait 300 caractères au plus' using errcode = 'check_violation', hint = 'mot';
  end if;
  insert into plateforme.factures_consignes (boutique_id, numero, genre, echeance, mot, par)
  values (p_boutique_id, p_numero, v_genre, case when v_genre = 'repoussee' then p_echeance end, case when v_genre is not null then v_mot end, p_acteur)
  on conflict (boutique_id, numero) do update set genre = excluded.genre, echeance = excluded.echeance, mot = excluded.mot, par = excluded.par, le = now();
  perform private.console_trace(p_acteur, p_boutique_id, 'facturation.consigne',
    p_numero || case v_genre when 'ne_pas_payer' then ' : à ne pas payer' when 'repoussee' then ' : échéance au ' || to_char(p_echeance, 'DD/MM/YYYY') else ' : à payer, comme avant' end,
    null, jsonb_strip_nulls(jsonb_build_object('genre', v_genre, 'echeance', p_echeance, 'mot', v_mot)));
  return jsonb_build_object('courriels', to_jsonb(private.courriels_proprietaires(p_boutique_id)), 'reste', v_f ->> 'reste', 'devise', v_f ->> 'devise');
end;
$$;

-- Joindre le PDF d'une facture (le document vient d'être déposé et noté), ou le retirer (p_chemin null).
create function public.console_facture_pdf(p_acteur uuid, p_boutique_id uuid, p_numero text, p_chemin text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_avant text;
begin
  perform private.console_exige_super_admin(p_acteur);
  if not exists (select 1 from plateforme.facturation_situations s, jsonb_array_elements(s.factures) f where s.boutique_id = p_boutique_id and f ->> 'numero' = p_numero) then
    raise exception 'Cette facture n''est plus à payer : relisez SkanFact' using errcode = 'no_data_found', hint = 'facture';
  end if;
  if p_chemin is not null and (p_chemin !~ '\.pdf$' or not exists (select 1 from plateforme.ticket_fichiers t where t.chemin = p_chemin and t.boutique_id = p_boutique_id)) then
    raise exception 'Joignez la facture en PDF' using errcode = 'check_violation', hint = 'pdf';
  end if;
  select c.pdf into v_avant from plateforme.factures_consignes c where c.boutique_id = p_boutique_id and c.numero = p_numero;
  insert into plateforme.factures_consignes (boutique_id, numero, pdf, par) values (p_boutique_id, p_numero, p_chemin, p_acteur)
  on conflict (boutique_id, numero) do update set pdf = excluded.pdf;
  delete from plateforme.ticket_fichiers t where t.chemin = v_avant and v_avant is distinct from p_chemin;
  perform private.console_trace(p_acteur, p_boutique_id, 'facturation.pdf', p_numero || case when p_chemin is null then ' : PDF retiré' else '' end, null, null);
end;
$$;

-- Le PDF, rendu à qui a le droit de le prendre.
create function public.gestion_facture_skanecom(p_boutique_id uuid, p_numero text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.catalogue_exige(p_boutique_id, array['proprietaire', 'admin', 'lecture']);
  return (select jsonb_build_object('chemin', t.chemin, 'nom', t.nom) from plateforme.factures_consignes c join plateforme.ticket_fichiers t on t.chemin = c.pdf
           where c.boutique_id = p_boutique_id and c.numero = p_numero);
end;
$$;
create function public.console_facture_jointe(p_acteur uuid, p_boutique_id uuid, p_numero text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  return (select jsonb_build_object('chemin', t.chemin, 'nom', t.nom) from plateforme.factures_consignes c join plateforme.ticket_fichiers t on t.chemin = c.pdf
           where c.boutique_id = p_boutique_id and c.numero = p_numero);
end;
$$;

-- Une relance faite : par qui, quand, comment. La même, rejouée dans la minute (double clic), ne compte qu'une fois.
create function public.console_noter_relance(p_acteur uuid, p_boutique_id uuid, p_canal text, p_numeros text[], p_montant bigint, p_a_qui text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.console_exige_admin(p_acteur);
  if p_canal is null or p_canal not in ('email', 'whatsapp', 'appel') or coalesce(cardinality(p_numeros), 0) = 0 or coalesce(p_montant, 0) <= 0 then
    raise exception 'Rien à relancer' using errcode = 'check_violation', hint = 'relance';
  end if;
  perform 1 from plateforme.boutiques b where b.id = p_boutique_id for update;
  if exists (select 1 from plateforme.factures_relances r where r.boutique_id = p_boutique_id and r.canal = p_canal and r.numeros = p_numeros and r.le > now() - interval '1 minute') then
    return false;
  end if;
  insert into plateforme.factures_relances (boutique_id, canal, numeros, montant_millimes, a_qui, par)
  values (p_boutique_id, p_canal, p_numeros, p_montant, nullif(left(btrim(coalesce(p_a_qui, '')), 300), ''), p_acteur);
  perform private.console_trace(p_acteur, p_boutique_id, 'facturation.relance', array_to_string(p_numeros, ', ') || case p_canal when 'email' then ', par e-mail' when 'whatsapp' then ', par WhatsApp' else ', au téléphone' end,
    null, jsonb_build_object('canal', p_canal, 'montant_millimes', p_montant));
  return true;
end;
$$;

revoke execute on function public.console_consigne_facture(uuid, uuid, text, text, date, text), public.console_facture_pdf(uuid, uuid, text, text),
  public.console_facture_jointe(uuid, uuid, text), public.console_noter_relance(uuid, uuid, text, text[], bigint, text) from public, anon, authenticated;
grant execute on function public.console_consigne_facture(uuid, uuid, text, text, date, text), public.console_facture_pdf(uuid, uuid, text, text),
  public.console_facture_jointe(uuid, uuid, text), public.console_noter_relance(uuid, uuid, text, text[], bigint, text) to service_role;
revoke execute on function public.gestion_facture_skanecom(uuid, text) from public, anon;
grant execute on function public.gestion_facture_skanecom(uuid, text) to authenticated;

-- La première facture convenue dont la date est passée sans que rien ne parte : pas de contrat, aucune facture vue depuis.
create function private.premiere_facture_passee(p_boutique_id uuid)
returns date language plpgsql stable security definer set search_path = '' as $$
begin
  return (select b.premiere_facture_le from plateforme.boutiques b
            left join plateforme.facturation_liens l on l.boutique_id = b.id
           where b.id = p_boutique_id and not b.demonstration and b.statut in ('active', 'suspendue') and l.contrat is null
             and b.premiere_facture_le < private.jour_tunis()
             and not exists (select 1 from plateforme.facturation_pieces p where p.boutique_id = b.id and p.client = l.client and p.le >= b.premiere_facture_le));
end;
$$;
revoke execute on function private.premiere_facture_passee(uuid) from public, anon, authenticated, service_role;
select pg_temp.retouche('private.offre_de(uuid)', $a$           'convenue', l.contrat is null and b.premiere_facture_le is not null,
$a$, $b$           'convenue', l.contrat is null and b.premiere_facture_le is not null,
           'premiere_passee', private.premiere_facture_passee(b.id),
$b$);

-- ---------------------------------------------------------------------
-- 4. Les lectures : la console, le commerçant
-- ---------------------------------------------------------------------
alter table plateforme.facturation_avis add column client uuid;
comment on column plateforme.facturation_avis.client is 'Le client dont parle l''avis ; vide pour les avis d''avant.';
-- (nommé aussi : l'avis d'un autre client passait pour le sien, « Dernier avis reçu : facture émise » chez qui n'en a pas eu)
drop function public.console_avis_skanfact(text, text);
create function public.console_avis_skanfact(p_id text, p_evenement text, p_client uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into plateforme.facturation_avis (id, evenement, client) values (p_id, p_evenement, p_client) on conflict (id) do nothing;
  return found;
end;
$$;
revoke execute on function public.console_avis_skanfact(text, text, uuid) from public, anon, authenticated;
grant execute on function public.console_avis_skanfact(text, text, uuid) to service_role;

select pg_temp.retouche('public.console_facturation(uuid)',
  $a$(select private.situation_du_jour(s.situation, s.factures) from$a$, $b$(select private.situation_du_jour(s.situation, private.factures_suivies(p_boutique_id, s.factures)) from$b$,
  $a$    'factures', (select s.factures from$a$, $b$    'factures', (select private.factures_suivies(p_boutique_id, s.factures) from$b$,
  $a$                       from plateforme.facturation_avis a order by a.recu_le desc limit 1));$a$,
  $b$                       from plateforme.facturation_avis a join plateforme.facturation_liens l on l.boutique_id = p_boutique_id and l.client = a.client
                      order by a.recu_le desc limit 1),
    'premiere_passee', private.premiere_facture_passee(p_boutique_id),
    -- Pour relancer : à qui écrire, et ce qui a déjà été fait.
    'courriels', to_jsonb(private.courriels_proprietaires(p_boutique_id)),
    'contact', (select jsonb_build_object('nom', c.nom, 'telephone', c.telephone, 'whatsapp', c.whatsapp, 'email', c.email) from plateforme.contacts_boutiques c where c.boutique_id = p_boutique_id),
    'relances', coalesce((select jsonb_agg(jsonb_build_object('le', r.le, 'canal', r.canal, 'numeros', to_jsonb(r.numeros), 'montant', r.montant_millimes, 'a_qui', r.a_qui, 'par', private.nom_affiche(r.par)) order by r.le desc)
                            from (select * from plateforme.factures_relances x where x.boutique_id = p_boutique_id order by x.le desc limit 6) r), '[]'::jsonb));$b$);

select pg_temp.retouche('public.gestion_abonnement(uuid)',
  $a$'reste', x ->> 'reste', 'objet', x ->> 'objet')$a$,
  $b$'reste', x ->> 'reste', 'objet', x ->> 'objet', 'consigne', x -> 'consigne', 'pdf', x ->> 'pdf')$b$,
  $a$        left join lateral (select x.lue_le, x.factures, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true$a$,
  $b$        left join lateral (select x.lue_le, y.factures, private.situation_du_jour(x.situation, y.factures) as situation
                             from plateforme.facturation_situations x cross join lateral (select private.factures_suivies(x.boutique_id, x.factures) as factures) y
                            where x.boutique_id = l.boutique_id) s on true$b$);

select pg_temp.retouche('public.console_echeances(uuid)',
  $a$             'premiere_le', b.premiere_facture_le,
$a$, $b$             'premiere_le', b.premiere_facture_le, 'premiere_passee', private.premiere_facture_passee(b.id),
$b$,
  $a$'net', f ->> 'netAPayer', 'reste', f ->> 'reste')$a$, $b$'net', f ->> 'netAPayer', 'reste', f ->> 'reste', 'consigne', f #>> '{consigne,genre}')$b$,
  $a$from jsonb_array_elements(s.factures) f where$a$, $b$from jsonb_array_elements(private.factures_suivies(b.id, s.factures)) f where$b$);

select pg_temp.retouche('public.console_contacts(uuid)',
  $a$jsonb_typeof(s.situation -> 'soldes') = 'array' then s.situation -> 'soldes'$a$, $b$jsonb_typeof(y.situation -> 'soldes') = 'array' then y.situation -> 'soldes'$b$,
  $a$      left join plateforme.facturation_situations s on s.boutique_id = b.id)$a$,
  $b$      left join plateforme.facturation_situations s on s.boutique_id = b.id
      left join lateral (select private.situation_du_jour(s.situation, private.factures_suivies(b.id, s.factures)) as situation) y on true)$b$);

-- L'accueil : la situation du jour, sans les factures qu'on a dit de ne pas payer ; la dernière relance ; à qui écrire.
select pg_temp.retouche('public.console_pilotage()',
  $a$                                    'situation', s.situation, 'lue_le', s.lue_le, 'seuil_retard', private.retard_seuil(),
                                    'echeance', (select min(f ->> 'echeance') from jsonb_array_elements(s.factures) f
                                                  where f ->> 'echeance' is not null),
                                    'numero', (select f ->> 'numero' from jsonb_array_elements(s.factures) f
                                                where f ->> 'echeance' is not null order by f ->> 'echeance' limit 1))
            from plateforme.facturation_liens l
            left join plateforme.facturation_situations s on s.boutique_id = l.boutique_id
$a$, $b$                                    'situation', private.situation_du_jour(s.situation, s.factures), 'lue_le', s.lue_le, 'seuil_retard', private.retard_seuil(),
                                    'echeance', (select min(f ->> 'echeance') from jsonb_array_elements(s.factures) f
                                                  where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer'),
                                    'numero', (select f ->> 'numero' from jsonb_array_elements(s.factures) f
                                                where f ->> 'echeance' is not null and coalesce(f #>> '{consigne,genre}', '') <> 'ne_pas_payer' order by f ->> 'echeance' limit 1),
                                    'relance', (select jsonb_build_object('le', r.le, 'canal', r.canal, 'par', private.nom_affiche(r.par))
                                                  from plateforme.factures_relances r where r.boutique_id = b.id order by r.le desc limit 1),
                                    -- Personne à qui écrire ni à appeler : à dire, pas à découvrir au moment de relancer.
                                    'joignable', cardinality(private.courriels_proprietaires(b.id)) > 0
                                                 or exists (select 1 from plateforme.contacts_boutiques k where k.boutique_id = b.id and coalesce(k.telephone, k.whatsapp, k.email) is not null))
            from plateforme.facturation_liens l
            left join lateral (select x.lue_le, x.situation, private.factures_suivies(x.boutique_id, x.factures) as factures
                                 from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true
$b$,
  $a$        'arret_demande', private.arret_demande(b.id),
$a$, $b$        'arret_demande', private.arret_demande(b.id),
        'premiere_passee', private.premiere_facture_passee(b.id),
$b$);

-- ---------------------------------------------------------------------
-- 5. Les trois nombres de Revenus
-- ---------------------------------------------------------------------
select pg_temp.retouche('public.console_revenus(uuid)',
  $a$'contrat', l.contrat is not null, 'lue_le', s.lue_le,$a$, $b$'contrat', l.contrat is not null, 'suspendu', l.contrat is not null and l.prochaine_le is null, 'lue_le', s.lue_le,$b$,
  -- Elle ferme à une date : son abonnement ne se compte plus dans ce qui rentrera chaque mois.
  $a$               'prix_propre', b.prix_mensuel_millimes is not null,
$a$, $b$               'prix_propre', b.prix_mensuel_millimes is not null,
               'ferme_le', (select p.le from plateforme.fermetures_prevues p where p.boutique_id = b.id),
               'premiere_le', b.premiere_facture_le,
$b$,
  $a$        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = b.id) s on true
$a$, $b$        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, private.factures_suivies(x.boutique_id, x.factures)) as situation
                             from plateforme.facturation_situations x where x.boutique_id = b.id) s on true
$b$,
  $a$        from plateforme.facturation_liens l
        join plateforme.boutiques b on b.id = l.boutique_id
        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, x.factures) as situation
                             from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true
$a$, $b$        -- (deux boutiques d'un même client : ses factures ne se comptent qu'une fois)
        from (select distinct on (x.client) x.boutique_id, x.client from plateforme.facturation_liens x
                join plateforme.boutiques y on y.id = x.boutique_id and y.statut <> 'fermee'
                left join plateforme.facturation_situations z on z.boutique_id = x.boutique_id
               order by x.client, z.lue_le desc nulls last, x.boutique_id) l
        join plateforme.boutiques b on b.id = l.boutique_id
        left join lateral (select x.boutique_id, x.lue_le, private.situation_du_jour(x.situation, private.factures_suivies(x.boutique_id, x.factures)) as situation
                             from plateforme.facturation_situations x where x.boutique_id = l.boutique_id) s on true
$b$,
  $a$    'seuil_retard', private.retard_seuil(),
$a$, $b$    'seuil_retard', private.retard_seuil(),
    'mois', private.mois_facture_encaisse(date_trunc('month', private.jour_tunis())::date),
$b$);

-- Le mois, d'après le livre : ce qui a été facturé (toutes taxes et timbre compris), ce qui a été réglé.
create function private.mois_facture_encaisse(p_mois date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select jsonb_build_object('mois', p_mois, 'facture', coalesce(f.montant, 0), 'factures', f.n, 'encaisse', coalesce(r.montant, 0), 'reglements', r.n, 'annulees', f.annulees)
      from (select sum(x.net_millimes) filter (where not x.annulee) as montant, count(*) filter (where not x.annulee) as n, count(*) filter (where x.annulee) as annulees
              from (select distinct on (p.client, p.piece) p.net_millimes,
                           exists (select 1 from plateforme.factures_consignes c where c.boutique_id = p.boutique_id and c.numero = p.numero and c.genre = 'ne_pas_payer') as annulee
                      from plateforme.facturation_pieces p
                      join plateforme.facturation_liens l on l.boutique_id = p.boutique_id and l.client = p.client
                      join plateforme.boutiques b on b.id = p.boutique_id and not b.demonstration
                     where p.le >= p_mois and p.le < p_mois + interval '1 month'
                     order by p.client, p.piece, 2 desc) x) f,
           (select sum(x.montant_millimes) as montant, count(*) as n
              from (select distinct p.client, p.le, p.montant_millimes, p.facture
                      from plateforme.facturation_reglements p
                      join plateforme.facturation_liens l on l.boutique_id = p.boutique_id and l.client = p.client
                      join plateforme.boutiques b on b.id = p.boutique_id and not b.demonstration
                     where p.le >= p_mois and p.le < p_mois + interval '1 month') x) r);
end;
$$;
revoke execute on function private.mois_facture_encaisse(date) from public, anon, authenticated, service_role;
