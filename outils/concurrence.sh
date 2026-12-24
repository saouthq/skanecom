#!/usr/bin/env bash
# =====================================================================
# La base sous la concurrence : de VRAIES sessions simultanées
# =====================================================================
# Les tests pgTAP tournent dans une seule session : aucun ne prouve qu'une
# course est gagnée par un seul. Ici, chaque scénario lance K connexions
# Postgres qui partent au même instant — une barrière : chaque session attend
# un verrou consultatif partagé que tient un coordinateur, qui le relâche
# d'un coup quand toutes sont en file. Chaque session joue le rôle exact de
# l'API, comme PostgREST : connectée en « authenticator », `set local role
# anon | authenticated | service_role`, request.jwt.claims et
# request.headers posés, puis l'appel RPC. Ensuite, les invariants : un seul
# gagnant, des refus propres (le bon indice), le stock jamais négatif ni
# perdu, l'historique juste. Chaque course est rejouée (20 fois par défaut)
# pour couvrir les entrelacements.
#
#   outils/concurrence.sh                  tous les scénarios, sur une base neuve
#   outils/concurrence.sh piece code       ceux-là seulement
#   outils/concurrence.sh --liste          la liste des scénarios
#
# Variables : CONCURRENCE_TOURS (20), CONCURRENCE_BASE (skanecom_concurrence,
# recréée par outils/base-locale.sh reinit --vide), CONCURRENCE_REINIT=0 (ne
# pas la recréer : plus rapide, le jeu d'essai prend une boutique neuve),
# CONCURRENCE_GARDER=1 (garder le détail de chaque session), BASE_LOCALE_PORT
# (54322), PG_BIN (dossier des binaires Postgres).
#
# La préparation et la vérification de chaque scénario sont en SQL, dans
# outils/concurrence.sql. Sortie en erreur au moindre invariant violé.
# =====================================================================
set -euo pipefail

RACINE=$(cd "$(dirname "$0")/.." && pwd)
PORT=${BASE_LOCALE_PORT:-54322}
BASE=${CONCURRENCE_BASE:-skanecom_concurrence}
TOURS=${CONCURRENCE_TOURS:-20}
PSQL=${PG_BIN:+$PG_BIN/}psql
export PGPASSWORD=${PGPASSWORD:-postgres}
# La première clé du verrou de la barrière (la seconde change à chaque course).
VERROU=7311

