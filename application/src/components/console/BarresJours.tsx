import { echelleRonde } from "@/lib/search-console-chiffres";

/* ============================================================================
   UNE SÉRIE JOUR PAR JOUR, EN COLONNES (« Votre boutique dans Google ») —
   une seule mesure par graphique (jamais deux échelles sur un même dessin :
   les apparitions et les clics sont deux graphiques côte à côte), une
   couleur, des colonnes fines arrondies en haut, carrées sur la ligne de
   base ; l'échelle en nombres ronds (0 et le haut), une ligne fine.
   Au survol ou au clavier, chaque colonne dit son jour et sa valeur ; le
   tableau jour par jour, sous les graphiques, dit tout sans survoler.
   Un jour d'avant le suivi n'a pas de colonne (ce n'est pas zéro).
   ========================================================================== */

const NOMBRE = new Intl.NumberFormat("fr-FR");
const JOUR_COURT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const JOUR_LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const date = (jour: string) => new Date(`${jour}T00:00:00Z`);

export type JourBarre = { jour: string; valeur: number; connu: boolean };

export function BarresJours({ id, titre, total, unite, jours }: {
  id: string; titre: string; total: string; unite: [string, string]; jours: JourBarre[];
}) {
  const haut = echelleRonde(Math.max(0, ...jours.map((j) => j.valeur)));
  const lu = (j: JourBarre) => (j.connu
    ? `${JOUR_LONG.format(date(j.jour))} : ${NOMBRE.format(j.valeur)} ${j.valeur > 1 ? unite[1] : unite[0]}`
    : `${JOUR_LONG.format(date(j.jour))} : pas encore suivi`);
  return (
    <figure className="gg-graphe" aria-labelledby={id}>
      <figcaption className="gg-graphe-tete">
        <span id={id} className="gg-graphe-titre">{titre}</span>
        <span className="gg-graphe-total">{total}</span>
      </figcaption>
      <div className="gg-graphe-corps">
        <div className="gg-echelle" aria-hidden="true"><span>{NOMBRE.format(haut)}</span><span>0</span></div>
        <ol className="gg-barres" role="list">
          {jours.map((j) => (
            <li key={j.jour} tabIndex={0} aria-label={lu(j)} data-inconnu={j.connu ? undefined : ""}>
              {j.connu ? <span className="gg-barre" style={{ blockSize: `${(j.valeur / haut) * 100}%` }} /> : null}
              <span className="gg-bulle" aria-hidden="true">
                {j.connu ? <b>{NOMBRE.format(j.valeur)}</b> : <b>—</b>}
                <span>{JOUR_LONG.format(date(j.jour))}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      {jours.length ? (
        <p className="gg-axe" aria-hidden="true">
          <span>{JOUR_COURT.format(date(jours[0].jour))}</span>
          <span>{JOUR_COURT.format(date(jours[jours.length - 1].jour))}</span>
        </p>
      ) : null}
    </figure>
  );
}
