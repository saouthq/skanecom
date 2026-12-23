"use client";

import { useEffect, useState } from "react";
import { collage } from "@/lib/gestion/grille";

/* ============================================================================
   LA GRILLE AU CLAVIER — comme dans un tableur : Entrée et les flèches vont à
   la ligne d'en dessous (Entrée n'envoie pas tout le formulaire), et une
   colonne copiée d'Excel se colle d'un coup, une valeur par ligne. Le pied
   dit combien de cases ont changé. Sans script, les cases et le bouton
   suffisent.
   ========================================================================== */

type Case = HTMLInputElement | HTMLSelectElement;
const estCase = (e: EventTarget | null): e is Case => (e instanceof HTMLInputElement || e instanceof HTMLSelectElement) && e.dataset.col !== undefined;
const changee = (c: Case) => (c instanceof HTMLSelectElement ? [...c.options].some((o) => o.selected !== o.defaultSelected) : c.value !== c.defaultValue);

/** Écrit dans une case comme si on l'avait tapé : React et la garde des modifications l'entendent. */
function ecris(c: Case, valeur: string) {
  if (c instanceof HTMLSelectElement) {
    const o = [...c.options].find((x) => x.value === valeur.replace(/\s*%$/, ""));
    if (!o) return;
    c.value = o.value;
  } else c.value = valeur;
  c.dispatchEvent(new Event("input", { bubbles: true }));
}

export function GrilleSaisie({ formulaire }: { formulaire: string }) {
  const [changees, setChangees] = useState(0);
  useEffect(() => {
    const f = document.getElementById(formulaire) as HTMLFormElement | null;
    if (!f) return;
    const cases = () => [...f.querySelectorAll<Case>("[data-col]")];
    const compte = () => {
      let n = 0;
      for (const c of cases()) { const oui = changee(c); c.toggleAttribute("data-change", oui); if (oui) n++; }
      setChangees(n);
    };
    /** La case de la même colonne, `pas` lignes plus loin (une TVA ne paraît que sur la première ligne d'un article). */
    const voisine = (c: Case, pas: number) => {
      const colonne = cases().filter((x) => x.dataset.col === c.dataset.col);
      return colonne[colonne.indexOf(c) + pas];
    };
    const touche = (e: KeyboardEvent) => {
      const c = e.target;
      if (!estCase(c) || e.ctrlKey || e.metaKey || e.altKey) return;
      const pas = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : c instanceof HTMLSelectElement ? 0 : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!pas) return;
      e.preventDefault();
      const v = voisine(c, pas);
      v?.focus();
      if (v instanceof HTMLInputElement) v.select();
    };
    const colle = (e: ClipboardEvent) => {
      const c = e.target;
      const bloc = estCase(c) ? collage(e.clipboardData?.getData("text/plain") ?? "") : null;
      if (!estCase(c) || !bloc) return;
      e.preventDefault();
      const colonnes = [...new Set(cases().map((x) => x.dataset.col!))];
      const depart = colonnes.indexOf(c.dataset.col!);
      const rang = Number(c.dataset.rang);
      bloc.forEach((ligne, i) => ligne.forEach((valeur, j) => {
        const x = f.querySelector<Case>(`[data-col="${colonnes[depart + j]}"][data-rang="${rang + i}"]`);
        if (x) ecris(x, valeur);
      }));
    };
    const remis = () => window.setTimeout(compte, 0);
    compte();
    f.addEventListener("input", compte);
    f.addEventListener("change", compte);
    f.addEventListener("reset", remis);
    f.addEventListener("keydown", touche);
    f.addEventListener("paste", colle);
    return () => {
      f.removeEventListener("input", compte);
      f.removeEventListener("change", compte);
      f.removeEventListener("reset", remis);
      f.removeEventListener("keydown", touche);
      f.removeEventListener("paste", colle);
    };
  });
  return (
    <span className="gr-compte" aria-live="polite">
      {changees ? <b>{changees} case{changees > 1 ? "s" : ""} changée{changees > 1 ? "s" : ""}</b> : <span className="aide">Entrée passe à la ligne d&apos;en dessous ; une colonne copiée d&apos;Excel se colle d&apos;un coup.</span>}
    </span>
  );
}
