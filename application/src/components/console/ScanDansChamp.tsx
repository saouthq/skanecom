"use client";

import { ScanCode } from "./ScanCode";

/** Un bouton « Scanner » à côté d'un champ de recherche envoyé au serveur : le code lu se pose dans
 *  le champ (par son id) et le formulaire part — la page trouve l'article du code (lib/gestion/codes.ts). */
export function ScanDansChamp({ cible, libelle = "Scanner" }: { cible: string; libelle?: string }) {
  return (
    <ScanCode libelle={libelle} onCode={(code) => {
      const champ = document.getElementById(cible) as HTMLInputElement | null;
      if (!champ) return;
      champ.value = code;
      champ.form?.requestSubmit();
    }} />
  );
}
