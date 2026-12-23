"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { HAUTEURS, placeDeLaBulle, type Gene } from "@/lib/place-bulle";

const BULLE = ".whatsapp-flottant";
const A_TOUCHER = 'button, input, select, textarea, label, summary, [role="button"], a[href]';
/** Un lien plus haut que ça est une photo ou une carte entière : la bulle posée dans son coin ne l'empêche pas. */
const HAUT_D_UNE_PHOTO = 120;

/** Le texte écrit là, pas seulement la boîte de son paragraphe (vide à droite). */
function texteSous(e: Element, zone: DOMRect): boolean {
  for (const n of e.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (b.left < zone.right && b.right > zone.left && b.top < zone.bottom && b.bottom > zone.top) return true;
  }
  return false;
}

/** Ce que la bulle cacherait dans cette zone : neuf points suffisent, elle est plus petite qu'un bouton. */
function geneDe(zone: DOMRect): Gene {
  let texte = false;
  for (const fx of [0.05, 0.5, 0.95]) for (const fy of [0.05, 0.5, 0.95]) {
    const e = document.elementsFromPoint(zone.left + zone.width * fx, zone.top + zone.height * fy).find((x) => !x.closest(BULLE));
    if (!e) continue;
    const geste = e.closest(A_TOUCHER);
    if (geste && !(geste.matches("a") && geste.getBoundingClientRect().height > HAUT_D_UNE_PHOTO)) return "geste";
    texte ||= texteSous(e, zone);
  }
  return texte ? "texte" : "rien";
}

/** Le bouton WhatsApp ne cache rien d'utile. Au téléphone, il se retire quand on descend la page (on parcourt) et
 *  revient dès qu'on remonte, en haut et en bas (au pied) : `data-defile="bas"` sur la racine. Et partout, une fois la
 *  page posée, il prend la première place libre au-dessus de son coin (lib/place-bulle.ts) : `--bulle-monte`, ou
 *  `data-gene` s'il n'y en a aucune. Le style fait le reste (contenus.css). */
export function RetraitAuDefilement() {
  const chemin = usePathname();
  useEffect(() => {
    const racine = document.documentElement;
    let avant = scrollY;
    let attente = 0;
    let pose: ReturnType<typeof setTimeout> | undefined;

    const placer = () => {
      const bulle = document.querySelector<HTMLElement>(BULLE);
      // Sous le doigt, la souris ou au clavier, elle ne bouge pas.
      if (!bulle || bulle.matches(":hover, :focus-visible")) return;
      const { left, width, height } = bulle.getBoundingClientRect();
      if (!width) return;
      const bas = innerHeight - parseFloat(getComputedStyle(bulle).insetBlockEnd);
      const place = placeDeLaBulle(HAUTEURS.map((h) => geneDe(new DOMRect(left - 4, bas - height - h - 4, width + 8, height + 8))));
      bulle.style.setProperty("--bulle-monte", `${place ?? 0}px`);
      bulle.toggleAttribute("data-gene", place === null);
    };
    const bientot = (ms: number) => { clearTimeout(pose); pose = setTimeout(placer, ms); };

    const lire = () => {
      attente = 0;
      const y = scrollY;
      const enBas = y + innerHeight >= racine.scrollHeight - 160;
      if (y < 200 || enBas || y < avant - 8) delete racine.dataset.defile;
      else if (y > avant + 8) racine.dataset.defile = "bas";
      if (Math.abs(y - avant) > 8) avant = y;
    };
    const surDefilement = () => { if (!attente) attente = requestAnimationFrame(lire); bientot(160); };
    const surGeste = () => bientot(400);
    addEventListener("scroll", surDefilement, { passive: true });
    addEventListener("resize", surGeste);
    addEventListener("click", surGeste);
    // Ce qui arrive après coup (la commande trouvée sur /suivi, une liste) : la page grandit, la place se recalcule (bêta, Hajer H008).
    const taille = new ResizeObserver(() => bientot(160));
    taille.observe(document.body);
    bientot(400);
    return () => {
      removeEventListener("scroll", surDefilement);
      removeEventListener("resize", surGeste);
      removeEventListener("click", surGeste);
      taille.disconnect();
      clearTimeout(pose);
      if (attente) cancelAnimationFrame(attente);
      delete racine.dataset.defile;
    };
  }, [chemin]);
  return null;
}
