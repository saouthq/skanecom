#!/usr/bin/env bash
# L'image d'ouverture de la boutique DEWALT Tunisie : deux machines du
# catalogue, détourées (le blanc de leur photo, pris depuis les coins),
# posées sur un fond anthracite traversé d'une bande jaune de la marque.
# En deux cadrages (paysage 2000 × 1000, portrait 1200 × 1500) et leurs
# moitiés. Relancé par generer.py après les photos produits.
set -euo pipefail
cd "$(dirname "$0")/../../supabase/fichiers-demo/dewalt-tunisie"
P=produits
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
detoure() { # source cible hauteur
  convert "$1" -alpha set -bordercolor white -border 2 -fuzz 7% -fill none \
    -draw "color 0,0 floodfill" -shave 2x2 -trim +repage \
    -channel A -morphology Erode Disk:1 -blur 0x0.8 +channel -resize "x$3" "$2"
}
detoure "$P/perceuse-visseuse-a-percussion-dcd796p2-18-v-5-ah-sans-charbon-1000.webp" "$T/perceuse.png" 640
detoure "$P/marteau-perforateur-sds-plus-dch253m2-18-v-4-ah-24-mm-1000.webp" "$T/perfo.png" 470
mkdir -p accueil
ombre() { convert "$1" \( +clone -background black -shadow 55x22+0+26 \) +swap -background none -layers merge +repage "$2"; }
for o in perceuse perfo; do ombre "$T/$o.png" "$T/$o-o.png"; done
# Paysage : le texte à gauche (assombri par la vitrine), les machines à droite.
convert -size 2000x1000 gradient:'#262626'-'#121212' \
  -fill '#FEBD17' -draw "polygon 1330,0 2000,0 2000,1000 1030,1000" \
  -fill '#121212' -draw "polygon 1290,0 1316,0 1016,1000 990,1000" \
  \( "$T/perfo-o.png" \) -geometry +1000+400 -composite \
  \( "$T/perceuse-o.png" \) -geometry +1470+150 -composite \
  -strip -quality 82 -define webp:method=6 accueil/ouverture-2000.webp
convert accueil/ouverture-2000.webp -resize 1000x accueil/ouverture-1000.webp
# Portrait : le texte en haut, les machines en bas.
convert -size 1200x1500 gradient:'#262626'-'#121212' \
  -fill '#FEBD17' -draw "polygon 0,1020 1200,760 1200,1500 0,1500" \
  \( "$T/perfo-o.png" -resize 85% \) -geometry +30+960 -composite \
  \( "$T/perceuse-o.png" -resize 85% \) -geometry +640+860 -composite \
  -strip -quality 82 -define webp:method=6 accueil/ouverture-portrait-1200.webp
convert accueil/ouverture-portrait-1200.webp -resize 600x accueil/ouverture-portrait-600.webp
echo "ouverture : $(identify -format '%f %wx%h  ' accueil/ouverture-*.webp)"
