"use client";

import { useEffect } from "react";

/* ============================================================================
   LES MESSAGES DES CHAMPS (revue de Luna n° 2, G1) — un champ obligatoire
   vide, un nombre sous son minimum ou au-dessus de son maximum : le
   navigateur bloquait l'envoi en silence, ou d'une infobulle en anglais sur
   un navigateur réglé en anglais ; le bouton semblait ne rien faire.
   Maintenant, au même instant : la phrase de l'infobulle est en français
   (setCustomValidity), et elle s'écrit sous le champ, où l'œil la trouve.
   Elle s'efface dès qu'on corrige. Le contrôle reste celui du navigateur
   (et la base, derrière, refait le sien).
   ========================================================================== */

function libelleDe(champ: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string | null {
  const l = champ.labels?.[0]?.textContent ?? champ.getAttribute("aria-label") ?? null;
  const t = l?.replace(/\(facultatif\)/i, "").replace(/\s+/g, " ").trim();
  return t ? t.replace(/[:\s]+$/, "") : null;
}

function nombre(v: string): string {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("fr-FR") : v;
}

/** La phrase, selon ce qui ne va pas. */
export function messageDuChamp(champ: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const v = champ.validity;
  const nom = libelleDe(champ);
  if (v.valueMissing) {
    // Une phrase posée sur le champ (title) dit mieux que la règle générale :
    // « Un pack réunit au moins 2 produits » plutôt que « Choisissez : produit 2 ».
    if (champ.title) return champ.title;
    if (champ instanceof HTMLInputElement && (champ.type === "radio" || champ.type === "checkbox")) {
      return champ.type === "radio" ? "Choisissez une des options." : "Cochez cette case pour continuer.";
    }
    if (champ instanceof HTMLSelectElement) return nom ? `Choisissez : ${nom.toLowerCase()}.` : "Choisissez une option.";
    if (champ instanceof HTMLInputElement && champ.type === "file") return "Choisissez un fichier.";
    if (champ instanceof HTMLInputElement && champ.type === "date") return nom ? `${nom} : choisissez une date.` : "Choisissez une date.";
    return nom ? `${nom} : à remplir.` : "Ce champ est à remplir.";
  }
  if (champ instanceof HTMLInputElement) {
    if (v.rangeUnderflow) return `Au moins ${nombre(champ.min)}${champ.type === "date" ? "" : ""}.`;
    if (v.rangeOverflow) return `Au plus ${nombre(champ.max)}.`;
    if (v.stepMismatch) return "Un nombre entier, sans virgule.";
    if (v.badInput) return champ.type === "number" ? "Un nombre, en chiffres." : "Valeur illisible.";
    if (v.typeMismatch) return champ.type === "email" ? "Adresse e-mail illisible (par exemple nom@exemple.tn)." : champ.type === "url" ? "Adresse illisible (par exemple https://…)." : "Valeur illisible.";
    if (v.tooShort) return `Au moins ${champ.minLength} caractères (${champ.value.length} pour l'instant).`;
    if (v.patternMismatch) {
      if (champ.title) return champ.title;
      // Sans phrase posée sur le champ : la deviner du motif.
      const m = champ.pattern;
      const fixe = /^\[0-9\]\{(\d+)\}$/.exec(m);
      if (fixe) return `${fixe[1]} chiffres, sans espace.`;
      if (/^(\[0-9\]\*|\\d\{0,\d+\}|\\d\*|\[0-9\]\+)$/.test(m)) return "En chiffres seulement : zéro ou plus.";
      if (m.startsWith("#")) return "Une couleur au format #1A2B3C.";
      if (/a-z0-9/.test(m)) return "Minuscules, chiffres et tirets seulement, sans espace ni accent.";
      if (/\[\.,\]/.test(m)) return "Un montant, par exemple 189,000.";
      return "Format illisible.";
    }
  }
  if (v.tooShort && "minLength" in champ) return `Au moins ${champ.minLength} caractères.`;
  return champ.validationMessage;
}

export function MessagesChamps() {
  useEffect(() => {
    const ecrit = (champ: Element) => (champ.closest(".champ, label, fieldset") ?? champ.parentElement);
    const retire = (champ: HTMLElement) => {
      const id = champ.dataset.messageChamp;
      if (id) document.getElementById(id)?.remove();
      delete champ.dataset.messageChamp;
      champ.removeAttribute("aria-invalid");
    };
    const invalide = (e: Event) => {
      const champ = e.target;
      if (!(champ instanceof HTMLInputElement || champ instanceof HTMLSelectElement || champ instanceof HTMLTextAreaElement)) return;
      // Une erreur à nous, déjà posée (setCustomValidity) : on la garde.
      if (champ.validity.customError && !champ.dataset.messageChamp) return;
      champ.setCustomValidity("");
      const texte = messageDuChamp(champ);
      champ.setCustomValidity(texte);
      champ.setAttribute("aria-invalid", "true");
      // Un groupe de boutons radio : un seul message, sous le groupe.
      const hote = champ.type === "radio" ? champ.closest("fieldset") ?? ecrit(champ) : ecrit(champ);
      if (!hote) return;
      const deja = champ.dataset.messageChamp ? document.getElementById(champ.dataset.messageChamp) : null;
      if (deja) { deja.textContent = texte; return; }
      if (champ.type === "radio" && hote.querySelector(":scope > .champ-erreur")) return;
      const p = document.createElement("p");
      p.className = "champ-erreur";
      p.id = `msg-${Math.random().toString(36).slice(2, 9)}`;
      p.setAttribute("role", "alert");
      p.textContent = texte;
      hote.appendChild(p);
      champ.dataset.messageChamp = p.id;
      champ.setAttribute("aria-describedby", [champ.getAttribute("aria-describedby"), p.id].filter(Boolean).join(" "));
    };
    const corrige = (e: Event) => {
      const champ = e.target;
      if (!(champ instanceof HTMLInputElement || champ instanceof HTMLSelectElement || champ instanceof HTMLTextAreaElement)) return;
      if (!champ.dataset.messageChamp && !(champ.type === "radio")) return;
      champ.setCustomValidity("");
      if (champ.type === "radio" && champ.name) {
        // Choisir un bouton du groupe efface le message du groupe.
        champ.form?.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(champ.name)}"]`).forEach((r) => { r.setCustomValidity(""); retire(r); });
        champ.closest("fieldset")?.querySelector(":scope > .champ-erreur")?.remove();
        return;
      }
      if (champ.checkValidity()) retire(champ);
    };
    document.addEventListener("invalid", invalide, true);
    document.addEventListener("input", corrige, true);
    document.addEventListener("change", corrige, true);
    return () => {
      document.removeEventListener("invalid", invalide, true);
      document.removeEventListener("input", corrige, true);
      document.removeEventListener("change", corrige, true);
    };
  }, []);
  return null;
}
