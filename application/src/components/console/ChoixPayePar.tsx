import { useId } from "react";
import { PAYE_PAR } from "@/lib/reglement";

/* ============================================================================
   COMMENT IL A PAYÉ AU MAGASIN (…_caisse_du_magasin ; alpha, Mourad N071) —
   espèces d'office, carte, chèque ou virement ; sa référence paraît dès que
   ce n'est pas des espèces (gestion.css, sans JavaScript). Le même bloc en
   vendant au comptoir, au retrait d'une commande, et pour se corriger.

   Les champs : paye_par, paye_reference.
   ========================================================================== */
export function ChoixPayePar({ legende = "Il paie", initial = null, reference = null }: { legende?: string; initial?: string | null; reference?: string | null }) {
  const id = useId();
  return (
    <fieldset className="pp-choix">
      <legend>{legende}</legend>
      <div className="segments">
        {PAYE_PAR.map((m) => (
          <label key={m.cle}><input type="radio" name="paye_par" value={m.cle} defaultChecked={(initial ?? "especes") === m.cle} /> {m.libelle}</label>
        ))}
      </div>
      <div className="champ pp-reference">
        <label htmlFor={`${id}-ref`}>Référence <span className="facultatif">(facultatif)</span></label>
        <input id={`${id}-ref`} name="paye_reference" maxLength={80} autoComplete="off" defaultValue={reference ?? ""} placeholder="N° du chèque, du ticket, du virement" />
      </div>
    </fieldset>
  );
}
