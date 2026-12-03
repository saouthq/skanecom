"use client";

import { useEffect } from "react";

/* Toute rangée d'onglets qui défile (.onglets : les pages d'une boutique,
   les étapes des commandes…) estompe le bord derrière lequel il en reste
   (data-suite) : au téléphone, on devine qu'il y en a d'autres à faire
   glisser. Une seule écoute pour la page ; les rangées qu'une navigation
   apporte sont reprises au passage (MutationObserver). L'onglet de la page
   (aria-current) est ramené en vue une fois, s'il était derrière le bord.
   À la souris, la molette fait glisser la rangée tant qu'il en reste à voir
   (puis la page reprend) : sans pavé tactile, les derniers restaient hors
   d'atteinte.
   Revue de Luna n° 2 : les autres rangées qui défilent au téléphone (les
   actions du catalogue « Arrivag… », les onglets d'une fiche, les rayons…)
   n'avaient pas ce bord estompé ; elles l'ont (RANGEES, console.css). */
const RANGEES = ".onglets, .fo-onglets, .cat-actions-sec, .cat-rayons, .bcf-origines";

export function BordsOnglets() {
  useEffect(() => {
    let image = 0;
    const ecoutees = new WeakSet<HTMLElement>();
    const roue = (e: WheelEvent) => {
      const nav = e.currentTarget as HTMLElement;
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const fin = nav.scrollWidth - nav.clientWidth;
      if (fin <= 0) return;
      const vers = Math.min(fin, Math.max(0, nav.scrollLeft + e.deltaY));
      if (vers === nav.scrollLeft) return;
      e.preventDefault();
      nav.scrollLeft = vers;
    };
    const marque = () => {
      cancelAnimationFrame(image);
      image = requestAnimationFrame(() => {
        for (const nav of document.querySelectorAll<HTMLElement>(RANGEES)) {
          if (!ecoutees.has(nav)) { ecoutees.add(nav); nav.addEventListener("wheel", roue, { passive: false }); }
          const actif = nav.querySelector<HTMLElement>('[aria-current="page"]');
          const cle = actif?.getAttribute("href") ?? "";
          if (actif && nav.dataset.centre !== cle && nav.scrollWidth > nav.clientWidth) {
            nav.dataset.centre = cle;
            const debut = actif.offsetLeft - nav.offsetLeft;
            if (debut < nav.scrollLeft || debut + actif.offsetWidth > nav.scrollLeft + nav.clientWidth) {
              nav.scrollLeft = Math.max(0, debut - (nav.clientWidth - actif.offsetWidth) / 2);
            }
          }
          const fin = nav.scrollWidth - nav.clientWidth;
          // En arabe (RTL), scrollLeft va de 0 à −fin : le début est à droite.
          const rtl = getComputedStyle(nav).direction === "rtl";
          const pos = rtl ? fin + nav.scrollLeft : nav.scrollLeft;
          const gauche = fin > 0 && pos > 4;
          const droite = fin > 0 && pos < fin - 4;
          const suite = gauche && droite ? "deux" : gauche ? "gauche" : droite ? "droite" : "";
          if (nav.dataset.suite !== suite) nav.dataset.suite = suite;
        }
      });
    };
    marque();
    const defile = (e: Event) => { if (e.target instanceof HTMLElement && e.target.matches(RANGEES)) marque(); };
    document.addEventListener("scroll", defile, { capture: true, passive: true });
    window.addEventListener("resize", marque);
    const observe = new MutationObserver(marque);
    observe.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(image);
      document.removeEventListener("scroll", defile, { capture: true });
      window.removeEventListener("resize", marque);
      observe.disconnect();
    };
  }, []);
  return null;
}
