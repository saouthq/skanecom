#!/usr/bin/env bash
# Les jeux de démonstration de l'APERÇU, joués comme lui : sur une base à part, dans l'ordre de
# .github/workflows/apercu.yml, une fois chacun, puis les adresses des boutiques.
#
# L'aperçu joue des jeux que la base locale n'a pas (Maymar en chaussures, Triphase…). Un jeu qui
# passait partout ailleurs pouvait donc y tomber, et la mise en ligne s'arrêtait là (le 23/12 :
# deux démonstrations avaient pris la même série d'identifiants).
#
# Usage : outils/jeux-apercu.sh   (la base locale démarrée ; la base « skanecom_apercu » est effacée à la fin)
set -euo pipefail
RACINE="$(cd "$(dirname "$0")/.." && pwd)"
export BASE_LOCALE_NOM=skanecom_apercu
PORT=${BASE_LOCALE_PORT:-54322}
joue() { PGOPTIONS="-c client_min_messages=warning" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U postgres -d "$BASE_LOCALE_NOM" "$@"; }

"$RACINE/outils/base-locale.sh" reinit --vide | tail -1
mapfile -t JEUX < <(sed -nE 's#^ +installe graines [^ ]+ (supabase/[^ ]+\.sql)$#\1#p' "$RACINE/.github/workflows/apercu.yml")
[ "${#JEUX[@]}" -gt 30 ] || { echo "Je ne retrouve pas la liste des jeux dans apercu.yml (${#JEUX[@]} lus)."; exit 1; }
for f in "${JEUX[@]}"; do
  joue -f "$RACINE/$f" > /dev/null || { echo "ÉCHEC : $f"; exit 1; }
done
sed 's/__SOUS__/essai/g' "$RACINE/supabase/apercu/domaines.sql" | joue > /dev/null || { echo "ÉCHEC : supabase/apercu/domaines.sql"; exit 1; }
echo "${#JEUX[@]} jeux joués dans l'ordre de l'aperçu ; $(joue -At -c "select count(*) from plateforme.boutiques where demonstration") démonstrations, chacune son adresse :"
joue -At -c "select '  ' || b.slug || ' · ' || coalesce(min(d.hote) filter (where d.principal), 'SANS ADRESSE') from plateforme.boutiques b left join plateforme.domaines d on d.boutique_id = b.id where b.demonstration group by b.slug order by 1"
PGPASSWORD="${PGPASSWORD:-postgres}" psql -X -q -h 127.0.0.1 -p "$PORT" -U supabase_admin -d postgres -c "drop database if exists $BASE_LOCALE_NOM with (force)"
