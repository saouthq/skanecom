-- =====================================================================
-- LE NUMÉRO D'UNE COMMANDE, À QUI PEUT LIRE CETTE COMMANDE (alpha, Nadia
-- N097, relecture). La recherche des clients lit aussi le numéro écrit dans
-- leurs commandes, et le montre. Quelqu'un attaché au magasin de Gabès, qui
-- n'ouvre pas les commandes de Sfax, y lisait le numéro laissé à Sfax : trois
-- chiffres suffisaient. La fiche, elle, le cachait déjà.
--
-- Et en faisant un devis, un client trouvé par ce numéro s'affichait avec un
-- autre, sans un mot : la liste des résultats dit maintenant lequel a servi.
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

select pg_temp.retouche('public.gestion_liste_clients(uuid, text, text, integer, integer)',
  $a$regexp_replace(c.contact_telephone, '\D', '', 'g') like '%' || v_chiffres || '%'$a$,
  $b$regexp_replace(c.contact_telephone, '\D', '', 'g') like '%' || v_chiffres || '%'
                            and private.a_ma_portee(c.boutique_id, c.lieu_id)$b$);

select pg_temp.retouche('public.gestion_client(uuid, text)',
  $a$right(regexp_replace(c.contact_telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)$a$,
  $b$right(regexp_replace(c.contact_telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)
         and private.a_ma_portee(c.boutique_id, c.lieu_id)$b$);

select pg_temp.retouche('public.gestion_chercher_client(uuid, text)',
  $a$'telephone', x.telephone, 'email', x.email,$a$,
  $b$'telephone', x.telephone, 'autre_telephone', x.autre_telephone, 'email', x.email,$b$,
  $a$      from (select c.*, c as cl,
$a$,
  $b$      from (select c.*, c as cl, autre.telephone as autre_telephone,
$b$,
  $a$              from public.clients c
$a$,
  $b$              from public.clients c
              -- Le numéro cherché n'est pas celui de sa fiche, mais celui d'une de ses commandes.
              left join lateral (select k.contact_telephone as telephone from public.commandes k
                                  where char_length(v_chiffres) >= 3 and c.telephone not like '%' || v_chiffres || '%'
                                    and k.boutique_id = c.boutique_id and k.client_id = c.id and k.contact_telephone like '%' || v_chiffres || '%'
                                    and private.a_ma_portee(k.boutique_id, k.lieu_id)
                                  order by k.created_at desc limit 1) autre on true
$b$,
  $a$                         or exists (select 1 from public.commandes k where k.boutique_id = c.boutique_id and k.client_id = c.id and k.contact_telephone like '%' || v_chiffres || '%'))))$a$,
  $b$                         or autre.telephone is not null)))$b$);
