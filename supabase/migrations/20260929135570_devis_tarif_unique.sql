-- =====================================================================
-- SkanEcom · Migration : UN DEVIS DIT SON VRAI TOTAL QUAND LE TARIF EST LE MÊME PARTOUT
-- =====================================================================
-- « Frais habituels de la boutique » laisse les frais ouverts : ils se
-- comptent au gouvernorat, quand le client répond. Mais la plupart des
-- boutiques ont un tarif unique : leur client lisait « Transport : selon le
-- gouvernorat » et un total sans la livraison, puis payait sept dinars de
-- plus. Le tarif connu d'avance se dit donc tout de suite, à côté des frais
-- fixés (qui restent vides : la commande les compte toujours elle-même) :
-- la page du lien, l'e-mail, « Mes devis », la fiche et la liste.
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

/* Les frais d'un devis que la boutique n'a pas fixés : ceux de sa commande s'il est accepté, sinon le tarif
   unique (le seuil de gratuité et le poids comptent) ; null quand ils dépendent du gouvernorat. */
create function private.frais_prevus_devis(p_boutique_id uuid, p_devis_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when d.statut = 'accepte' then (select c.frais_livraison_millimes from public.commandes c where c.boutique_id = d.boutique_id and c.id = d.commande_id)
           when private.reglage(d.boutique_id, 'livraison.mode_frais') #>> '{}' is distinct from 'zone' and private.total_devis(d.boutique_id, d.id) is not null
           then public.frais_livraison_millimes(d.boutique_id, null, private.total_devis(d.boutique_id, d.id),
                  (select sum(coalesce(v.poids_grammes, 0) * l.quantite)::integer
                     from public.devis_lignes l
                     join public.variantes v on v.boutique_id = l.boutique_id and v.id = l.variante_id
                    where l.boutique_id = d.boutique_id and l.devis_id = d.id)) end
    from public.devis d
   where d.boutique_id = p_boutique_id and d.id = p_devis_id and d.frais_livraison_millimes is null;
$$;

/* Le tarif unique d'une boutique, pour le total d'un devis en cours d'écriture : son montant et son seuil de
   gratuité ; null quand il dépend de la zone ou du poids. */
create function private.tarif_unique(p_boutique_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.reglage(p_boutique_id, 'livraison.mode_frais') #>> '{}' is distinct from 'zone'
               and not coalesce((private.reglage(p_boutique_id, 'livraison.supplement_poids') #>> '{}')::boolean, false)
              then jsonb_build_object(
                'frais_millimes', coalesce((private.reglage(p_boutique_id, 'livraison.frais_fixes_millimes') #>> '{}')::bigint, 0),
                'seuil_millimes', coalesce((private.reglage(p_boutique_id, 'livraison.seuil_gratuite_millimes') #>> '{}')::bigint, 0)) end;
$$;

revoke execute on function private.frais_prevus_devis(uuid, uuid), private.tarif_unique(uuid) from public;

select pg_temp.retouche('public.devis_par_lien(uuid, text)',
  '''frais_livraison_millimes'', d.frais_livraison_millimes,',
  '''frais_livraison_millimes'', d.frais_livraison_millimes, ''frais_prevus_millimes'', private.frais_prevus_devis(d.boutique_id, d.id),');

select pg_temp.retouche('public.devis_courriel(uuid, text)',
  '''frais_millimes'', d.frais_livraison_millimes,',
  '''frais_millimes'', coalesce(d.frais_livraison_millimes, private.frais_prevus_devis(d.boutique_id, d.id)),');

select pg_temp.retouche('public.mes_devis(uuid)',
  '''frais_livraison_millimes'', case when d.statut <> ''demande'' then d.frais_livraison_millimes end,',
  '''frais_livraison_millimes'', case when d.statut <> ''demande'' then coalesce(d.frais_livraison_millimes, private.frais_prevus_devis(d.boutique_id, d.id)) end,');

select pg_temp.retouche('public.gestion_devis(uuid, text)',
  '''frais_livraison_millimes'', v_d.frais_livraison_millimes,',
  '''frais_livraison_millimes'', v_d.frais_livraison_millimes, ''frais_prevus_millimes'', private.frais_prevus_devis(p_boutique_id, v_d.id), ''tarif'', private.tarif_unique(p_boutique_id),');

select pg_temp.retouche('public.gestion_liste_devis(uuid, text, integer, integer)',
  '''frais_livraison_millimes'', b.frais_livraison_millimes,',
  '''frais_livraison_millimes'', coalesce(b.frais_livraison_millimes, private.frais_prevus_devis(b.boutique_id, b.id)),');

select pg_temp.retouche('public.gestion_devis_catalogue(uuid)',
  '''tva_livraison'', private.tva_livraison(p_boutique_id),',
  '''tva_livraison'', private.tva_livraison(p_boutique_id), ''tarif'', private.tarif_unique(p_boutique_id),');
