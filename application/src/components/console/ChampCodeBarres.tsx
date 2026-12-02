"use client";

import { useRef } from "react";
import { ScanCode } from "./ScanCode";

/* Le code-barres d'une déclinaison, sur sa fiche : on le tape, une douchette le
   tape pour soi, ou la caméra le lit. Lu par la caméra, il s'enregistre aussitôt :
   au téléphone, on scanne l'étiquette et c'est fait. */
export function ChampCodeBarres({ id, defaut = "", envoyer = true, aide }: {
  id: string;
  defaut?: string;
  /** Lu par la caméra, le code s'enregistre aussitôt (la fiche). Faux : il attend l'envoi du formulaire (une création). */
  envoyer?: boolean;
  aide?: string;
}) {
  const champ = useRef<HTMLInputElement>(null);
  const lu = (code: string) => {
    const c = champ.current;
    if (!c) return;
    c.value = code;
    if (envoyer) c.form?.requestSubmit();
  };
  return (
    <div className="champ var-code">
      <label htmlFor={id} title="Le code-barres du fabricant (EAN), lu par la caméra ou une douchette">Code-barres</label>
      <div className="var-code-ligne">
        <input ref={champ} id={id} name="code_barres" inputMode="numeric" maxLength={40} autoComplete="off"
               placeholder="Tapez le code" defaultValue={defaut} />
        <ScanCode libelle="Scanner" onCode={lu} />
      </div>
      {aide ? <p className="aide">{aide}</p> : null}
    </div>
  );
}
