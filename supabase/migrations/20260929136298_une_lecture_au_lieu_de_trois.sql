-- =====================================================================
-- LA FICHE D'UNE BOUTIQUE : UNE LECTURE AU LIEU DE TROIS
--
-- La fiche d'une démonstration demandait 41 lectures au serveur, pour 40
-- permises. Le préfixe de ses commandes, puis ce qu'elle a vendu depuis
-- trois mois, partaient chacun à part, après les autres : la fiche déjà lue
-- (console_boutique) les donne en même temps que son nom.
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

select pg_temp.retouche('public.console_boutique(text)',
  $a$      'demonstration', b.demonstration),$a$,
  $b$      'demonstration', b.demonstration,
      -- Le préfixe réglé pour ses numéros (rien : le début de son adresse) ; une démonstration, ce qu'elle a d'activité.
      'prefixe', (select r.valeur #>> '{}' from public.reglages r where r.boutique_id = b.id and r.cle = 'commande.prefixe_numero'),
      'commandes_recentes', case when b.demonstration then
        (select count(*) from public.commandes c where c.boutique_id = b.id and c.created_at >= now() - interval '90 days') end),$b$);
