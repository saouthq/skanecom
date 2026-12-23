-- =====================================================================
-- LA COMMANDE EN DÉTAIL, VUE DU CLIENT (bêta, Hajer H013 et H026)
-- =====================================================================
-- « Mes commandes » disait « 9 articles · 237,000 TND » : ni les quantités
-- par article, ni leurs prix, ni ce qui a été remboursé ; et une commande
-- annulée n'avait ni date ni auteur, en rouge, comme si la boutique l'avait
-- rejetée. Chaque ligne dit maintenant son prix, la commande son
-- sous-total, sa livraison, sa remise ; annulée, quand et par qui. Le code
-- et l'argent rendu ne se lisent que dans son compte : au suivi par numéro,
-- un avoir se volerait.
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

-- Annulée : par qui, et le motif que le client peut lire. Refusée au
-- téléphone, le motif est la note de l'appel : elle reste à l'équipe.
create function private.annulation_dite(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_c.statut <> 'annulee' then null
    when p_c.motif_annulation like 'Annulée par le client%' then '{"par": "client"}'::jsonb
    when exists (select 1 from public.confirmations a
                  where a.boutique_id = p_c.boutique_id and a.commande_id = p_c.id and a.resultat = 'refus') then '{"par": "appel"}'::jsonb
    when p_c.motif_annulation like 'Commande non confirmée dans les %' then '{"par": "delai"}'::jsonb
    else jsonb_build_object('par', 'boutique', 'motif', p_c.motif_annulation) end;
$$;
revoke execute on function private.annulation_dite(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('private.commande_pour_acheteur(uuid,uuid)',
$a$    'total_millimes', c.total_millimes,
$a$, $b$    'total_millimes', c.total_millimes,
    'sous_total_millimes', c.sous_total_millimes, 'frais_livraison_millimes', c.frais_livraison_millimes, 'remise_millimes', c.remise_millimes,
$b$,
$a$    'refus_origine',  case when c.statut = 'refusee' then c.refus_origine::text end,
$a$, $b$    'refus_origine',  case when c.statut = 'refusee' then c.refus_origine::text end,
    'annulee_le',     case when c.statut = 'annulee' then c.cloturee_at end,
    'annulation',     private.annulation_dite(c),
$b$,
$a$'quantite', l.quantite,
$a$, $b$'quantite', l.quantite,
               'prix_unitaire_millimes', l.prix_unitaire_millimes, 'total_millimes', l.total_ligne_millimes, 'lot', l.lot_nom,
$b$);

-- Ce qui ne se lit que dans son compte : le code, la part d'un avoir, ce qui lui a été rendu.
create function private.compte_de_commande(p_c public.commandes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'code_promo', p_c.code_promo, 'par_avoir_millimes', private.regle_par_avoir(p_c),
    -- L'écart d'un échange se dit sur l'échange (private.echange_pour_acheteur).
    'remboursements', coalesce((select jsonb_agg(jsonb_build_object('le', r.created_at, 'montant_millimes', r.montant_millimes, 'mode', r.mode, 'code', cp.code) order by r.created_at)
                       from public.commande_remboursements r left join public.codes_promo cp on cp.boutique_id = r.boutique_id and cp.id = r.code_promo_id
                      where r.boutique_id = p_c.boutique_id and r.commande_id = p_c.id and r.montant_millimes > 0 and r.echange_id is null), '[]'::jsonb));
$$;
revoke execute on function private.compte_de_commande(public.commandes) from public, anon, authenticated, service_role;

select pg_temp.retouche('public.mes_commandes(uuid,integer)',
$a$|| jsonb_build_object('adresse', x.adresse, 'changements', x.changements)$a$, $b$|| x.compte || jsonb_build_object('adresse', x.adresse, 'changements', x.changements)$b$,
$a$           private.changements_pour_acheteur(c, true) as changements
$a$, $b$           private.changements_pour_acheteur(c, true) as changements,
           private.compte_de_commande(c) as compte
$b$);