# nom | sessions simultanées | ce que la course éprouve
SCENARIOS=(
  "piece|6|1 · La dernière pièce : six clients, une pièce en stock"
  "precommande|6|1 bis · La dernière place d'un arrivage (précommande)"
  "double_clic|3|2 · Le double clic : la même clé envoyée trois fois"
  "onglets|5|2 bis · Cinq onglets, un numéro, des clés différentes (3 commandes en attente au plus)"
  "passage|2|2 ter · Un passage de la vitrine servi à deux commandes"
  "cle_partagee|2|2 quater · La même clé envoyée avec deux numéros différents"
  "code|6|3 · Un code promo à usage unique, pris par six clients"
  "code_client|3|3 bis · Un code « une fois par client », envoyé de trois onglets"
  "avoir|3|3 ter · Un avoir de 30 TND pris par trois commandes"
  "avoir_partout|4|3 quater · Le même avoir, deux fois sur le site et deux fois au magasin"
  "confirmer_annuler|2|4 · Confirmer et annuler la même commande"
  "annuler|3|4 · Annuler la même commande trois fois"
  "expedier|3|4 · Expédier la même commande trois fois"
  "livrer|3|4 · Livrer la même commande trois fois"
  "refuser|3|4 · Refuser à la livraison trois fois (retour en stock)"
  "livrer_refuser|2|4 · Livrer et refuser la même commande"
  "client_annule|2|4 · Le client annule depuis son compte pendant que l'équipe confirme"
  "prendre|3|4 · « Je m'en occupe » touché par trois personnes à la fois"
  "lots|3|4 · Deux lots d'expédition croisés et une expédition à l'unité"
  "retour|2|4 bis · Le même retour client saisi deux fois"
  "sav|3|4 ter · La même pièce remboursée au SAV (deux écrans) et sur la commande"
  "famille|3|4 quater · Une vente à échéance et son échange : deux retours et un règlement en même temps"
  "devis|3|5 · Un devis accepté trois fois (double clic et second onglet)"
  "konnect|3|6 · Le retour de paiement Konnect reçu trois fois"
  "konnect_annulee|3|6 bis · Le paiement Konnect d'une commande annulée, reçu trois fois"
  "ajustement|5|7 · Réception et casse au backoffice pendant trois commandes"
  "inventaire|3|7 bis · Un inventaire compté pendant deux commandes"
  "visiteur|8|8 · Huit commandes d'un même visiteur (commande.max_par_visiteur = 3)"
  "lettre|8|8 · Huit inscriptions à la lettre d'un même visiteur (5 par heure)"
  "contact|8|8 · Huit demandes de contact d'un même visiteur (5 par heure)"
  "lettre_boutique|8|8 · Huit visiteurs s'inscrivent à la lettre, la boutique à 97 sur 100 dans l'heure"
  "contact_boutique|8|8 · Huit visiteurs écrivent, la boutique à 57 demandes sur 60 dans l'heure"
  "lettre_adresse|4|9 · La même adresse inscrite à la lettre quatre fois"
  "numeros|8|9 · Numérotation des commandes : huit commandes simultanées"
  "devis_numeros|4|9 · Numérotation des devis : quatre demandes simultanées"
  "devis_onglets|2|9 · Un client neuf demande deux devis à la fois"
  "fidelite|2|9 · Deux commandes d'un client livrées en même temps (bons de fidélité)"
  "fidelite_lot|2|9 · Les commandes d'un client livrées en lot pendant qu'on en livre une à l'unité"
  "courriels|4|9 · La file des e-mails de commande prise par quatre envoyeurs"
  "arrivage|2|9 · Un arrivage reçu deux fois"
  "saisie|3|9 · Le double clic sur une commande saisie au backoffice"
)

psql_postgres() {
  PGOPTIONS='-c client_min_messages=warning' "$PSQL" -X -q -h 127.0.0.1 -p "$PORT" -U postgres -d "$BASE" -v ON_ERROR_STOP=1 "$@"
}
# Une session de l'API : PostgREST se connecte en « authenticator ».
psql_api() {
  PGOPTIONS='-c client_min_messages=warning -c statement_timeout=60s' \
    "$PSQL" -X -q -At -h 127.0.0.1 -p "$PORT" -U authenticator -d "$BASE" -v ON_ERROR_STOP=1 "$@"
}
csv() { local s=${1//\"/\"\"}; printf '"%s"' "$s"; }

case "${1:-}" in
  --liste)
    for s in "${SCENARIOS[@]}"; do IFS='|' read -r nom k titre <<< "$s"; printf '  %-18s %s sessions  %s\n' "$nom" "$k" "$titre"; done
    exit 0 ;;
  -h|--aide) sed -n '2,30p' "$0"; exit 0 ;;
esac

