-- =====================================================================
-- POURQUOI UNE BOUTIQUE NE TRAITE PLUS SES COMMANDES (alpha, console N071, N082)
-- =====================================================================
-- « Maymar ne traite plus ses commandes » depuis treize jours, sans dire que
-- personne de l'équipe ne s'était jamais connecté, que rien ne prévenait d'une
-- commande, et que la fiche n'avait aucun numéro à appeler. La cause se lit
-- maintenant avec l'alerte, dans la console comme dans l'e-mail.
-- Et l'alerte se tait quand l'équipe a travaillé dans les trois jours : une
-- commande oubliée se dit « à confirmer », pas « ne traite plus ».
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

create function private.equipe_joignable(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    -- La dernière fois que quelqu'un de l'équipe a ouvert son backoffice ; null : jamais.
    'vu_le', (select max(greatest(u.last_sign_in_at, v.vu_le))
                from plateforme.membres m
                join auth.users u on u.id = m.user_id
                left join plateforme.membres_vus v on v.boutique_id = m.boutique_id and v.user_id = m.user_id
               where m.boutique_id = p_boutique_id and m.actif),
    -- Une commande qui arrive prévient quelqu'un : l'e-mail à l'équipe, ou un appareil abonné.
    'prevenue', coalesce((private.reglage(p_boutique_id, 'commande.courriel_equipe'))::boolean, false)
                or exists (select 1 from plateforme.appareils a where a.boutique_id = p_boutique_id),
    -- La console a de quoi appeler.
    'numero', exists (select 1 from plateforme.contacts_boutiques c where c.boutique_id = p_boutique_id
                         and coalesce(nullif(btrim(c.telephone), ''), nullif(btrim(c.whatsapp), '')) is not null))
$$;
revoke execute on function private.equipe_joignable(uuid) from public, anon, authenticated;

select pg_temp.retouche('private.commandes_en_attente(uuid)',
  $a$                       order by e.created_at desc limit 1))$a$,
  $b$                       order by e.created_at desc limit 1),
    'equipe', private.equipe_joignable(p_boutique_id))$b$);

select pg_temp.retouche('private.surveillance_commandes(bigint)',
  $a$'. Son équipe n''a encore traité aucune commande'), 300)$a$,
  $b$'. Son équipe n''a encore traité aucune commande')
              || case when x.equipe ->> 'vu_le' is null then '. Personne ne s''y est jamais connecté' else '' end
              || case when (x.equipe ->> 'prevenue')::boolean then '' else '. Personne n''est prévenu quand une commande arrive' end
              || case when (x.equipe ->> 'numero')::boolean then '' else '. Aucun numéro sur sa fiche' end, 300)$b$,
  $a$(w.j ->> 'dernier_geste')::timestamptz as geste$a$,
  $b$(w.j ->> 'dernier_geste')::timestamptz as geste, w.j -> 'equipe' as equipe$b$,
  $a$where x.depuis < now() - interval '3 days' or (x.preparer_depuis < now() - interval '3 days' and coalesce(x.geste, '-infinity') < now() - interval '3 days')$a$,
  $b$where least(x.depuis, x.preparer_depuis) < now() - interval '3 days' and coalesce(x.geste, '-infinity') < now() - interval '3 days'$b$);
