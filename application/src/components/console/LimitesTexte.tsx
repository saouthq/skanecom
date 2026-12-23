"use client";

import { useEffect } from "react";

/* Un texte trop long se coupait sans un mot : le navigateur arrête la saisie
   à la limite du champ (maxLength), et ce qu'on colle au-delà disparaît (alpha,
   23/12 : un fichier collé dans un ticket, coupé à 4 000 signes, cru envoyé en
   entier). Ici, pour toutes les zones de texte de la console et du
   backoffice : ce qui n'est pas entré se dit sous le champ, et la limite se
   montre quand on s'en approche. Une seule écoute pour la page. */
const nombre = (n: number) => n.toLocaleString("fr-FR");

export function LimitesTexte() {
  useEffect(() => {
    const note = (t: HTMLTextAreaElement, texte: string, perdu = false) => {
      let n = t.nextElementSibling as HTMLElement | null;
      if (!n?.matches("[data-limite]")) {
        if (!texte) return;
        n = document.createElement("span");
        n.dataset.limite = "";
        n.setAttribute("role", "status");
        t.after(n);
      }
      if (!texte) return n.remove();
      n.className = perdu ? "aide limite-texte limite-perdue" : "aide limite-texte";
      n.textContent = texte;
    };
    const zone = (e: Event) => (e.target instanceof HTMLTextAreaElement && e.target.maxLength > 0 ? e.target : null);
    const colle = (e: ClipboardEvent) => {
      const t = zone(e);
      const entrant = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n/g, "\n");
      if (!t || !entrant) return;
      const perdus = t.value.length - (t.selectionEnd - t.selectionStart) + entrant.length - t.maxLength;
      if (perdus <= 0) return;
      // Après l'écoute de la saisie que le collage déclenche, qui redirait seulement la limite.
      setTimeout(() => note(t, `Votre texte est trop long : ses ${nombre(perdus)} derniers signes n'ont pas été collés (${nombre(t.maxLength)} au plus ici).`, true));
    };
    const saisie = (e: Event) => {
      const t = zone(e);
      if (!t) return;
      const reste = t.maxLength - t.value.length;
      note(t, reste <= Math.max(20, t.maxLength * 0.05) ? (reste ? `Encore ${nombre(reste)} signe${reste > 1 ? "s" : ""}.` : `La limite est atteinte : ${nombre(t.maxLength)} signes.`) : "");
    };
    document.addEventListener("paste", colle);
    document.addEventListener("input", saisie);
    return () => {
      document.removeEventListener("paste", colle);
      document.removeEventListener("input", saisie);
    };
  }, []);
  return null;
}
