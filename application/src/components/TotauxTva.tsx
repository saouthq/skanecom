import { Prix } from "./Prix";
import { t } from "@/lib/i18n";
import { libelleTva, type Ventilation } from "@/lib/tva";

/* Le hors taxe et la TVA d'un total TTC, taux par taux : les lignes d'une <dl>
   de totaux, au-dessus du TTC (le devis d'un compte professionnel, au
   backoffice et dans son compte). */
export function TotauxTva({ v }: { v: Ventilation }) {
  return (
    <>
      <div className="totaux-ht"><dt>{t.devis.totalHt}</dt><dd><Prix millimes={v.ht} /></dd></div>
      {v.tva.map((x) => (
        <div key={x.taux} className="totaux-tva"><dt>{t.devis.tva(libelleTva(x.taux))}</dt><dd><Prix millimes={x.montant} /></dd></div>
      ))}
    </>
  );
}
