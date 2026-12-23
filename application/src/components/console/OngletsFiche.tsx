"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/* ============================================================================
   LA FICHE PRODUIT EN ONGLETS (backoffice) — Général, Photos, Prix et stock,
   Fiche technique, Historique. Tous les panneaux restent dans la page
   (cachés, pas retirés) : passer d'un onglet à l'autre ne perd rien de ce
   qui est tapé. Un onglet modifié et pas encore enregistré porte un point ;
   quitter la page avec des modifications en cours demande confirmation.

   L'onglet se garde dans l'adresse (#prix) et, pour ce produit, le temps de
   la session : après « Enregistrer » (la page revient du serveur), on
   retrouve l'onglet où l'on était. Flèches gauche et droite entre onglets.
   ========================================================================== */

export type Onglet = { cle: string; libelle: string; alerte?: number | null; contenu: ReactNode };

export function OngletsFiche({ produit, onglets, cote }: { produit: string; onglets: Onglet[]; cote: ReactNode }) {
  const cles = onglets.map((o) => o.cle);
  const [actif, setActif] = useState(cles[0]);
  const [modifies, setModifies] = useState<Set<string>>(() => new Set());
  const memoire = `fiche-onglet:${produit}`;
  const panneaux = useRef<HTMLDivElement>(null);

  // L'onglet de départ : l'adresse, sinon celui de la session (après un enregistrement).
  useEffect(() => {
    const h = window.location.hash.slice(1);
    // Un lien vers une partie de la fiche (#paliers) ouvre l'onglet qui la contient.
    const contenant = h && !cles.includes(h) ? document.getElementById(h)?.closest<HTMLElement>("[data-onglet]")?.dataset.onglet : null;
    let depart = cles.includes(h) ? h : contenant ?? null;
    if (!depart) {
      try { depart = sessionStorage.getItem(memoire); } catch { /* stockage fermé */ }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois, après l'hydratation
    if (depart && cles.includes(depart)) setActif(depart);
    // Le lien menait à une partie de la fiche (#var-…, une réception déjà ouverte) : son panneau
    // était caché au chargement, le curseur n'a pas pu s'y poser. Une fois l'onglet montré,
    // l'écran va à la partie et le curseur dans son premier champ à remplir.
    if (contenant) {
      requestAnimationFrame(() => {
        const cible = document.getElementById(h);
        if (!cible) return;
        cible.scrollIntoView({ block: "center" });
        cible.querySelector<HTMLElement>("details[open] input:not([type=hidden]):not([type=radio]):not([type=checkbox]), details[open] textarea")?.focus({ preventScroll: true });
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Un lien « #photos » ailleurs sur la page (la liste « à faire ») ouvre l'onglet.
  useEffect(() => {
    const lire = () => {
      const h = window.location.hash.slice(1);
      if (cles.includes(h)) {
        setActif(h);
        try { sessionStorage.setItem(memoire, h); } catch { /* stockage fermé */ }
        document.querySelector(".fo-onglets")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    };
    window.addEventListener("hashchange", lire);
    return () => window.removeEventListener("hashchange", lire);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const choisir = (cle: string, focus = false) => {
    setActif(cle);
    history.replaceState(null, "", `#${cle}`);
    try { sessionStorage.setItem(memoire, cle); } catch { /* stockage fermé */ }
    if (focus) document.getElementById(`fo-${cle}`)?.focus();
  };

  // Les modifications en cours : un point sur l'onglet, une question avant de quitter.
  useEffect(() => {
    const el = panneaux.current;
    if (!el) return;
    const marque = (e: Event) => {
      // Dans un geste (mouvement de stock, transfert), choisir son type ou son lieu n'est pas encore
      // une saisie : rien n'est « à enregistrer » tant qu'aucun nombre ni commentaire n'est tapé.
      const c = e.target as HTMLElement;
      // Des photos choisies partent d'elles-mêmes (DepotPhotos) : elles n'ont pas de bouton « Enregistrer » à attendre.
      if (c instanceof HTMLInputElement && c.type === "file") return;
      if (c.closest("form[data-geste]") && (c instanceof HTMLSelectElement || (c instanceof HTMLInputElement && c.type === "radio"))) return;
      const p = c.closest<HTMLElement>("[data-onglet]");
      if (p?.dataset.onglet) setModifies((m) => (m.has(p.dataset.onglet!) ? m : new Set(m).add(p.dataset.onglet!)));
    };
    const envoye = (e: Event) => {
      const p = (e.target as HTMLElement).closest<HTMLElement>("[data-onglet]");
      if (p?.dataset.onglet) setModifies((m) => { const n = new Set(m); n.delete(p.dataset.onglet!); return n; });
    };
    el.addEventListener("input", marque);
    el.addEventListener("submit", envoye);
    return () => { el.removeEventListener("input", marque); el.removeEventListener("submit", envoye); };
  }, []);
  useEffect(() => {
    if (!modifies.size) return;
    const avant = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avant);
    return () => window.removeEventListener("beforeunload", avant);
  }, [modifies]);

  return (
    <div className="fo">
      <div className="fo-onglets" role="tablist" aria-label="La fiche du produit">
        {onglets.map((o, i) => (
          <button key={o.cle} type="button" role="tab" id={`fo-${o.cle}`} aria-controls={`fo-panneau-${o.cle}`}
                  aria-selected={actif === o.cle} tabIndex={actif === o.cle ? 0 : -1}
                  onClick={() => choisir(o.cle)}
                  onKeyDown={(e) => {
                    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (!d) return;
                    e.preventDefault();
                    choisir(cles[(i + d + cles.length) % cles.length], true);
                  }}>
            {o.libelle}
            {modifies.has(o.cle) ? <span className="fo-modifie" title="Modifié, pas encore enregistré" aria-label="modifié, pas encore enregistré" /> : null}
            {o.alerte ? <span className="fo-alerte" aria-label={`${o.alerte} à compléter`}>{o.alerte}</span> : null}
          </button>
        ))}
      </div>
      <div className="fo-corps">
        <div className="fo-panneaux pile" ref={panneaux}>
          {onglets.map((o) => (
            <div key={o.cle} role="tabpanel" id={`fo-panneau-${o.cle}`} aria-labelledby={`fo-${o.cle}`} data-onglet={o.cle}
                 hidden={actif !== o.cle} className="pile">
              {o.contenu}
            </div>
          ))}
        </div>
        <aside className="fo-cote pile" aria-label="En bref">{cote}</aside>
      </div>
      {modifies.size ? (
        <p className="fo-rappel" role="status">
          Modifié, pas encore enregistré : {onglets.filter((o) => modifies.has(o.cle)).map((o) => o.libelle).join(", ")}. Chaque partie s&apos;enregistre avec son bouton.
        </p>
      ) : null}
    </div>
  );
}
