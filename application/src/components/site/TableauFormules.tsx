import { Fragment } from "react";
import { typographie } from "@/lib/typographie";
import type { ContenuSite, LigneComparatif } from "@/lib/site";

function Coche() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}

/** Le comparatif des formules. Chaque fonction dit ce qu'elle fait : à côté de son nom à l'ordinateur ; au téléphone,
 *  sur sa propre rangée, toute la largeur (la colonne est trop étroite). Elle y était cachée, et trois lignes de
 *  factures se confondaient (constat S1 de la console). */
export function TableauFormules({ formules, tableaux }: {
  formules: Pick<ContenuSite["formules"][number], "code" | "nom">[];
  tableaux: { code: string; titre: string; lignes: LigneComparatif[] }[];
}) {
  return (
    <div className="sp-defile">
      <table className="sp-tableau">
        <thead>
          <tr><th scope="col"><span className="sp-masque">Fonction</span></th>{formules.map((f) => <th key={f.code} scope="col">{f.nom}</th>)}</tr>
        </thead>
        {tableaux.map((g) => (
          <tbody key={g.code}>
            <tr className="sp-tableau-groupe"><th scope="colgroup" colSpan={formules.length + 1}>{g.titre}</th></tr>
            {g.lignes.map((l) => (
              <Fragment key={l.code}>
                <tr data-aide={l.description ? "" : undefined}>
                  <th scope="row">{typographie(l.libelle)}{l.description ? <span className="sp-tableau-aide">{typographie(l.description)}</span> : null}</th>
                  {formules.map((f) => (
                    <td key={f.code}>{l.formules[f.code]
                      ? <span className="sp-oui"><Coche /><span className="sp-masque">Incluse</span></span>
                      : <span className="sp-non"><span aria-hidden="true">—</span><span className="sp-masque">Non incluse</span></span>}</td>
                  ))}
                </tr>
                {l.description ? <tr className="sp-tableau-aide-rang"><td colSpan={formules.length + 1}>{typographie(l.description)}</td></tr> : null}
              </Fragment>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
