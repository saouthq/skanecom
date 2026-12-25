-- =====================================================================
-- UNE SEULE CONSIGNE AU LIVREUR, jusque devant la porte (alpha, Nadia N078 et
-- Mourad N075).
--
-- Mourad livre un lycée. Le client avait noté « Je suis chez moi après 16 h » ;
-- au téléphone il dit « pas l'après-midi ». Le bordereau imprimait les deux.
-- Désormais la consigne de la boutique remplace la note du client (l'écran la
-- propose à corriger). Un message recopié pour le livreur part donc de cette
-- note, sinon le code de la porte qu'elle donnait disparaîtrait du bordereau.
--
-- Et Yosra : « Je suis malvoyante, appelez avant de venir », écrit dans « mon
-- colis tarde ». Seul un message ordinaire se recopiait. Un retard et une
-- relance aussi, une fois la réponse partie.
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

select pg_temp.retouche('public.gestion_demande_vue(uuid, uuid, boolean)',
$a$  if v_d.genre not in ('message', 'correction', 'a_corriger', 'a_annuler') then$a$,
$b$  -- (déjà répondu : il ne reste qu'à le dire au livreur)
  if v_d.genre not in ('message', 'correction', 'a_corriger', 'a_annuler') and not (v_d.traitee_le is not null and coalesce(p_au_livreur, false)) then$b$,
$a$  if coalesce(p_au_livreur, false) and v_d.genre = 'message' and position($a$,
$b$  if coalesce(p_au_livreur, false) and v_d.genre in ('message', 'retard', 'relance') and position($b$,
$a$concat_ws(' ', v_c.consigne_livreur, v_d.message)$a$,
$b$coalesce(btrim(coalesce(v_c.consigne_livreur, v_c.note_client))
      -- (une note sans point final ne se colle pas à la phrase d'après)
      || case when btrim(coalesce(v_c.consigne_livreur, v_c.note_client)) ~ '[.!?…]$' then ' ' else ' · ' end, '') || v_d.message$b$);

-- Les commandes en cours qui ont les deux : le bordereau imprimait la note du
-- client, la boutique comptait dessus. Elle rejoint la consigne, une fois.
update public.commandes c
   set consigne_livreur = btrim(regexp_replace(c.note_client, '\s+', ' ', 'g')) || ' · ' || c.consigne_livreur
 where c.statut in ('a_arbitrer', 'recue', 'confirmee', 'expediee')
   and c.consigne_livreur is not null and nullif(btrim(c.note_client), '') is not null
   and position(btrim(regexp_replace(c.note_client, '\s+', ' ', 'g')) in c.consigne_livreur) = 0
   and char_length(btrim(regexp_replace(c.note_client, '\s+', ' ', 'g'))) + 3 + char_length(c.consigne_livreur) <= 300;
