import { reperes } from "@/lib/gestion/tableau";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   CE QUI ACCOMPAGNE UN GRAPHIQUE JOUR PAR JOUR (.tb-barres : tableau de bord,
   visites) — sous les colonnes, les jours nommés ; au survol, au doigt ou au
   clavier, la bulle d'un jour. La colonne porte `tabIndex={0}`, son texte en
   `aria-label`, et `data-bord` : aux bouts, la bulle s'appuie au bord.
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "short", timeZone: "UTC" });
const JOUR_COURT = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });

export const bordDe = (i: number, n: number): "debut" | "fin" | undefined => (i < n * 0.15 ? "debut" : i >= n * 0.85 ? "fin" : undefined);

/** « mardi 22 décembre : 3 reçues, 1 livrée » : le jour, puis ses chiffres. */
export function BulleJour({ texte }: { texte: string }) {
  const [jour, ...chiffres] = texte.split(" : ");
  return <span className="tb-bulle" aria-hidden="true"><span>{jour}</span><b>{chiffres.join(" : ")}</b></span>;
}

export function AxeJours({ jours }: { jours: string[] }) {
  const n = jours.length;
  return (
    <p className="tb-axe" aria-hidden="true">
      {reperes(n).map((i) => <span key={i} style={{ insetInlineStart: `${((i + 0.5) / n) * 100}%` }}>{(n <= 7 ? JOUR_COURT : JOUR).format(new Date(jours[i]))}</span>)}
    </p>
  );
}
