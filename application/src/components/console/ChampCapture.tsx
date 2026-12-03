"use client";

import { useId, useRef, useState } from "react";
import { Icone } from "./Icone";

/* ============================================================================
   JOINDRE UNE CAPTURE D'ÉCRAN À UN MESSAGE DE TICKET — un vrai bouton (le
   champ de fichier du navigateur est caché, mais reste celui qui part avec le
   formulaire), le nom du fichier choisi à côté, et de quoi le retirer. Sans
   JavaScript, le bouton ouvre quand même le choix du fichier.
   ========================================================================== */

export function ChampCapture({ id, name = "capture", libelle = "Joindre une capture" }: { id?: string; name?: string; libelle?: string }) {
  const auto = useId();
  const cle = id ?? auto;
  const champ = useRef<HTMLInputElement>(null);
  const [nom, setNom] = useState<string | null>(null);
  return (
    <span className="tk-joindre" data-choisi={nom ? "" : undefined}>
      <input ref={champ} id={cle} name={name} type="file" accept="image/jpeg,image/png,image/webp" className="tk-joindre-champ"
             onChange={(e) => setNom(e.target.files?.[0]?.name ?? null)} />
      <label htmlFor={cle} className="btn btn-second btn-petit"><Icone nom="photo" taille={14} /> {nom ? "Changer la capture" : libelle}</label>
      {nom ? (
        <span className="tk-joindre-nom">
          <span title={nom}>{nom}</span>
          <button type="button" className="btn-icone" aria-label={`Retirer la capture ${nom}`}
                  onClick={() => { if (champ.current) champ.current.value = ""; setNom(null); }}>
            <Icone nom="croix" taille={13} />
          </button>
        </span>
      ) : null}
    </span>
  );
}
