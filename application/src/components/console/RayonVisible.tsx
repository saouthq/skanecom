"use client";

import { useEffect } from "react";

/* Au téléphone, la rangée des rayons défile : après un choix, la page revient
   avec la rangée au début, et le rayon choisi pouvait rester caché à droite.
   On l'amène dans le champ, sans bouger la page. */
export function RayonVisible() {
  useEffect(() => {
    for (const rangee of document.querySelectorAll<HTMLElement>(".cat-rayons")) {
      const actif = rangee.querySelector<HTMLElement>("a[aria-current]");
      if (!actif || rangee.scrollWidth <= rangee.clientWidth) continue;
      rangee.scrollLeft = Math.max(0, actif.offsetLeft - rangee.offsetLeft - (rangee.clientWidth - actif.offsetWidth) / 2);
    }
  }, []);
  return null;
}
