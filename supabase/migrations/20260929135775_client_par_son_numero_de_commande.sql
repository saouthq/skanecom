-- =====================================================================
-- RETROUVER UN CLIENT PAR LE NUMÉRO ÉCRIT DANS SA COMMANDE (alpha, Nadia
-- N097).
--
-- Ines Zouari a un compte au 56 937 743. Au téléphone, Nadia corrige la
-- commande : 56 973 743. Le compte garde son numéro, et c'est voulu : Ines
-- s'y connecte avec. Mais ensuite, 56 973 743 dans « Clients » ne trouvait
-- personne, et la fiche d'Ines ne montrait que l'autre numéro.
--
-- La recherche lit aussi le numéro des commandes, et dit lequel ; la fiche
-- montre celui de la dernière commande quand ce n'est pas le sien ; et
-- « Voir sa fiche », qui l'ouvre par son numéro, la trouve aussi.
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
$a$           (select max(c.created_at) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id) as derniere
      from public.clients cl
$a$,
$b$           (select max(c.created_at) from public.commandes c where c.boutique_id = cl.boutique_id and c.client_id = cl.id) as derniere,
           autre.telephone as autre_telephone
      from public.clients cl
      -- Le numéro cherché n'est pas celui de sa fiche, mais celui d'une de ses commandes (…_client_par_son_numero_de_commande).
      left join lateral (select c.contact_telephone as telephone from public.commandes c
                          where v_chiffres is not null and length(v_chiffres) >= 3 and regexp_replace(cl.telephone, '\D', '', 'g') not like '%' || v_chiffres || '%'
                            and c.boutique_id = cl.boutique_id and c.client_id = cl.id and regexp_replace(c.contact_telephone, '\D', '', 'g') like '%' || v_chiffres || '%'
                          order by c.created_at desc limit 1) autre on true
$b$,
$a$                and regexp_replace(cl.telephone, '\D', '', 'g') like '%' || v_chiffres || '%'))$a$,
$b$                and regexp_replace(cl.telephone, '\D', '', 'g') like '%' || v_chiffres || '%')
            or autre.telephone is not null)$b$,
$a$'telephone', f.telephone, 'email', f.email,$a$,
$b$'telephone', f.telephone, 'autre_telephone', f.autre_telephone, 'email', f.email,$b$);

select pg_temp.retouche('public.gestion_client(uuid, text)',
$a$     order by c.user_id is not null desc, c.nb_commandes desc, c.created_at
     limit 1;
$a$,
$b$     order by c.user_id is not null desc, c.nb_commandes desc, c.created_at
     limit 1;
    -- Aucune fiche à ce numéro : celle du client qui l'a laissé sur sa dernière commande.
    if v_cl.id is null then
      select cl.* into v_cl from public.commandes c join public.clients cl on cl.boutique_id = c.boutique_id and cl.id = c.client_id
       where c.boutique_id = p_boutique_id and right(regexp_replace(c.contact_telephone, '\D', '', 'g'), 8) = right(regexp_replace(p_cle, '\D', '', 'g'), 8)
       order by c.created_at desc limit 1;
    end if;
$b$,
$a$    'nb_commandes', v_cl.nb_commandes, 'nb_refus', v_cl.nb_refus,$a$,
$b$    -- Le numéro de sa dernière commande, quand ce n'est pas celui de sa fiche : corrigé au téléphone, ou donné pour cette fois.
    'telephone_commande', (select jsonb_build_object('telephone', d.contact_telephone, 'numero', d.numero)
                             from (select c.contact_telephone, c.numero from public.commandes c
                                    where c.boutique_id = p_boutique_id and c.client_id = v_cl.id and c.contact_telephone is not null and private.a_ma_portee(c.boutique_id, c.lieu_id)
                                    order by c.created_at desc limit 1) d
                            where d.contact_telephone is distinct from v_cl.telephone),
    'nb_commandes', v_cl.nb_commandes, 'nb_refus', v_cl.nb_refus,$b$);

-- La même recherche, en faisant un devis ou une vente.
select pg_temp.retouche('public.gestion_chercher_client(uuid, text)',
$a$                    or (char_length(v_chiffres) >= 3 and c.telephone like '%' || v_chiffres || '%'))$a$,
$b$                    or (char_length(v_chiffres) >= 3 and (c.telephone like '%' || v_chiffres || '%'
                         or exists (select 1 from public.commandes k where k.boutique_id = c.boutique_id and k.client_id = c.id and k.contact_telephone like '%' || v_chiffres || '%'))))$b$);
