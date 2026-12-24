-- =====================================================================
-- SkanEcom · jeu de démonstration de l'aperçu : UNE IDENTITÉ POUR FACTURER
-- =====================================================================
-- Une facture porte la raison sociale, l'adresse et le matricule fiscal de la
-- boutique (migration …_facture_simple). Les démonstrations n'en avaient pas :
-- « Faire la facture » y répondait seulement qu'il en manque une.
--
-- Celle-ci se voit fausse du premier coup d'œil : « (démonstration) », une
-- adresse d'exemple, un matricule de zéros. Rien qui ressemble à une vraie
-- société, ni sur la facture, ni dans les mentions légales.
--
-- Les démonstrations aux noms inventés seulement : pas Maymar, ni celles qui
-- portent une vraie enseigne. Ce qui est déjà écrit ne change pas.
--
-- Pour l'aperçu en ligne seulement (.github/workflows/apercu.yml, contrôlé par
-- outils/jeux-apercu.sh). Rejouable sans dommage.
-- =====================================================================

insert into public.reglages (boutique_id, cle, valeur)
select b.id, x.cle, to_jsonb(x.valeur)
  from plateforme.boutiques b
 cross join lateral (values
   ('legal.raison_sociale', b.nom || ' (démonstration)'),
   ('legal.adresse', 'Adresse d''exemple, 1000 Tunis'),
   ('legal.matricule_fiscal', '0000000A/A/M/000')
 ) x(cle, valeur)
 where b.demonstration
   and b.slug in ('atelier-ocre', 'comptoir-triphase', 'dar-alia', 'escale-bagages', 'maison-selma', 'quincaillerie-demo', 'tarab-audio', 'yasmine-beaute')
on conflict (boutique_id, cle) do nothing;
