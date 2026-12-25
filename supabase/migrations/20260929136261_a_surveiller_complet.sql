-- =====================================================================
-- « À surveiller » disait tout, sauf deux choses (alpha, console N111,
-- N112, N125).
-- · Onze prix tombés de 92 % après un import : le Diagnostic le dit
--   maintenant, l'accueil non. Un patron n'ouvre un diagnostic que
--   lorsqu'il sait déjà. private.chute_de_prix passe donc aussi dans
--   console_pilotage.
-- · La première facture de Nadia, convenue pour ce matin : l'alerte
--   n'arrivait que le lendemain, une fois la date passée. À 9 h 25,
--   c'est Nadia qui écrivait pour demander. private.premiere_facture_due
--   la dit dès trois jours avant : le temps de créer l'abonnement.
-- La clé « premiere_passee » reste, pour l'application d'avant.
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

-- La première facture convenue qui n'a rien pour partir : pas d'abonnement, aucune pièce depuis. À `p_avance` jours près ;
-- −1 : le jour est passé.
create function private.premiere_facture_due(p_boutique_id uuid, p_avance integer default 3)
returns date language plpgsql stable security definer set search_path = '' as $$
begin
  return (select b.premiere_facture_le from plateforme.boutiques b
            left join plateforme.facturation_liens l on l.boutique_id = b.id
           where b.id = p_boutique_id and not b.demonstration and b.statut in ('active', 'suspendue') and l.contrat is null
             and b.premiere_facture_le <= private.jour_tunis() + p_avance
             and not exists (select 1 from plateforme.facturation_pieces p where p.boutique_id = b.id and p.client = l.client and p.le >= b.premiere_facture_le));
end;
$$;
revoke execute on function private.premiere_facture_due(uuid, integer) from public, anon, authenticated, service_role;

create or replace function private.premiere_facture_passee(p_boutique_id uuid)
returns date language sql stable security definer set search_path = '' as $$
  select private.premiere_facture_due(p_boutique_id, -1)
$$;

select pg_temp.retouche('public.console_pilotage()',
$a$        'premiere_passee', private.premiere_facture_passee(b.id),
$a$,
$b$        'premiere_passee', private.premiere_facture_passee(b.id),
        'premiere_due', private.premiere_facture_due(b.id),
        -- Des prix tombés de moitié ou plus, et restés là : une erreur d'import, tant qu'on peut encore la rattraper.
        'chute', case when not b.demonstration and b.statut in ('active', 'suspendue') then private.chute_de_prix(b.id) end,
$b$);
select pg_temp.retouche('public.console_facturation(uuid)',
$a$'premiere_passee', private.premiere_facture_passee(p_boutique_id),$a$,
$b$'premiere_passee', private.premiere_facture_passee(p_boutique_id), 'premiere_due', private.premiere_facture_due(p_boutique_id),$b$);
