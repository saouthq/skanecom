"use client";

import { useId, useRef, useState } from "react";
import { Icone } from "./Icone";

/* ============================================================================
   JOINDRE UN FICHIER À UN MESSAGE DE TICKET : une capture d'écran, un tableur,
   un PDF (lib/assistance-serveur.ts vérifie ce qu'il contient) — un vrai bouton (le
   champ de fichier du navigateur est caché, mais reste celui qui part avec le
   formulaire), le nom du fichier choisi à côté, et de quoi le retirer. Sans
   JavaScript, le bouton ouvre quand même le choix du fichier.
   ========================================================================== */

export function ChampCapture({ id, name = "capture", libelle = "Joindre un fichier" }: { id?: string; name?: string; libelle?: string }) {
  const auto = useId();
  const cle = id ?? auto;
  const champ = useRef<HTMLInputElement>(null);
  const [nom, setNom] = useState<string | null>(null);
  return (
    <span className="tk-joindre" data-choisi={nom ? "" : undefined}>
      <input ref={champ} id={cle} name={name} type="file" accept="image/jpeg,image/png,image/webp,.csv,.xlsx,.pdf" title="Une image, un tableur (CSV, Excel .xlsx) ou un PDF, 10 Mo au plus" className="tk-joindre-champ"
             onChange={(e) => setNom(e.target.files?.[0]?.name ?? null)} />
      <label htmlFor={cle} className="btn btn-second btn-petit"><Icone nom="fichier" taille={14} /> {nom ? "Changer le fichier" : libelle}</label>
      {nom ? (
        <span className="tk-joindre-nom">
          <span title={nom}>{nom}</span>
          <button type="button" className="btn-icone" aria-label={`Retirer le fichier ${nom}`}
                  onClick={() => { if (champ.current) champ.current.value = ""; setNom(null); }}>
            <Icone nom="croix" taille={13} />
          </button>
        </span>
      ) : null}
    </span>
  );
}
