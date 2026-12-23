-- =====================================================================
-- SkanEcom · se connecter par e-mail, et trouver un compte vide
-- (bêta, Hajer H027)
-- =====================================================================
-- Son compte s'est ouvert par SMS et porte son adresse e-mail : chaque
-- e-mail de commande y arrive, avec « Voir ma commande ». Son mari ouvre ce
-- lien sur l'ordinateur, choisit « E-mail », reçoit le code… et lit « 0
-- commande ». Il a cru que la boutique avait tout effacé.
--
-- L'autre sens de public.commandes_autre_compte (…_rester_joignable) : à
-- l'adresse PROUVÉE par le code, des commandes qui la portent, mais dans un
-- compte ouvert par SMS, ou passées sans compte à un numéro. On ne réunit
-- rien d'office — une adresse mal tapée ouvrirait le compte d'un autre — :
-- on dit les deux derniers chiffres du numéro avec lequel se connecter.
create function public.commandes_autre_numero(p_boutique_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select right(x.numero, 2)
    from (select case when cl.user_id is null then cl.telephone else private.telephone_tunisien(u.phone) end as numero, c.created_at
            from auth.users moi
            join public.commandes c on c.boutique_id = p_boutique_id
            join public.clients cl on cl.boutique_id = c.boutique_id and cl.id = c.client_id
            left join auth.users u on u.id = cl.user_id and u.phone_confirmed_at is not null
           where moi.id = auth.uid() and moi.email_confirmed_at is not null
             and lower(btrim(moi.email)) in (lower(btrim(c.contact_email)), lower(btrim(cl.email)))
             and cl.user_id is distinct from moi.id
             and (cl.user_id is null or u.id is not null)) x
    -- Un mobile : une ligne fixe ne reçoit pas le code.
   where x.numero ~ '^\+216[2459]'
   order by x.created_at desc
   limit 1;
$$;
comment on function public.commandes_autre_numero(uuid) is
  'À l''adresse e-mail que cette personne a prouvée, des commandes qui la portent mais rattachées à un numéro : ses deux derniers chiffres, pour savoir avec lequel se connecter. Ni les commandes, ni le numéro.';
revoke execute on function public.commandes_autre_numero(uuid) from public, anon;
grant  execute on function public.commandes_autre_numero(uuid) to authenticated;
