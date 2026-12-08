-- =====================================================================
-- SkanEcom · jeu de démonstration : DEUX PAGES DE CONSEILS
-- (après seed-valises*.sql et seed-dewalt.sql ; migration …_conseils)
-- =====================================================================
-- Une par gabarit : Escale Bagages (éditorial) et DEWALT Tunisie
-- (structure Commerce, gabarit technique).
--
-- Règle de la maison : rien d'inventé. Chaque chiffre vient du catalogue
-- de démonstration tel qu'il est en base — le poids des déclinaisons
-- (variantes.poids_grammes) pour les valises, la description des fiches
-- (produits.description_fr) pour les perceuses — et le test pgTAP 237 les
-- relit un à un. Ce que dit une compagnie aérienne n'est pas écrit ici :
-- le conseil renvoie à la page « Bagage cabine » (seed-valises-3.sql), qui
-- date et cite son relevé. Aucun avis, aucun prix dans le texte : les
-- cartes des produits liés montrent ceux de la base.
--
-- Leur date est celle du jour où le jeu est joué (la base la pose à la
-- première mise en ligne). Rejouable sans effet.
-- =====================================================================
do $$
declare
  esc uuid := (select id from plateforme.boutiques where slug = 'escale-bagages');
  dwt uuid := (select id from plateforme.boutiques where slug = 'dewalt-tunisie');
begin
  if esc is not null and not exists (select 1 from public.conseils where boutique_id = esc and slug = 'choisir-sa-valise-cabine') then
    insert into public.conseils (boutique_id, slug, titre_fr, chapo_fr, corps_fr, couverture, couverture_alt_fr,
                                 produits, rayons, meta_description_fr, publie)
    select esc, 'choisir-sa-valise-cabine', 'Comment choisir sa valise cabine',
      'Toutes nos valises cabine font 55 cm de haut. Ce qui les distingue se lit sur leur fiche : la coque ou la toile, la version — standard, slim, extensible — et surtout le poids à vide, qui se retire de ce que vous emportez.',
$t$## La hauteur : 55 cm, pour toutes

Chez nous, une valise cabine mesure 55 cm de haut, quelle que soit la collection : Turenne 2.0, Lutèce SE, Chatelet Air 2.0, Alu'R… Ce que la cabine accepte en largeur, en profondeur et en poids dépend de la compagnie : nos repères pour Tunisair, Nouvelair et Transavia sont dans [Bagage cabine : quelles dimensions ?](/bagage-cabine).

## Le poids à vide : de 2,8 à 4,9 kg

D'une valise cabine à l'autre, c'est lui qui change. Nos valises cabine les plus légères pèsent 2,8 kg : la **Turenne 2.0** en version slim, la **Lutèce SE**, et la **Montmartre 3** en version slim et extensible. La plus lourde est la **valise en aluminium Alu'R**, à 4,9 kg.

Si votre billet vous accorde 8 kg en cabine, une valise de 2,8 kg vous laisse 5,2 kg d'affaires ; une valise de 4,9 kg, 3,1 kg.

## Standard, slim ou extensible : comparez sur la fiche

Une même collection existe souvent en plusieurs versions de 55 cm, et elles ne pèsent pas le même poids :

- **Turenne 2.0** : 2,8 kg en slim, 3,1 kg en standard, 3,96 kg en extensible ;
- **Shadow 5.0** : 3,7 kg en slim et extensible, de 4,28 à 4,48 kg en extensible selon la couleur.

Ouverte, une valise extensible prend de l'épaisseur : vérifiez qu'elle tient encore dans ce que votre compagnie accepte.

## Rigide ou souple

Nos **valises rigides** ont une coque ; nos **valises souples** sont en toile, avec des poches extérieures. Les deux existent en cabine, et la souple la plus légère, la Montmartre 3, pèse 2,8 kg, comme les rigides les plus légères.

## En résumé

- **55 cm** de haut pour toutes nos valises cabine ; la largeur, la profondeur et le poids admis se vérifient auprès de la compagnie.
- **De 2,8 à 4,9 kg** à vide, selon le modèle et la version.
- **Extensible** : de la place en plus une fois ouverte, et parfois du poids en plus.

