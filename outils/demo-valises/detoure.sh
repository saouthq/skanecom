#!/bin/bash
# detoure.sh <source.jpg> <sortie.png> : une valise photographiée sur blanc, détourée pour un fond sombre.
#  1. le blanc du fond part depuis les coins (et le blanc enfermé entre les tubes de la poignée) ;
#  2. l'ombre grise sous les roues part aussi : sans couleur et pas sombre, dans la bande du bas ;
#  3. le bord est rentré d'un pixel et adouci : plus de liseré clair sur fond sombre.
set -e
s=$1; o=$2; t=$(mktemp -d)
W=$(identify -format %w "$s"); H=$(identify -format %h "$s")
convert "$s" -alpha set -fuzz 2.5% -fill none -draw "matte 0,0 floodfill" -draw "matte $((W-1)),0 floodfill" \
  -draw "matte 0,$((H-1)) floodfill" -draw "matte $((W-1)),$((H-1)) floodfill" "$t/0.png"
# Le blanc enfermé entre les tubes de la poignée : une grande plage blanche (ce qui survit à une
# érosion : pas un reflet de la coque), regonflée jusqu'à ses bords clairs, dans le haut de la valise.
read bw bh bx by < <(convert "$t/0.png" -format "%@\n" info: | sed 's/[x+]/ /g')
convert "$t/0.png" -alpha extract "$t/a0.png"
convert "$s" -colorspace HSL -channel B -separate +channel -threshold 96% "$t/a0.png" -compose Multiply -composite \
  -fill black -draw "rectangle 0,$(( by + bh * 40 / 100 )) $W,$H" -morphology Erode Disk:12 -morphology Dilate Disk:17 "$t/coeur.png"
convert "$s" -colorspace HSB -channel G -separate +channel -threshold 10% -negate \( "$s" -colorspace HSL -channel B -separate +channel -threshold 91% \) -compose Multiply -composite \
  "$t/a0.png" -compose Multiply -composite "$t/clairneutre.png"
convert "$t/clairneutre.png" "$t/coeur.png" -compose Multiply -composite "$t/fenetre.png"
# … et ses coins et ses bords, de proche en proche (jamais hors du clair sans couleur).
for i in 1 2 3 4 5; do
  convert "$t/fenetre.png" -morphology Dilate Disk:7 "$t/clairneutre.png" -compose Multiply -composite "$t/fenetre.png"
done
convert "$t/a0.png" \( "$t/fenetre.png" -negate \) -compose Multiply -composite "$t/a1.png"
convert "$t/0.png" "$t/a1.png" -alpha off -compose CopyOpacity -composite "$t/1.png"
# La boîte de la valise (ombre comprise) : la bande du bas commence à 86 % de sa hauteur.
read bw bh bx by < <(convert "$t/1.png" -format "%@\n" info: | sed 's/[x+]/ /g')
bande=$(( by + bh * 84 / 100 ))
# L'ombre : sans couleur et claire, dans la bande du bas, et reliée au vide — par le coin, ou par le
# blanc enfermé entre les roues (semé au milieu, sous la valise). La valise et les moyeux, enfermés,
# restent. Puis le dégradé qui borde ce qu'on a ôté (gris moyen) part aussi, sans mordre les pneus.
convert "$s" -colorspace HSB -channel G -separate +channel -threshold 13% -negate "$t/sat.png"
convert "$s" -colorspace HSL -channel B -separate +channel -threshold 45% "$t/clair.png"
convert "$s" -colorspace HSL -channel B -separate +channel -threshold 20% "$t/passombre.png"
convert "$t/sat.png" "$t/clair.png" -compose Multiply -composite -fill black -draw "rectangle 0,0 $W,$bande" "$t/cand.png"
convert "$t/1.png" -alpha extract -negate "$t/vide.png"
convert "$t/cand.png" "$t/vide.png" -compose Lighten -composite -threshold 50% "$t/zone.png"
semis=(-draw "color 0,$((H-1)) floodfill")
for fy in 90 93 96; do for fx in 25 30 35 40 45 50 55 60 65 70 75; do
  semis+=(-draw "color $(( bx + bw * fx / 100 )),$(( by + bh * fy / 100 )) floodfill")
done; done
convert "$t/zone.png" \( +clone -fill black "${semis[@]}" \) -compose Difference -composite -threshold 50% "$t/atteint.png"
convert "$t/atteint.png" -morphology Dilate Disk:9 \( "$t/sat.png" "$t/passombre.png" -compose Multiply -composite \) -compose Multiply -composite \
  "$t/atteint.png" -compose Lighten -composite -fill black -draw "rectangle 0,0 $W,$bande" "$t/vide.png" -compose Lighten -composite "$t/ote.png"
convert "$t/1.png" \( "$t/ote.png" -negate \) -alpha off -compose CopyOpacity -composite "$t/2.png"
# Le bord rentré et adouci, puis rogné à la valise.
convert "$t/2.png" -channel A -morphology Erode Disk:1.5 -blur 0x0.9 -level 45%,100% +channel -trim +repage "$o"
rm -rf "$t"
