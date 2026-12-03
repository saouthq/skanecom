"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

/* ============================================================================
   LA SAISIE EN SÉRIE d'une caractéristique (page …/caracteristiques/completer)
   — une ligne par produit, une case chacun. Entrée passe à la case suivante
   (la dernière envoie) ; le compte de ce qui est rempli et « Enregistrer »
   restent au bas de l'écran. Un formulaire HTML ordinaire : la base nettoie
   chaque valeur (unité retirée, virgule décimale), comme sur la fiche.
   « Sans objet » (revue de Luna, C11) : un coffret d'embouts n'a pas de
   puissance ; coché, le produit sort de la liste pour cette caractéristique.
   ========================================================================== */

type Produit = { id: string; nom: string; reference: string | null; rayon: string | null; vignette: ReactNode; lien: string };

export function SaisieSerie({ action, attribut, valeurs, produits, plus }: {
  action: string;
  attribut: { id: string; label: string; unite: string | null; type: "texte" | "nombre" };
  /** Les valeurs les plus fréquentes, proposées à la frappe. */
  valeurs: string[];
  produits: Produit[];
  /** Les produits au-delà de cette page. */
  plus: number;
}) {
  const id = useId();
  const [remplis, setRemplis] = useState(0);
  const suivant = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== "Enter") return;
    const prochain = document.getElementById(`${id}-${i + 1}`);
    if (prochain) {
      e.preventDefault();
      (prochain as HTMLInputElement).focus();
    }
  };
  return (
    <form method="post" action={action} className="carte ss-form"
          onInput={(e) => {
            const f = e.currentTarget;
            setRemplis([...f.querySelectorAll<HTMLInputElement>("input[name^='v_']")].filter((x) => x.value.trim() && !x.disabled).length
              + f.querySelectorAll("input[name^='so_']:checked").length);
          }}
          onChange={(e) => {
            // « Sans objet » coché : la case de valeur s'éteint (rien à y écrire).
            const c = e.target as unknown as HTMLInputElement;
            if (!c.name?.startsWith("so_")) return;
            const v = c.form?.elements.namedItem(`v_${c.name.slice(3)}`) as HTMLInputElement | null;
            if (v) { v.disabled = c.checked; if (c.checked) v.value = ""; }
          }}>
      <input type="hidden" name="action" value="completer" />
      <input type="hidden" name="id" value={attribut.id} />
      {attribut.type === "texte" && valeurs.length ? (
        <datalist id={`${id}-valeurs`}>{valeurs.map((v) => <option key={v} value={v} />)}</datalist>
      ) : null}
      <ol className="ss-liste">
        {produits.map((p, i) => (
          <li key={p.id} className="ss-ligne">
            <span className="ss-vignette" aria-hidden="true">{p.vignette}</span>
            <span className="ss-produit">
              <a href={p.lien} target="_blank" rel="noopener">{p.nom}</a>
              <span className="discret">{[p.reference, p.rayon].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="ft-unite ss-case" style={{ ["--ft-unite" as string]: `${attribut.unite?.length ?? 0}ch` }}>
              <input id={`${id}-${i}`} className="entree" name={`v_${p.id}`} aria-label={`${attribut.label} : ${p.nom}`}
                     inputMode={attribut.type === "nombre" ? "decimal" : undefined} autoComplete="off"
                     list={attribut.type === "texte" && valeurs.length ? `${id}-valeurs` : undefined}
                     placeholder={attribut.type === "nombre" ? "ex. 18" : valeurs[0] ? `ex. ${valeurs[0]}` : ""}
                     onKeyDown={(e) => suivant(e, i)} />
              {attribut.unite ? <span>{attribut.unite}</span> : null}
            </span>
            <label className="ss-sans-objet" title={`${p.nom} n'a pas de « ${attribut.label} »`}>
              <input type="checkbox" name={`so_${p.id}`} value="1" /> Sans objet
            </label>
          </li>
        ))}
      </ol>
      <div className="ss-bas">
        <p className="discret" aria-live="polite">
          {remplis ? `${remplis} produit${remplis > 1 ? "s" : ""} à enregistrer` : "Rien de tapé pour l'instant"}
          {plus ? ` · ${plus} autre${plus > 1 ? "s" : ""} produit${plus > 1 ? "s" : ""} après celles-ci` : ""}
        </p>
        <button type="submit" className="btn btn-primaire" disabled={!remplis}>
          Enregistrer{remplis ? ` (${remplis})` : ""}
        </button>
      </div>
    </form>
  );
}