Un doute sur un modèle ? Écrivez-nous sur WhatsApp : nous vous donnons ses dimensions exactes.$t$,
      'escale-bagages/accueil/ouverture-valises-2000.webp', 'Trois valises rigides côte à côte : marron, rose et bleue',
      array(select p.id from unnest(array['valise-rigide-turenne-2-0', 'valise-rigide-lutece-se', 'valise-souple-montmartre-3',
                                          'valise-en-aluminium-alu-r', 'valise-rigide-shadow-5-0']) with ordinality s(slug, n)
             join public.produits p on p.boutique_id = esc and p.slug = s.slug order by s.n),
      array(select c.id from unnest(array['valises-rigides', 'valises-souples']) with ordinality s(slug, n)
             join public.categories c on c.boutique_id = esc and c.slug = s.slug order by s.n),
      '55 cm de haut, de 2,8 à 4,9 kg à vide : comment comparer nos valises cabine, en version standard, slim ou extensible, avant de partir.',
      true;
  end if;

  if dwt is not null and not exists (select 1 from public.conseils where boutique_id = dwt and slug = 'choisir-sa-perceuse-visseuse-18-v') then
    insert into public.conseils (boutique_id, slug, titre_fr, chapo_fr, corps_fr, couverture, couverture_alt_fr, produits, rayons, publie)
    select dwt, 'choisir-sa-perceuse-visseuse-18-v', 'Perceuse-visseuse 18 V : comment la choisir',
      'Couple, batterie, poids : sur une fiche de perceuse-visseuse, trois chiffres départagent les modèles. Voici ce qu''ils veulent dire, avec ceux des machines de notre catalogue.',
$t$## Le couple, en newton-mètres (Nm)

C'est la force avec laquelle la machine fait tourner la vis ou le foret : plus il est élevé, plus elle vient à bout des vis longues et des matériaux durs. Sur nos perceuses-visseuses 18 V, les fiches annoncent :

- **STANLEY SCD20** : 45 Nm ;
- **STANLEY SBD20** : 55 Nm ;
- **DEWALT DCD796** : 70 Nm en serrage dur, 27 Nm en serrage mou ;
- **DEWALT DCD805** : 90 Nm en serrage dur, 27 Nm en serrage mou.

## La percussion, pour la maçonnerie

Une perceuse-visseuse « à percussion » frappe en même temps qu'elle tourne : c'est ce qui l'aide à percer la brique et la pierre. La **DCD796** donne jusqu'à 34 000 coups par minute ; sa fiche annonce des perçages jusqu'à 13 mm dans la maçonnerie, 13 mm dans le métal et 40 mm dans le bois. La **DCD805** frappe, elle aussi, jusqu'à 34 000 coups par minute.

## La batterie : les volts et les ampères-heures

Le chiffre en volts (V) est la tension de la batterie ; celui en ampères-heures (Ah), sa capacité : à machine égale, une batterie de 5 Ah tient plus longtemps qu'une batterie de 2 Ah. Sur nos fiches :

- la **DCD796P2** est livrée avec deux batteries 18 V de 5 Ah ;
- la **DCD805** annonce une batterie de 1,7 Ah ;
- la **SBD20**, une batterie de 2,0 Ah ;
- la **SCD20**, une batterie de 1,5 Ah.

## Le poids, pour travailler longtemps

Au plafond ou pour une journée de chantier, chaque gramme compte. Les fiches annoncent 1,54 kg pour la **SBD20**, 1,6 kg pour la **DCD805** et 1,66 kg pour la **SCD20**.

## Et la visseuse à choc ?

Elle est faite pour visser, par à-coups, avec bien plus de couple : 205 Nm annoncés pour la **DEWALT DCF887**, en trois vitesses, avec un emmanchement 1/4″ pour les embouts. Pour les plaques de plâtre, la visseuse placo **DCF620** règle son couple de 5 à 30 Nm et tourne jusqu'à 4 400 tours par minute.

## En résumé

- Pour visser et percer le bois et le métal : une **perceuse-visseuse**.
- Pour percer aussi la brique et la pierre : une perceuse-visseuse **à percussion**.
- Pour visser long et fort, en série : une **visseuse à choc**.

Un doute ? Écrivez-nous : nous vous disons laquelle convient à votre chantier.$t$,
      'dewalt-tunisie/accueil/ouverture-2000.webp', 'Un perforateur et une perceuse-visseuse DEWALT sans fil sur une bande jaune',
      array(select p.id from unnest(array['perceuse-visseuse-a-percussion-dcd796-18-v-sans-charbon', 'perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon',
                                          'perceuse-visseuse-a-percussion-dcd805-18-v-powerstack-sans-charbon',
                                          'perceuse-visseuse-sbd20-18-v-sans-charbon', 'perceuse-visseuse-scd20s2-18-v',
                                          'visseuse-a-choc-dcf887-18-v-sans-charbon', 'visseuse-placo-dcf620d2k-18-v']) with ordinality s(slug, n)
             join public.produits p on p.boutique_id = dwt and p.slug = s.slug order by s.n),
      array(select c.id from public.categories c where c.boutique_id = dwt and c.slug = 'perceuses-visseuses'),
      true;
  end if;
end
$$;
