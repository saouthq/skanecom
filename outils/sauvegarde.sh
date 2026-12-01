#!/usr/bin/env bash
# La sauvegarde de la base de production, et l'essai de sa restauration
# (docs/PRODUCTION.md ; lancés chaque nuit par .github/workflows/sauvegarde.yml).
#
#   outils/sauvegarde.sh sauvegarder <dossier>   SOURCE_URL = l'adresse Postgres de la base à sauvegarder
#   outils/sauvegarde.sh essayer <dossier>       restaure dans une base d'essai locale et compare
#
# Ce que contient une sauvegarde :
#   migration.txt   la dernière migration jouée (le code qui va avec les données)
#   versions.txt    toutes les migrations jouées
#   comptes.tsv     le nombre de lignes de chaque table, relevé juste avant
#   schema.sql      la structure, pour référence (la source reste supabase/migrations)
#   donnees.dump    les données des schémas public, plateforme et private
#   comptes.dump    les comptes : auth.users, auth.identities, auth.mfa_factors
#
# Les photos ne sont pas ici : elles vivent dans R2 (skanecom-prod-fichiers).
#
# L'essai recrée une base vide au niveau exact de la sauvegarde (simulation de
# Supabase, schéma auth par GoTrue, migrations jusqu'à migration.txt), y verse
# les données, puis compare table par table. Une sauvegarde qui ne se restaure
# pas fait échouer la nuit : on le sait le lendemain, pas le jour de la panne.
set -euo pipefail

RACINE=$(cd "$(dirname "$0")/.." && pwd)
SCHEMAS="public plateforme private"
TABLES_AUTH="auth.users auth.identities auth.mfa_factors"

sauvegarder() {
  local dossier=$1
  [ -n "${SOURCE_URL:-}" ] || { echo "SOURCE_URL est attendue : l'adresse Postgres de la base à sauvegarder." >&2; exit 1; }
  mkdir -p "$dossier"
  local q="psql -X -q -At -v ON_ERROR_STOP=1"
  $q "$SOURCE_URL" -c "select version from supabase_migrations.schema_migrations order by version" > "$dossier/versions.txt"
  tail -1 "$dossier/versions.txt" > "$dossier/migration.txt"
  [ -s "$dossier/migration.txt" ] || { echo "Aucune migration jouée sur la base : rien à sauvegarder." >&2; exit 1; }
  # Le nombre de lignes de chaque table (exact), avant la sauvegarde.
  $q -F $'\t' "$SOURCE_URL" > "$dossier/comptes.tsv" <<'SQL'
select format('select %L, count(*) from %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r'
   and (n.nspname in ('public', 'plateforme', 'private')
        or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'mfa_factors')))
 order by 1
\gexec
SQL
  local n=() t=() s
  for s in $SCHEMAS; do n+=(-n "$s"); done
  for s in $TABLES_AUTH; do t+=(-t "$s"); done
  pg_dump "$SOURCE_URL" --schema-only --no-owner --no-privileges "${n[@]}" > "$dossier/schema.sql"
  pg_dump "$SOURCE_URL" --format=custom --data-only "${n[@]}" --file "$dossier/donnees.dump"
  pg_dump "$SOURCE_URL" --format=custom --data-only "${t[@]}" --file "$dossier/comptes.dump"
  echo "Sauvegarde écrite dans $dossier : migration $(cat "$dossier/migration.txt"), $(wc -l < "$dossier/comptes.tsv") tables, $(awk -F'\t' '{s+=$2} END {print s+0}' "$dossier/comptes.tsv") lignes."
}

