-- =====================================================================
-- LA CONSIGNE SUIT LA FACTURE, PAS LA BOUTIQUE (suite de …135875 ; console N108,
-- mourad N066)
--
-- Deux boutiques d'un même client lisent les mêmes factures SkanFact (Revenus
-- les compte d'ailleurs une seule fois). « Ne pas payer » posée depuis la
-- première laissait la facture en retard sur la seconde, et parfois au total de
-- Revenus : c'était la dernière boutique lue qui gagnait. Pareil pour le PDF,
-- qui manquait à l'une, et pour la relance : on relançait deux fois la même
-- personne. La consigne, le PDF et les relances se lisent donc par client.
--
-- L'e-mail « votre facture est prête » lit la même consigne : une échéance
-- repoussée avant l'envoi partait à l'ancienne date.
--
-- Et une démonstration devenue cliente comptait ses semaines sans Google depuis
-- le jour où elle était une démonstration (console N109 avec N115).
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

-- Les boutiques reliées au même client SkanFact, elle comprise.
create function private.boutiques_du_client(p_boutique_id uuid)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
begin
  return array(select p_boutique_id union
               select m.boutique_id from plateforme.facturation_liens l join plateforme.facturation_liens m on m.client = l.client where l.boutique_id = p_boutique_id);
end;
$$;
-- La boutique où la consigne de cette facture est écrite ; null : nulle part encore.
create function private.consigne_ou(p_boutique_id uuid, p_numero text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  return (select c.boutique_id from plateforme.factures_consignes c
           where c.numero = p_numero and c.boutique_id = any (private.boutiques_du_client(p_boutique_id))
           order by c.le desc, c.boutique_id limit 1);
end;
$$;
revoke execute on function private.boutiques_du_client(uuid), private.consigne_ou(uuid, text) from public, anon, authenticated, service_role;

create or replace function private.factures_suivies(p_boutique_id uuid, p_factures jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_boutiques uuid[] := private.boutiques_du_client(p_boutique_id);
begin
  if jsonb_typeof(p_factures) is distinct from 'array'
     or not exists (select 1 from plateforme.factures_consignes c where c.boutique_id = any (v_boutiques)) then
    return p_factures;
  end if;
  return coalesce((
    select jsonb_agg(f || case when c.numero is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
                       'consigne', case when c.genre is not null then jsonb_strip_nulls(jsonb_build_object('genre', c.genre, 'mot', c.mot, 'le', c.le)) end,
                       'pdf', p.nom,
                       'echeance_dite', case when c.genre = 'repoussee' then f ->> 'echeance' end,
                       'echeance', coalesce(c.echeance::text, f ->> 'echeance'))) end order by rang)
      from jsonb_array_elements(p_factures) with ordinality x(f, rang)
      left join lateral (select k.* from plateforme.factures_consignes k where k.boutique_id = any (v_boutiques) and k.numero = f ->> 'numero' order by k.le desc, k.boutique_id limit 1) c on true
      left join plateforme.ticket_fichiers p on p.chemin = c.pdf), '[]'::jsonb);
end;
$$;

-- Écrite d'une boutique ou de l'autre : une seule consigne par facture d'un client.
select pg_temp.retouche('public.console_consigne_facture(uuid,uuid,text,text,date,text)',
  $a$  values (p_boutique_id, p_numero, v_genre,$a$, $b$  values (coalesce(private.consigne_ou(p_boutique_id, p_numero), p_boutique_id), p_numero, v_genre,$b$);
select pg_temp.retouche('public.console_facture_pdf(uuid,uuid,text,text)',
  $a$declare
  v_avant text;$a$, $b$declare
  v_avant text;
  v_ou    uuid := coalesce(private.consigne_ou(p_boutique_id, p_numero), p_boutique_id);$b$,
  $a$from plateforme.factures_consignes c where c.boutique_id = p_boutique_id and c.numero = p_numero;$a$,
  $b$from plateforme.factures_consignes c where c.boutique_id = v_ou and c.numero = p_numero;$b$,
  $a$(boutique_id, numero, pdf, par) values (p_boutique_id, p_numero,$a$, $b$(boutique_id, numero, pdf, par) values (v_ou, p_numero,$b$);
select pg_temp.retouche('public.gestion_facture_skanecom(uuid,text)',
  $a$where c.boutique_id = p_boutique_id and c.numero = p_numero$a$, $b$where c.boutique_id = private.consigne_ou(p_boutique_id, p_numero) and c.numero = p_numero$b$);
select pg_temp.retouche('public.console_facture_jointe(uuid,uuid,text)',
  $a$where c.boutique_id = p_boutique_id and c.numero = p_numero$a$, $b$where c.boutique_id = private.consigne_ou(p_boutique_id, p_numero) and c.numero = p_numero$b$);
select pg_temp.retouche('private.mois_facture_encaisse(date)',
  $a$where c.boutique_id = p.boutique_id and c.numero = p.numero and c.genre = 'ne_pas_payer')$a$,
  $b$where c.boutique_id = private.consigne_ou(p.boutique_id, p.numero) and c.numero = p.numero and c.genre = 'ne_pas_payer')$b$);

-- Une relance faite depuis l'autre boutique est une relance faite.
select pg_temp.retouche('public.console_noter_relance(uuid,uuid,text,text[],bigint,text)',
  $a$where r.boutique_id = p_boutique_id and r.canal$a$, $b$where r.boutique_id = any (private.boutiques_du_client(p_boutique_id)) and r.canal$b$);
select pg_temp.retouche('public.console_facturation(uuid)',
  $a$from plateforme.factures_relances x where x.boutique_id = p_boutique_id order by$a$,
  $b$from plateforme.factures_relances x where x.boutique_id = any (private.boutiques_du_client(p_boutique_id)) order by$b$);
select pg_temp.retouche('public.console_pilotage()',
  $a$from plateforme.factures_relances r where r.boutique_id = b.id order by$a$,
  $b$from plateforme.factures_relances r where r.boutique_id = any (private.boutiques_du_client(b.id)) order by$b$);

-- Annoncer une facture : avec sa consigne, donc jamais « à ne pas payer », et à l'échéance d'aujourd'hui.
select pg_temp.retouche('public.factures_a_annoncer(uuid,integer)',
  $a$jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then s.factures else '[]'::jsonb end) x(f)$a$,
  $b$jsonb_array_elements(case when jsonb_typeof(s.factures) = 'array' then private.factures_suivies(s.boutique_id, s.factures) else '[]'::jsonb end) x(f)$b$,
  $a$       and not exists (select 1 from plateforme.factures_consignes k where k.boutique_id = s.boutique_id and k.numero = x.f ->> 'numero' and k.genre = 'ne_pas_payer')$a$,
  $b$       and coalesce(x.f #>> '{consigne,genre}', '') <> 'ne_pas_payer'$b$);

-- Ouverte depuis quand ? Le jour où tout le monde l'a vue (boutiques.ouverte_le, remise à zéro quand une démonstration
-- devient cliente) ; à défaut, sa première ouverture au journal, ou sa naissance.
select pg_temp.retouche('public.console_sante(uuid)',
  $a$'depuis', coalesce((select min(j.at)$a$, $b$'depuis', coalesce(b.ouverte_le, (select min(j.at)$b$);
