# Boutique de présentation DEWALT Tunisie

Une boutique **temporaire**, demandée par la marque pour voir son catalogue sur SkanEcom : ses produits DEWALT et STANLEY tels que son distributeur les publie (emg.com.tn), aux couleurs de la marque.

- `generer.py <cache>` : lit le catalogue public du distributeur (API WooCommerce), garde les produits qui ont une photo et un prix, réécrit les noms abrégés en clair, range les produits en rayons et sous-rayons, extrait les caractéristiques filtrables (alimentation, puissance, poids, référence), ne garde des descriptions que la fiche technique et les points courts, recadre les photos au carré. Il écrit `supabase/seed-dewalt.sql` et `supabase/fichiers-demo/dewalt-tunisie/`.
- `ouverture.sh` : l'image d'ouverture (deux machines détourées sur la bande jaune), relancée par le générateur.

Le cache garde le catalogue et les photos d'origine : relancer le générateur ne retélécharge rien. Pour repartir du catalogue du jour, vider le cache.

Sur l'aperçu en ligne : `https://skanecom-apercu-dewalt.<sous-domaine>.workers.dev`. En local : `http://dewalt.localhost:4200`, gérant `gerant@dewalt.test`.

**À la fin de la présentation**, les données et les photos de la marque sont remplacées par les siennes, ou la boutique est retirée (`seed-dewalt.sql`, `fichiers-demo/dewalt-tunisie/`, les lignes `dewalt` de `.github/workflows/apercu.yml` et de `supabase/apercu/domaines.sql`).