# Les scénarios demandés (tous par défaut).
CHOISIS=()
for s in "${SCENARIOS[@]}"; do
  nom=${s%%|*}
  if [ $# -eq 0 ]; then CHOISIS+=("$s"); continue; fi
  for a in "$@"; do [ "$a" = "$nom" ] && CHOISIS+=("$s"); done
done
if [ ${#CHOISIS[@]} -eq 0 ]; then
  echo "Scénario inconnu : $* (outils/concurrence.sh --liste)" >&2; exit 1
fi

# Jamais la base du développement ni celle des tests d'un autre : on la recrée et on y écrit.
case "$BASE" in
  skanecom|skanecom_pgtap)
    echo "« $BASE » est une base partagée : outils/concurrence.sh travaille dans la sienne (CONCURRENCE_BASE=skanecom_concurrence)." >&2
    exit 1 ;;
esac

TRAVAIL=$(mktemp -d "${TMPDIR:-/tmp}/concurrence.XXXXXX")
if [ "${CONCURRENCE_GARDER:-0}" = 1 ]; then
  echo "Le détail de chaque session reste dans $TRAVAIL"
else
  trap 'rm -rf "$TRAVAIL"' EXIT
fi

if [ "${CONCURRENCE_REINIT:-1}" != 0 ]; then
  echo "Base $BASE : recréée (migrations seules)…"
  if ! BASE_LOCALE_NOM="$BASE" "$RACINE/outils/base-locale.sh" reinit --vide > "$TRAVAIL/reinit.log" 2>&1; then
    tail -20 "$TRAVAIL/reinit.log" >&2; echo "La base n'a pas pu être recréée." >&2; exit 1
  fi
fi
psql_postgres -f "$RACINE/outils/concurrence.sql" > /dev/null
psql_postgres -c "select concurrence.installer()" > /dev/null

# Assez de connexions libres pour la plus grosse course (et ce qui tourne déjà sur le serveur).
MAX_K=0
for s in "${CHOISIS[@]}"; do IFS='|' read -r _ k _ <<< "$s"; [ "$k" -gt "$MAX_K" ] && MAX_K=$k; done
LIBRES=$(psql_postgres -At -c "select current_setting('max_connections')::int - (select count(*) from pg_stat_activity)")
if [ "$LIBRES" -lt $((MAX_K + 4)) ]; then
  echo "Seulement $LIBRES connexions libres sur le serveur : il en faut $((MAX_K + 4))." >&2; exit 1
fi

# ---------------------------------------------------------------------
# Une course : les sessions de « sessions » (rôle, sub, appel) partent
# ensemble ; « resultats.csv » dit ce que chacune a reçu.
# ---------------------------------------------------------------------
course() {
  local dossier=$1 n cle i=0 role sub appel claims coord t p
  local roles=() pids=()
  n=$(grep -c . "$dossier/sessions")
  cle=$(( (RANDOM * 32768 + RANDOM) % 2000000000 ))

  # Le coordinateur prend le verrou, le dit (le fichier « pret »), attend que les n sessions
  # soient en file derrière lui (trente secondes au plus), puis le relâche : elles partent ensemble.
  psql_postgres -At > "$dossier/barriere.log" 2>&1 <<SQL &
select pg_advisory_lock($VERROU, $cle) \g /dev/null
\! touch '$dossier/pret'
do \$\$
declare
  t0 timestamptz := clock_timestamp();
begin
  while (select count(*) from pg_locks
          where locktype = 'advisory' and classid = $VERROU and objid = $cle and objsubid = 2 and not granted
            and database = (select oid from pg_database where datname = current_database())) < $n loop
    if clock_timestamp() - t0 > interval '30 seconds' then
      raise exception 'barrière : les % sessions ne sont pas toutes arrivées', $n;
    end if;
    perform pg_sleep(0.002);
  end loop;
end
\$\$;
select pg_advisory_unlock($VERROU, $cle) \g /dev/null
SQL
  coord=$!
  t=0
  until [ -e "$dossier/pret" ]; do
    if ! kill -0 "$coord" 2> /dev/null || [ $t -gt 2000 ]; then
      echo "barrière : le coordinateur n'a pas pris son verrou ($(tr '\n' ' ' < "$dossier/barriere.log"))"; return 1
    fi
    sleep 0.005; t=$((t + 1))
  done

  while IFS=$'\t' read -r role sub appel; do
    i=$((i + 1))
    roles+=("$role")
    case $role in
      anon)          claims='{"role": "anon"}' ;;
      service_role)  claims='{"role": "service_role"}' ;;
      # Le jeton de GoTrue d'une session ouverte par le mot de passe (le backoffice l'exige).
      authenticated) claims="{\"sub\": \"$sub\", \"role\": \"authenticated\", \"aal\": \"aal1\", \"amr\": [{\"method\": \"password\", \"timestamp\": $(date +%s)}]}" ;;
      *) echo "rôle inconnu : $role"; return 1 ;;
    esac
    # Comme PostgREST : la transaction, une requête qui pose le rôle et les réglages de la
    # requête (set_config(…, true) : le « set local »), puis l'appel RPC. La barrière se
    # franchit dans la même requête que les réglages : de la barrière à l'appel, un aller-retour.
    printf '%s\n' \
      '\set VERBOSITY verbose' \
      'begin;' \
      "select pg_advisory_lock_shared($VERROU, $cle) \\g /dev/null" \
      "select pg_advisory_unlock_shared($VERROU, $cle), set_config('role', '$role', true), set_config('request.jwt.claims', '$claims', true), set_config('request.method', 'POST', true), set_config('request.headers', '{\"x-forwarded-for\": \"198.51.100.$i\", \"user-agent\": \"outils/concurrence.sh\"}', true), 'DEBUT ' || extract(epoch from clock_timestamp());" \
      "select 'RESULTAT ' || coalesce(($appel)::text, 'null');" \
      'commit;' > "$dossier/$i.sql"
    ( psql_api -f "$dossier/$i.sql" > "$dossier/$i.out" 2> "$dossier/$i.err"; echo $? > "$dossier/$i.code" ) &
    pids+=($!)
  done < "$dossier/sessions"
  for p in "${pids[@]}"; do wait "$p" || true; done
  if ! wait "$coord"; then
    echo "barrière en échec : $(tr '\n' ' ' < "$dossier/barriere.log")"; return 1
  fi

  : > "$dossier/resultats.csv"
  for i in $(seq 1 "$n"); do
    local out="$dossier/$i.out" err="$dossier/$i.err" statut sqlstate="" indice="" texte="" debut ligne
    debut=$(sed -n 's/.*DEBUT //p' "$out" | head -1)
    if [ "$(cat "$dossier/$i.code")" = 0 ] && grep -q '^RESULTAT ' "$out"; then
      statut=ok
      texte=$(sed -n 's/^RESULTAT //p' "$out")
    elif ligne=$(grep -m1 'ERROR:' "$err"); then
      statut=erreur
      sqlstate=$(sed -nE 's/.*ERROR:  ([0-9A-Z]{5}): .*/\1/p' <<< "$ligne")
      texte=$(sed -E 's/.*ERROR:  ([0-9A-Z]{5}: )?//' <<< "$ligne")
      indice=$(sed -n 's/^HINT:  //p' "$err" | head -1)
    else
      statut=panne
      texte=$(tr '\n' ' ' < "$err")
    fi
    printf '%s,%s,%s,%s,%s,%s,%s\n' "$i" "$(csv "${roles[$((i - 1))]}")" "$(csv "$statut")" "$(csv "$sqlstate")" \
      "$(csv "$indice")" "$debut" "$(csv "$texte")" >> "$dossier/resultats.csv"
  done
}

