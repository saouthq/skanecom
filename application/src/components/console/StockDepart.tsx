"use client";

import { useEffect, useRef, useState } from "react";
import { combinaisons } from "@/lib/gestion/catalogue";
import { compteVersions, groupesDeStock } from "@/lib/gestion/mots";
import { quantiteIllisible, saisieQuantite } from "@/lib/gestion/quantite";
import { valeursSaisies } from "@/lib/gestion/valeurs";

/* ============================================================================
   LE STOCK DE DÉPART D'UN ARTICLE NEUF — un petit tableau « S _ M _ L _ »,
   sous les tailles et les couleurs qu'on vient de choisir. Une boutique n'a
   presque jamais le même nombre dans chaque taille ; « Le même partout »
   remplit tout d'un chiffre, et chaque case se corrige ensuite.

   Le tableau relit le formulaire à chaque geste, comme la route de création :
   les cases portent les valeurs (`stock:S|Noir`), la route les retrouve.
   Sans taille ni couleur (ou sans JavaScript) : une seule case, `stock`.
   ========================================================================== */

type Axe = { label: string; valeurs: string[] };

function lit(form: HTMLFormElement): Axe[] {
  const f = new FormData(form);
  return [0, 1, 2]
    .map((i) => ({ label: String(f.get(`axe_nom_${i}`) ?? "").trim(), valeurs: valeursSaisies(String(f.get(`axe_valeurs_${i}`) ?? "")) }))
    .filter((a) => a.valeurs.length > 0);
}

export function StockDepart({ defauts = {}, defaut = "" }: {
  /** Ce qui était saisi (retour après une erreur, sans script) : { "S|Noir": "2" }. */
  defauts?: Record<string, string>;
  defaut?: string;
}) {
  const racine = useRef<HTMLFieldSetElement>(null);
  const [axes, setAxes] = useState<Axe[]>([]);
  const [stocks, setStocks] = useState<Record<string, string>>(defauts);
  const [partout, setPartout] = useState(defaut);

  useEffect(() => {
    const form = racine.current?.closest("form");
    if (!form) return;
    // Seulement quand les tailles ou les couleurs changent : taper un chiffre ne redessine pas le tableau.
    const relit = () => setAxes((avant) => {
      const apres = lit(form);
      return JSON.stringify(avant) === JSON.stringify(apres) ? avant : apres;
    });
    const id = requestAnimationFrame(relit);
    form.addEventListener("input", relit);
    return () => { cancelAnimationFrame(id); form.removeEventListener("input", relit); };
  }, []);

  const labels = axes.map((a) => a.label);
  const combis = axes.length ? combinaisons(axes.map((a, i) => ({ cle: String(i), valeurs: a.valeurs }))) : [];
  const trop = combis.length > 100;
  const pieces = trop ? [] : combis.map((c) => { const valeurs = axes.map((_, i) => c[String(i)]); return { cle: valeurs.join("|"), valeurs }; });
  // Une case jamais touchée suit « le même partout ».
  const valeur = (cle: string) => stocks[cle] ?? partout;
  const total = pieces.reduce((n, p) => n + Number(valeur(p.cle) || 0), 0);

  return (
    <fieldset className="choix st" ref={racine}>
      <legend>Combien en avez-vous ?</legend>
      {pieces.length === 0 ? (
        <>
          <div className="st-seul">
            <label htmlFor="stock" className="sr-only">Nombre de pièces en stock</label>
            <input id="stock" name="stock" inputMode="numeric" pattern="[0-9]*" title="Un nombre entier de pièces : zéro ou plus, en chiffres." maxLength={5}
                   aria-invalid={quantiteIllisible(partout) || undefined} value={partout} placeholder="0" onChange={(e) => setPartout(saisieQuantite(e.target.value))} />
            <span>pièce{Number(partout) > 1 ? "s" : ""}</span>
          </div>
          {trop ? <p className="message message-attention">{combis.length} versions, c&apos;est trop : 100 au plus. Retirez des valeurs.</p> : null}
        </>
      ) : (
        <>
          <div className="st-partout">
            <label htmlFor="stock">Le même partout</label>
            <input id="stock" name="stock" inputMode="numeric" pattern="[0-9]*" title="Un nombre entier de pièces : zéro ou plus, en chiffres." maxLength={5}
                   aria-invalid={quantiteIllisible(partout) || undefined} value={partout} placeholder="0"
                   onChange={(e) => { setPartout(saisieQuantite(e.target.value)); setStocks({}); }} />
          </div>
          <div className="st-groupes">
            {groupesDeStock(labels, pieces).map((g) => (
              <div key={g.titre ?? ""} className="st-groupe" role="group" aria-label={g.titre ?? undefined}>
                {g.titre ? <p className="st-titre">{g.titre}</p> : null}
                <div className="st-cases">
                  {g.cases.map((c) => (
                    <label key={c.cle} className="st-case">
                      <span>{c.libelle}</span>
                      <input name={`stock:${c.cle}`} inputMode="numeric" pattern="[0-9]*" title="Un nombre entier de pièces : zéro ou plus, en chiffres." maxLength={5} autoComplete="off"
                             aria-invalid={quantiteIllisible(valeur(c.cle)) || undefined}
                             aria-label={`Pièces en stock : ${[g.titre, c.libelle].filter(Boolean).join(" ")}`}
                             placeholder="0" value={valeur(c.cle)}
                             onFocus={(e) => e.currentTarget.select()}
                             onChange={(e) => { const t = saisieQuantite(e.target.value); setStocks((s) => ({ ...s, [c.cle]: t })); }} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="aide" aria-live="polite">{compteVersions(labels, pieces.length)}, {total} pièce{total > 1 ? "s" : ""} en tout.</p>
        </>
      )}
    </fieldset>
  );
}
