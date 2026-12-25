-- ============================================================================
-- UNE BOUTIQUE QUI A FERMÉ NE SE RELANCE PLUS
-- ----------------------------------------------------------------------------
-- Alpha, console N128 : la librairie a fermé, et sous la commande de Karim le
-- suivi propose encore « La boutique tarde : la relancer. Elle vous appelle
-- ou vous répond ici ». Personne n'appellera : elle a fermé.
--
-- La relance se refuse donc quand la boutique a fermé (raison « fermee »).
-- Elle barrait aussi le chemin au message : « Écrire à la boutique » prend sa
-- place, l'équipe garde son backoffice le temps de finir. Rien ne se perd
-- pour annuler : fermée, une commande pas confirmée s'annule sans relance
-- (private.annulable_des).
--
-- Suspendue ou en pause, rien ne change : elle peut rouvrir demain, et c'est
-- la relance restée sans réponse qui permet au client d'annuler.
-- ============================================================================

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

select pg_temp.retouche('private.demande_refusee(public.commandes, text)',
$a$      when private.dernier_signe(p_c) > now()$a$,
$b$      when exists (select 1 from plateforme.boutiques b where b.id = p_c.boutique_id and b.statut = 'fermee') then 'fermee'
      when private.dernier_signe(p_c) > now()$b$);