essayer() {
  local dossier=$1 f
  for f in migration.txt comptes.tsv donnees.dump comptes.dump; do
    [ -s "$dossier/$f" ] || { echo "Sauvegarde incomplète : $dossier/$f manque." >&2; exit 1; }
  done
  export BASE_LOCALE_NOM=${BASE_ESSAI:-skanecom_restauration}
  export BASE_LOCALE_JUSQUA; BASE_LOCALE_JUSQUA=$(cat "$dossier/migration.txt")
  local port=${BASE_LOCALE_PORT:-54322}
  # 1. Une base vide, au niveau exact de la sauvegarde.
  "$RACINE/outils/base-locale.sh" reinit --vide > "$dossier/essai-reinit.log" 2>&1 \
    || { tail -20 "$dossier/essai-reinit.log" >&2; echo "La base d'essai n'a pas pu être recréée." >&2; exit 1; }
  local admin="psql -X -q -At -h 127.0.0.1 -p $port -U supabase_admin -d $BASE_LOCALE_NOM -v ON_ERROR_STOP=1"
  # 2. Les migrations posent des lignes (réglages, formules, métiers) : on les
  #    retire, la sauvegarde les rapporte telles qu'elles étaient.
  $admin <<'SQL'
select format('truncate table %s cascade',
         string_agg(format('%I.%I', n.nspname, c.relname), ', '))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind = 'r'
   and (n.nspname in ('public', 'plateforme', 'private')
        or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'mfa_factors')))
\gexec
SQL
  # 3. Les données : les comptes d'abord, puis le reste ; sans déclencheurs
  #    (les lignes reviennent telles quelles), tout ou rien.
  local d
  for d in comptes.dump donnees.dump; do
    pg_restore -h 127.0.0.1 -p "$port" -U supabase_admin -d "$BASE_LOCALE_NOM" \
      --data-only --disable-triggers --no-owner --exit-on-error --single-transaction "$dossier/$d"
  done
  # 4. Table par table : ce qui était là est revenu.
  local table avant apres vides=0 ecarts=0 total=0
  : > "$dossier/essai.tsv"
  while IFS=$'\t' read -r table avant; do
    apres=$($admin -c "select count(*) from ${table%%.*}.\"${table#*.}\"" 2> /dev/null || echo "absente")
    printf '%s\t%s\t%s\n' "$table" "$avant" "$apres" >> "$dossier/essai.tsv"
    total=$((total + 1))
    # Perdue : absente, revenue vide, ou revenue avec moins de neuf lignes sur dix (une base qui vit
    # bouge de quelques lignes entre le comptage et la sauvegarde — pas d'un dixième).
    if [ "$apres" = "absente" ] || { [ "$avant" -gt 0 ] && [ "$apres" -eq 0 ]; } || { [ "$avant" -ge 20 ] && [ $((apres * 10)) -lt $((avant * 9)) ]; }; then
      echo "PERDUE : $table ($avant lignes dans la base, $apres après restauration)" >&2; vides=$((vides + 1))
    elif [ "$apres" != "$avant" ]; then
      ecarts=$((ecarts + 1))
    fi
  done < "$dossier/comptes.tsv"
  local lignes; lignes=$(awk -F'\t' '$3 ~ /^[0-9]+$/ {s+=$3} END {print s+0}' "$dossier/essai.tsv")
  # Un écart de quelques lignes est normal sur une base qui vit : les comptes
  # sont relevés juste avant la sauvegarde, pas dans la même photographie.
  echo "Restauration essayée : $total tables, $lignes lignes revenues, $ecarts table(s) avec un écart de comptage, $vides perdue(s)."
  [ "$vides" -eq 0 ] || exit 1
  # 5. La base restaurée répond : une fonction du catalogue des réglages, lue par un rôle de service.
  $admin -c "select count(*) from plateforme.reglages_catalogue" > /dev/null
  if [ "${GARDER_ESSAI:-}" != "1" ]; then
    psql -X -q -h 127.0.0.1 -p "$port" -U supabase_admin -d postgres -c "drop database if exists $BASE_LOCALE_NOM with (force)"
  fi
}

case "${1:-}" in
  sauvegarder) sauvegarder "${2:?le dossier de la sauvegarde}" ;;
  essayer)     essayer "${2:?le dossier de la sauvegarde}" ;;
  *) sed -n '2,21p' "$0"; exit 1 ;;
esac
