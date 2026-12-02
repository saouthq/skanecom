-- =====================================================================
-- SkanEcom — APERÇU EN LIGNE SEULEMENT : les adresses workers.dev des
-- boutiques de démo deviennent leurs domaines principaux
-- =====================================================================
-- ⚠️ JAMAIS SUR LA PRODUCTION. Rejoué à chaque déploiement de l'aperçu
-- (.github/workflows/apercu.yml), après que le workflow a lu le sous-domaine
-- workers.dev du compte : __SOUS__ est remplacé avant l'envoi.
--
-- Le jeu de démo donne aux boutiques des domaines locaux (maymar.localhost…).
-- La console bâtit « Voir la vitrine », les e-mails et les liens de partage
-- sur le domaine principal : sans ce fichier, ils menaient à localhost. Les
-- domaines locaux restent, non principaux.
-- =====================================================================

with adresses (hote, slug) as (
  values
    ('skanecom-apercu-maymar.__SOUS__.workers.dev', 'maymar'),
    ('skanecom-apercu-selma.__SOUS__.workers.dev', 'maison-selma'),
    ('skanecom-apercu-quincaillerie.__SOUS__.workers.dev', 'quincaillerie-demo'),
    ('skanecom-apercu-beaute.__SOUS__.workers.dev', 'yasmine-beaute'),
    ('skanecom-apercu-maison.__SOUS__.workers.dev', 'dar-alia'),
    ('skanecom-apercu-studio.__SOUS__.workers.dev', 'atelier-ocre'),
    ('skanecom-apercu-dewalt.__SOUS__.workers.dev', 'dewalt-tunisie'),
    ('skanecom-apercu-phone.__SOUS__.workers.dev', 'phone-house-tunis'),
    ('skanecom-apercu-valises.__SOUS__.workers.dev', 'escale-bagages')
)
update plateforme.domaines d
   set principal = false
  from adresses a
  join plateforme.boutiques b on b.slug = a.slug
 where d.boutique_id = b.id and d.principal and d.hote <> a.hote;

with adresses (hote, slug) as (
  values
    ('skanecom-apercu-maymar.__SOUS__.workers.dev', 'maymar'),
    ('skanecom-apercu-selma.__SOUS__.workers.dev', 'maison-selma'),
    ('skanecom-apercu-quincaillerie.__SOUS__.workers.dev', 'quincaillerie-demo'),
    ('skanecom-apercu-beaute.__SOUS__.workers.dev', 'yasmine-beaute'),
    ('skanecom-apercu-maison.__SOUS__.workers.dev', 'dar-alia'),
    ('skanecom-apercu-studio.__SOUS__.workers.dev', 'atelier-ocre'),
    ('skanecom-apercu-dewalt.__SOUS__.workers.dev', 'dewalt-tunisie'),
    ('skanecom-apercu-phone.__SOUS__.workers.dev', 'phone-house-tunis'),
    ('skanecom-apercu-valises.__SOUS__.workers.dev', 'escale-bagages')
)
insert into plateforme.domaines (hote, boutique_id, type, principal, statut_certificat)
select a.hote, b.id, 'personnalise', true, 'actif'
  from adresses a
  join plateforme.boutiques b on b.slug = a.slug
on conflict (hote) do update set boutique_id = excluded.boutique_id, principal = true, statut_certificat = 'actif';

-- Les boutiques de démonstration de l'aperçu, marquées comme telles : leurs
-- jeux de démo ont été installés avant que le drapeau existe (migration
-- boutiques_demonstration), et la console les rangeait parmi les clientes.
-- Maymar est une vraie boutique : elle n'en fait pas partie ici (en démonstration pour l'instant, c'est
-- supabase/seed-maymar-chaussures.sql qui la marque).
update plateforme.boutiques
   set demonstration = true
 where slug in ('quincaillerie-demo', 'maison-selma', 'yasmine-beaute', 'dar-alia', 'atelier-ocre', 'dewalt-tunisie', 'phone-house-tunis', 'escale-bagages')
   and not demonstration;

-- La démo DEWALT montre aussi la connexion par mot de passe (réglage
-- compte.mot_de_passe, coupé par défaut) : son jeu de démo est déjà posé
-- sur l'aperçu, le réglage s'y ajoute ici.
insert into public.reglages (boutique_id, cle, valeur)
select id, 'compte.mot_de_passe', 'true'::jsonb from plateforme.boutiques where slug = 'dewalt-tunisie'
on conflict (boutique_id, cle) do nothing;
-- … et le stock qui attend le retour du colis refusé (stock.retour_au_colis_revenu).
insert into public.reglages (boutique_id, cle, valeur)
select id, 'stock.retour_au_colis_revenu', 'true'::jsonb from plateforme.boutiques where slug = 'dewalt-tunisie'
on conflict (boutique_id, cle) do nothing;
-- … et les prix d'achat, les marges, les fournisseurs (achats.suivi), avec des prix d'achat de démonstration.
insert into public.reglages (boutique_id, cle, valeur)
select id, 'achats.suivi', 'true'::jsonb from plateforme.boutiques where slug = 'dewalt-tunisie'
on conflict (boutique_id, cle) do nothing;
select private.demo_achats(id) from plateforme.boutiques where slug = 'dewalt-tunisie';
-- … et les vieux refus revenus (seuls ceux des deux derniers jours restent « en retour »).
select private.rendre_stock_commande(c.boutique_id, c.id) from public.commandes c join plateforme.boutiques b on b.id = c.boutique_id
 where b.slug = 'dewalt-tunisie' and c.statut = 'refusee' and not c.stock_reintegre and c.cloturee_at < now() - interval '2 days';
-- … et « Prévenez-moi » sur une pièce épuisée (catalogue.prevenir_retour).
insert into public.reglages (boutique_id, cle, valeur)
select id, 'catalogue.prevenir_retour', 'true'::jsonb from plateforme.boutiques where slug = 'dewalt-tunisie'
on conflict (boutique_id, cle) do nothing;

-- La démo DEWALT déjà posée sur l'aperçu : les versements des livreurs et le
-- stock daté (migration simuler_suites ; rien de refait s'il y a déjà des versements).
select private.simuler_suites(b.id) from plateforme.boutiques b where b.slug = 'dewalt-tunisie' and b.demonstration;

-- Les caractéristiques chiffrées de la démo en nombres (puissance en W, poids en kg), filtrables :
-- la vitrine filtre « de 1 000 à 2 000 W » (lot 89 ; même geste que « Passer en nombre »).
do $$
declare
  b uuid := (select id from plateforme.boutiques where slug = 'dewalt-tunisie');
  x record;
begin
  for x in select * from (values ('puissance', 'W'), ('poids', 'kg')) v(cle, unite) loop
    if exists (select 1 from public.attributs a where a.boutique_id = b and a.cle = x.cle and a.type = 'texte')
       and not exists (select 1 from public.produits p where p.boutique_id = b and p.caracteristiques ? x.cle
                        and private.nombre_lu(p.caracteristiques ->> x.cle) is null) then
      update public.produits p set caracteristiques = p.caracteristiques || jsonb_build_object(x.cle, private.nombre_lu(p.caracteristiques ->> x.cle)::text)
       where p.boutique_id = b and p.caracteristiques ? x.cle;
      update public.attributs set type = 'nombre', unite = x.unite, filtrable = true where boutique_id = b and cle = x.cle;
    end if;
  end loop;
end
$$;
