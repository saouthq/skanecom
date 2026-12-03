-- =====================================================================
-- Maymar (aperçu, démonstration de chaussures), sixième passe : les tickets
-- d'exemple de la cinquième portaient pour auteur le premier propriétaire
-- de la boutique — une personne, dont l'adresse se lisait alors dans le
-- ticket, ouvert à tout visiteur de la démonstration. Leur auteur devient
-- le compte de démonstration commun (« demo@… ») ; sans lui, ils sont retirés.
-- Rejouable sans effet.
-- =====================================================================
do $$
declare
  b    uuid := (select id from plateforme.boutiques where slug = 'maymar');
  demo uuid;
  sujets constant text[] := array['Passer des paires du dépôt au magasin', 'Des étiquettes de prix pour les boîtes'];
begin
  if b is null then
    return;
  end if;
  select m.user_id into demo from plateforme.membres m join auth.users u on u.id = m.user_id
   where m.boutique_id = b and m.actif and m.role = 'proprietaire' and u.email like 'demo@%' order by m.user_id limit 1;
  if demo is null then
    delete from plateforme.tickets t where t.boutique_id = b and t.sujet = any (sujets)
       and exists (select 1 from auth.users u where u.id = t.ouvert_par and u.email not like 'demo@%');
    return;
  end if;
  update plateforme.ticket_messages m set auteur = demo
    from plateforme.tickets t
   where t.id = m.ticket_id and t.boutique_id = b and t.sujet = any (sujets) and m.cote = 'boutique' and m.auteur is distinct from demo;
  update plateforme.tickets t set ouvert_par = demo
   where t.boutique_id = b and t.sujet = any (sujets) and t.ouvert_par is distinct from demo;
end
$$;
