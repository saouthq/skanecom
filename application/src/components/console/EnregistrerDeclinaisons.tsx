"use client";

import { useEffect, useRef, useState } from "react";
import { Icone } from "./Icone";

/* ============================================================================
   « ENREGISTRER LES N DÉCLINAISONS MODIFIÉES » — sur la fiche d'un produit,
   chaque déclinaison a son formulaire et son bouton. Changer l'alerte de
   stock de sept pointures demandait sept « Enregistrer », et le deuxième
   prévenait qu'on allait perdre les autres. Dès que deux déclinaisons sont
   modifiées, ce bandeau paraît en bas de la liste : un seul geste les
   enregistre toutes (action « variantes » de la fiche ; la première qui
   refuse arrête la série et dit laquelle).

   Et le bouton d'UNE version, quand une autre attend aussi, les enregistre
   toutes les deux : au téléphone, Slim change deux prix et touche le bouton
   qu'il a sous le doigt ; l'autre prix restait à l'écran, sans être gardé
   (bêta, Slim S001).

   Sans JavaScript, rien ne change : chaque déclinaison garde son bouton.
   ========================================================================== */

export function EnregistrerDeclinaisons({ action }: { action: string }) {
  const ancre = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const envoieRef = useRef<(demandee?: HTMLFormElement) => void>(() => {});

  const modifiees = () => {
    const liste = ancre.current?.parentElement?.querySelector(".var-liste");
    return liste ? [...liste.querySelectorAll<HTMLFormElement>("form.var-prix[data-modifie]")] : [];
  };

  useEffect(() => {
    const liste = ancre.current?.parentElement?.querySelector(".var-liste");
    if (!liste) return;
    // La garde des modifications marque un formulaire en cours (data-modifie) : on compte ceux-là.
    const o = new MutationObserver(() => setN(liste.querySelectorAll("form.var-prix[data-modifie]").length));
    o.observe(liste, { subtree: true, attributes: true, attributeFilter: ["data-modifie"] });
    // Avant la garde des modifications (elle écoute sur le document) : une autre version attend, tout part ensemble.
    const seule = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (!f.matches("form.var-prix") || !liste.contains(f) || !modifiees().some((x) => x !== f)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      envoieRef.current(f);
    };
    window.addEventListener("submit", seule, true);
    return () => { o.disconnect(); window.removeEventListener("submit", seule, true); };
  }, []);

  const envoie = (demandee?: HTMLFormElement) => {
    const formulaires = [...new Set([...modifiees(), ...(demandee ? [demandee] : [])])];
    if (!formulaires.length) return;
    const f = document.createElement("form");
    f.method = "post";
    f.action = action;
    f.hidden = true;
    const pose = (nom: string, valeur: string) => {
      const i = document.createElement("input");
      i.type = "hidden"; i.name = nom; i.value = valeur;
      f.append(i);
    };
    pose("action", "variantes");
    for (const g of formulaires) {
      // Un prix vidé, un nombre hors bornes : le navigateur le montre sur le champ, rien ne part.
      if (!g.reportValidity()) return;
      const d = new FormData(g);
      const vid = String(d.get("variante_id") ?? "");
      pose("v", vid);
      for (const [cle, valeur] of d.entries()) {
        if (cle !== "action" && cle !== "variante_id" && typeof valeur === "string") pose(`${vid}.${cle}`, valeur);
      }
    }
    // Ce qui part n'est plus « non enregistré » : la garde ne demande pas s'il faut le perdre.
    for (const g of formulaires) {
      for (const c of g.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) {
        if (c instanceof HTMLSelectElement) for (const o of c.options) o.defaultSelected = o.selected;
        else if (c instanceof HTMLInputElement && (c.type === "checkbox" || c.type === "radio")) c.defaultChecked = c.checked;
        else c.defaultValue = c.value;
      }
      g.removeAttribute("data-modifie");
    }
    // Envoyé depuis la fiche (et pas depuis <body>) par requestSubmit : l'événement « submit » remonte,
    // et les gardes de la page (onglet « modifié », saisie non enregistrée) savent que tout part.
    ancre.current?.append(f);
    f.requestSubmit();
  };
  useEffect(() => { envoieRef.current = envoie; });

  return (
    <div ref={ancre} className="var-tout" data-visible={n >= 2 ? "" : undefined} aria-live="polite">
      {n >= 2 ? (
        <>
          <span><b className="tabular-nums">{n}</b> versions modifiées, pas encore enregistrées.</span>
          <button type="button" className="btn btn-primaire" onClick={() => envoie()}>
            <Icone nom="coche" taille={15} /> Enregistrer les {n}
          </button>
        </>
      ) : null}
    </div>
  );
}
