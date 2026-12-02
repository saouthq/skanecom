import { t } from "@/lib/i18n";

/* ============================================================================
   LE GUIDE DES POINTURES (réglage catalogue.guide_pointures) — sous le choix
   de la pointure d'un soulier : la longueur de pied de chaque pointure du
   modèle, et comment se mesurer. La longueur vient de la définition même du
   point de Paris (pointure = 1,5 × (pied en cm + 1,5)) : un repère, que le
   texte dit indicatif — chaque marque chausse un peu différemment.
   ========================================================================== */

const pied = (pointure: number) => (pointure / 1.5 - 1.5).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function GuidePointures({ pointures }: { pointures: string[] }) {
  const lignes = [...new Set(pointures)]
    .map((p) => ({ p, n: Number.parseFloat(p.replace(",", ".")) }))
    .filter((x) => Number.isFinite(x.n) && x.n >= 16 && x.n <= 52)
    .sort((a, b) => a.n - b.n);
  if (lignes.length === 0) return null;
  return (
    <details className="guide-pointures">
      <summary>{t.pointures.titre}</summary>
      <div className="guide-pointures-corps">
        <p>{t.pointures.mesurer}</p>
        <table>
          <thead>
            <tr><th scope="col">{t.pointures.pointure}</th><th scope="col">{t.pointures.pied}</th></tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.p}><th scope="row">{l.p}</th><td>{pied(l.n)} cm</td></tr>
            ))}
          </tbody>
        </table>
        <p className="legende">{t.pointures.indicatif}</p>
      </div>
    </details>
  );
}
