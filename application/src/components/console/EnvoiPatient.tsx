"use client";

import { useEffect, useRef, useState } from "react";
import { Icone, type NomIcone } from "./Icone";

/* Le bouton d'un formulaire dont la réponse prend du temps (une vingtaine de
   propositions de l'IA : une demi-minute) : envoyé, il le dit et ne se
   renvoie pas d'un second clic. Sans JavaScript, le formulaire part tel quel. */
export function EnvoiPatient({ libelle, attente, icone, classe = "btn btn-second btn-petit" }: {
  libelle: string;
  attente: string;
  icone?: NomIcone;
  classe?: string;
}) {
  const bouton = useRef<HTMLButtonElement>(null);
  const [envoye, setEnvoye] = useState(false);
  useEffect(() => {
    const formulaire = bouton.current?.form;
    if (!formulaire) return;
    const envoi = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      setEnvoye(true);
    };
    formulaire.addEventListener("submit", envoi);
    return () => formulaire.removeEventListener("submit", envoi);
  }, []);
  return (
    <button ref={bouton} type="submit" className={classe} aria-disabled={envoye || undefined} aria-busy={envoye || undefined}
            onClick={(e) => { if (envoye) e.preventDefault(); }}>
      {icone ? <Icone nom={icone} taille={14} /> : null} {envoye ? attente : libelle}
    </button>
  );
}
