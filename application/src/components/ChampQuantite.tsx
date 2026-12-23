"use client";

import { lisQuantite, saisieQuantite, type QuantiteLue } from "@/lib/quantite";
import { t } from "@/lib/i18n";
import { useState, type KeyboardEvent } from "react";

/* ============================================================================
   LA QUANTITÉ, TAPÉE — entre « − » et « + », un vrai champ : 500 vis à
   l'unité (par 20 au moins) ne se comptent pas à coups de « + ». On tape le
   nombre ; il est borné (le minimum de la déclinaison, le stock) quand on
   quitte le champ ou qu'on valide par Entrée. Les flèches haut et bas
   l'avancent d'un, comme les boutons. Un champ vidé ou illisible revient à
   la quantité d'avant ; « 2,5 », « 0 » ou plus que ce qui reste donnent le
   nombre qu'on peut commander, et la page le dit (NoteQuantite).
   ========================================================================== */

function phrase({ quantite, note }: QuantiteLue): string | null {
  switch (note) {
    case "entier": return t.quantite.entier(quantite);
    case "minimum": return t.quantite.minimum(quantite);
    case "maximum": return t.quantite.maximum(quantite);
    default: return null;
  }
}

/** Ce que le champ a compris, dit sous lui (et par le lecteur d'écran). */
export function NoteQuantite({ note }: { note: string | null }) {
  return <p className="qte-note" role="status">{note}</p>;
}

export function ChampQuantite({
  valeur,
  minimum = 1,
  maximum,
  onChange,
  onNote,
  libelle,
  className,
  disabled = false,
}: {
  valeur: number;
  minimum?: number;
  /** Le stock (ou rien : le panier ne le connaît pas, la commande vérifie). */
  maximum?: number;
  onChange: (quantite: number) => void;
  /** Ce qu'il faut dire du nombre tapé (`null` : rien) : à rendre par NoteQuantite, sous le champ. */
  onNote?: (note: string | null) => void;
  libelle: string;
  className?: string;
  /** Rien d'achetable (une déclinaison épuisée) : le chiffre se grise, comme « − » et « + ». */
  disabled?: boolean;
}) {
  // Le texte en cours de frappe ; `null` = le champ montre la valeur.
  const [texte, setTexte] = useState<string | null>(null);
  const borne = (n: number) => Math.max(minimum, maximum === undefined ? n : Math.min(n, Math.max(minimum, maximum)));

  const valide = () => {
    if (texte === null) return;
    const lue = lisQuantite(texte, minimum, maximum);
    setTexte(null);
    if (lue && lue.quantite !== valeur) onChange(lue.quantite);
    onNote?.(lue ? phrase(lue) : null);
  };

  const touche = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      valide();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const n = borne(valeur + (e.key === "ArrowUp" ? 1 : -1));
      setTexte(null);
      if (n !== valeur) onChange(n);
      onNote?.(null);
    } else if (e.key === "Escape" && texte !== null) {
      setTexte(null);
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      enterKeyHint="done"
      className={className ?? "qte-saisie"}
      aria-label={libelle}
      disabled={disabled}
      value={texte ?? String(valeur)}
      onChange={(e) => setTexte(saisieQuantite(e.target.value))}
      onFocus={(e) => e.target.select()}
      onBlur={valide}
      onKeyDown={touche}
    />
  );
}
