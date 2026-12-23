-- =====================================================================
-- LES PRIX DES FORMULES SUR LE SITE DE SKANECOM : UN CHOIX (23/12)
-- =====================================================================
-- Un prix fixé dans la console paraissait aussitôt sur le site public. Or la
-- console en a besoin pour facturer, et Skander ne veut pas le montrer : le
-- prix se donne au premier appel. Le réglage de plateforme « site.prix »
-- décide, ÉTEINT au départ ; un super-administrateur l'allume.
--
-- Éteint, le prix ne quitte pas la base (public.site_contenu ne le rend pas) :
-- ni la carte de la formule, ni « Combien ça coûte ? », ni le code de la page.

create function private.site_prix()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.valeur = 'true'::jsonb from plateforme.reglages_plateforme r where r.cle = 'site.prix'), false)
$$;
revoke execute on function private.site_prix() from public, anon, authenticated;

create function public.console_site_prix()
returns boolean language sql stable security definer set search_path = '' as $$ select private.site_prix() $$;
comment on function public.console_site_prix() is 'Les prix des formules paraissent-ils sur le site public de SkanEcom ?';
revoke execute on function public.console_site_prix() from public, anon, authenticated;
grant  execute on function public.console_site_prix() to service_role;

create function public.console_regler_site_prix(p_acteur uuid, p_oui boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avant boolean := private.site_prix();
begin
  perform private.console_exige_super_admin(p_acteur);
  if v_avant = coalesce(p_oui, false) then
    return false;
  end if;
  insert into plateforme.reglages_plateforme (cle, valeur, modifie_par) values ('site.prix', to_jsonb(coalesce(p_oui, false)), p_acteur)
  on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now(), modifie_par = p_acteur;
  perform private.console_trace(p_acteur, null, 'plateforme.site_prix', null,
    jsonb_build_object('oui', v_avant), jsonb_build_object('oui', coalesce(p_oui, false)));
  return true;
end;
$$;
comment on function public.console_regler_site_prix(uuid, boolean) is
  'Montre ou cache les prix des formules sur le site public (super-administrateur) ; rend vrai si quelque chose a changé.';
revoke execute on function public.console_regler_site_prix(uuid, boolean) from public, anon, authenticated;
grant  execute on function public.console_regler_site_prix(uuid, boolean) to service_role;

-- Ce que le site lit : le prix, seulement s'il se montre.
do $m$
declare
  v_avant text := pg_get_functiondef('public.site_contenu()'::regprocedure);
  v_apres text := replace(v_avant, $a$'prix_mensuel_millimes', f.prix_mensuel_millimes,$a$, $b$'prix_mensuel_millimes', case when private.site_prix() then f.prix_mensuel_millimes end,$b$);
begin
  if v_apres = v_avant then raise exception 'site_contenu : la lecture des formules a changé, reprendre la migration'; end if;
  execute v_apres;
end;
$m$;
comment on function public.site_contenu() is
  'Le site public de SkanEcom : les formules (fonctions ; le prix seulement si « site.prix » est allumé), les démonstrations que la console y met, les métiers. Lu par le serveur seul.';
