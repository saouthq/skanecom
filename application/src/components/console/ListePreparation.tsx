"use client";

import { useMemo, useState } from "react";
import { articleDuCode } from "./CodesBarres";
import { phraseCodeLu } from "@/lib/gestion/inventaire";
import { ScanCode, type Lecture } from "./ScanCode";

/* ============================================================================
   LA LISTE DE PRÉPARATION — une ligne par article à sortir des étagères. On
   coche à la main, ou l'on scanne chaque pièce prise (caméra ou douchette) :
   « 2 / 3 », puis la ligne se coche d'elle-même.
   ========================================================================== */

export type ArticleAPreparer = { cle: string; produit: string; declinaison: string | null; reference: string | null; quantite: number; colis: string[]; code: string | null;
  /** Dans quel lieu prendre ces pièces ; null à un seul lieu. */
  ouPrendre?: string | null };

export function ListePreparation({ articles, base }: { articles: ArticleAPreparer[];
  /** Une adresse du backoffice de la boutique : un code lu en trop s'y demande. */
  base: string }) {
  const [pris, setPris] = useState<Record<string, number>>({});
  const [, setLu] = useState<string | null>(null);
  const parCode = useMemo(() => {
    const m = new Map<string, ArticleAPreparer>();
    for (const a of articles) {
      if (a.reference) m.set(a.reference.toUpperCase(), a);
      if (a.code) m.set(a.code.toUpperCase(), a);
    }
    return m;
  }, [articles]);
  const scanne = (code: string): Lecture => {
    const a = parCode.get(code.toUpperCase());
    if (!a) {
      const suite = articleDuCode(base, code).then((x) => phraseCodeLu(code, x && { ...x, rayon: null }, "pas dans ces colis"));
      return { ok: false, texte: `« ${code} » : pas dans ces colis.`, suite };
    }
    const deja = pris[a.cle] ?? 0;
    if (deja >= a.quantite) { const texte = `${a.produit} : déjà ${a.quantite} / ${a.quantite}, une pièce de trop.`; setLu(texte); return { ok: false, texte }; }
    const n = deja + 1;
    setPris((p) => ({ ...p, [a.cle]: n }));
    const texte = n >= a.quantite ? `${a.produit} : ${n} / ${a.quantite}, complet.` : `${a.produit} : ${n} / ${a.quantite}`;
    setLu(texte);
    return { ok: true, texte };
  };
  const faits = articles.filter((a) => (pris[a.cle] ?? 0) >= a.quantite).length;

  return (
    <>
      <div className="bdx-liste-scan bdx-ecran">
        <ScanCode onCode={scanne} continu libelle="Scanner les pièces" />
        <span className="discret" aria-live="polite">{faits} / {articles.length} article{articles.length > 1 ? "s" : ""} prêt{articles.length > 1 ? "s" : ""}</span>
      </div>
      <ul className="bdx-liste-lignes" role="list">
        {articles.map((a) => {
          const n = pris[a.cle] ?? 0;
          return (
            <li key={a.cle}>
              <label>
                <input type="checkbox" checked={n >= a.quantite}
                       onChange={(e) => setPris((p) => ({ ...p, [a.cle]: e.target.checked ? a.quantite : 0 }))} />
                <b className="bdx-liste-qte tabular-nums">{a.quantite} ×</b>
                <span className="bdx-liste-quoi">
                  {a.produit}{a.declinaison ? ` — ${a.declinaison}` : ""}
                  {a.reference ? <span className="bdx-ref"> {a.reference}</span> : null}
                  {a.ouPrendre ? <span className="bdx-liste-lieu">À prendre : {a.ouPrendre}</span> : null}
                  <span className="discret bdx-liste-colis">
                    pour {a.colis.join(", ")}
                    {n > 0 && n < a.quantite ? <b className="bdx-liste-pris"> · {n} / {a.quantite} pris</b> : null}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </>
  );
}