# Ce que la course a donné (BILAN), l'écart entre les départs (ECART), puis
# une ligne par invariant violé.
verifier() {
  local nom=$1 dossier=$2
  psql_postgres -At > "$dossier/verification" 2>&1 <<SQL
create temp table resultats (i integer, role text, statut text, sqlstate text, indice text, debut double precision, texte text);
\copy resultats from '$dossier/resultats.csv' with (format csv)
select 'BILAN ' || string_agg(format('%s× %s', n, quoi), ' · ' order by quoi <> 'ok', quoi)
  from (select case statut when 'ok' then 'ok' when 'erreur' then 'refus ' || case when indice ~ '^[a-z_]+$' then indice else sqlstate end else 'panne' end as quoi,
               count(*) as n
          from resultats group by 1) x;
select 'ECART ' || coalesce(round(((max(debut) - min(debut)) * 1000)::numeric, 1)::text, '?') from resultats;
select format('session %s : panne (%s)', i, texte) from resultats where statut = 'panne';
select * from concurrence.verifie_$nom();
SQL
}

# ---------------------------------------------------------------------
# Les scénarios
# ---------------------------------------------------------------------
echo "Concurrence : ${#CHOISIS[@]} scénario(s), $TOURS courses chacun, base $BASE"
EN_DEFAUT=0
COURSES=0
SESSIONS=0
for s in "${CHOISIS[@]}"; do
  IFS='|' read -r nom k titre <<< "$s"
  : > "$TRAVAIL/$nom.bilans"
  : > "$TRAVAIL/$nom.violations"
  ecart_max=0
  for tour in $(seq 1 "$TOURS"); do
    dossier="$TRAVAIL/$nom/$tour"
    mkdir -p "$dossier"
    if ! psql_postgres -At -F $'\t' -c "select role, coalesce(sub::text, '-'), appel from concurrence.prepare_$nom($k, $tour)" \
         > "$dossier/sessions" 2> "$dossier/preparation.err"; then
      echo "tour $tour : la préparation a échoué : $(tr '\n' ' ' < "$dossier/preparation.err")" >> "$TRAVAIL/$nom.violations"
      continue
    fi
    if ! message=$(course "$dossier"); then
      echo "tour $tour : $message" >> "$TRAVAIL/$nom.violations"
      continue
    fi
    if ! verifier "$nom" "$dossier"; then
      echo "tour $tour : la vérification a échoué : $(tr '\n' ' ' < "$dossier/verification")" >> "$TRAVAIL/$nom.violations"
      continue
    fi
    COURSES=$((COURSES + 1))
    SESSIONS=$((SESSIONS + k))
    while IFS= read -r ligne; do
      case $ligne in
        "BILAN "*) echo "${ligne#BILAN }" >> "$TRAVAIL/$nom.bilans" ;;
        "ECART "*) e=${ligne#ECART }; [ "$e" != "?" ] && awk -v a="$e" -v b="$ecart_max" 'BEGIN { exit !(a > b) }' && ecart_max=$e ;;
        "") ;;
        *) echo "tour $tour : $ligne" >> "$TRAVAIL/$nom.violations" ;;
      esac
    done < "$dossier/verification"
  done

  bilans=$(sort "$TRAVAIL/$nom.bilans" | uniq -c | sort -rn | awk '{ n = $1; $1 = ""; sub(/^ /, ""); printf "%s%s× [%s]", (NR > 1 ? ", " : ""), n, $0 }')
  violations=$(grep -c . "$TRAVAIL/$nom.violations" || true)
  if [ "$violations" -eq 0 ]; then
    printf '✓ %-18s %s\n    %s courses × %s sessions : %s ; départs à %s ms près au plus\n' \
      "$nom" "$titre" "$TOURS" "$k" "$bilans" "${ecart_max/./,}"
  else
    EN_DEFAUT=$((EN_DEFAUT + 1))
    printf '✗ %-18s %s\n    %s courses × %s sessions : %s\n    %s invariant(s) violé(s) :\n' \
      "$nom" "$titre" "$TOURS" "$k" "${bilans:-aucune course jouée}" "$violations"
    head -8 "$TRAVAIL/$nom.violations" | sed 's/^/      /'
    [ "$violations" -le 8 ] || echo "      … et $((violations - 8)) autre(s)"
  fi
done

if [ "$EN_DEFAUT" -gt 0 ]; then
  echo "✗ Concurrence : $EN_DEFAUT scénario(s) sur ${#CHOISIS[@]} en défaut ($COURSES courses vérifiées, $SESSIONS sessions)."
  exit 1
fi
echo "✓ Concurrence : ${#CHOISIS[@]} scénarios, $COURSES courses, $SESSIONS sessions simultanées, aucun invariant violé."
