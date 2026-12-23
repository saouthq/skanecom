"use client";

import { useEffect } from "react";
import { REFUS_DE_PAGE, ecritSous, estChamp, montreLeChamp, vaAuChamp, type Champ } from "./ChampEnCause";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LES MESSAGES DES CHAMPS (revue de Luna n° 2, G1) — un champ obligatoire
   vide, un nombre sous son minimum ou au-dessus de son maximum : le
   navigateur bloquait l'envoi en silence, ou d'une infobulle en anglais sur
   un navigateur réglé en anglais ; le bouton semblait ne rien faire.
   Maintenant, au même instant : la phrase de l'infobulle est en français
   (setCustomValidity), et elle s'écrit sous le champ, où l'œil la trouve.
   Elle s'efface dès qu'on corrige. Le contrôle reste celui du navigateur
   (et la base, derrière, refait le sien) ; mais pas son infobulle, qui
   flottait sur la barre du bas, le champ caché dessous (alpha, 23/12) :
   l'écran va au premier champ en cause, sa phrase écrite sous lui.
   Un refus du serveur fait de même (ChampEnCause.ts).
   ========================================================================== */

/** Le texte d'une étiquette, sans ce qu'elle enveloppe : autour d'une liste, `textContent` ramenait toutes
 *  ses options (« Choisissez : pourquoichoisir un motif…la taille… », alpha, nadia N067), et l'aide avec. */
export function texteEtiquette(etiquette: Element): string {
  const copie = etiquette.cloneNode(true) as Element;
  copie.querySelectorAll("select, input, textarea, button, .aide, .legende, .facultatif, [aria-hidden=true]").forEach((e) => e.remove());
  return copie.textContent ?? "";
}

function libelleDe(champ: Champ): string | null {
  const l = (champ.labels?.[0] ? texteEtiquette(champ.labels[0]) : null) || champ.getAttribute("aria-label");
  const t = l?.replace(/\(facultatif\)/i, "").replace(/\s+/g, " ").trim();
  return t ? t.replace(/[:\s]+$/, "") : null;
}

function nombre(v: string): string {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString("fr-FR") : v;
}

/** La phrase, selon ce qui ne va pas. */
export function messageDuChamp(champ: Champ): string {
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
    // Dix quoi ? L'unité posée sur le champ (data-unite="jours") le dit.
    const unite = champ.dataset.unite ? ` ${champ.dataset.unite}` : "";
    // « Au moins 2027-01-04 » : une date se dit comme on la lit.
    if (champ.type === "date" && (v.rangeUnderflow || v.rangeOverflow)) {
      const borne = new Date(`${v.rangeUnderflow ? champ.min : champ.max}T12:00:00Z`);
      if (!Number.isNaN(borne.getTime())) return `${v.rangeUnderflow ? "Pas avant" : "Pas après"} le ${dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(borne)}.`;
    }
    if (v.rangeUnderflow) return `Au moins ${nombre(champ.min)}${unite}.`;
    if (v.rangeOverflow) return `Au plus ${nombre(champ.max)}${unite}.`;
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
    const retire = (champ: HTMLElement) => {
      const id = champ.dataset.messageChamp;
      if (id) document.getElementById(id)?.remove();
      delete champ.dataset.messageChamp;
      champ.removeAttribute("aria-invalid");
    };
    // Le premier champ refusé d'un envoi : c'est à lui que va l'écran (les événements « invalid » se suivent, dans l'ordre de la page).
    let premier = false;
    const invalide = (e: Event) => {
      const champ = e.target;
      if (!estChamp(champ)) return;
      e.preventDefault();
      if (!premier) {
        premier = true;
        window.setTimeout(() => { premier = false; vaAuChamp(champ); }, 0);
        // Le refus d'avant, en tête de page, parle d'autre chose : il s'efface.
        if (new URLSearchParams(window.location.search).has("erreur")) {
          document.querySelectorAll<HTMLElement>(REFUS_DE_PAGE).forEach((m) => { m.dataset.perime = ""; });
        }
        document.querySelectorAll(".geste-refus").forEach((m) => m.remove());
      }
      // Une erreur à nous, déjà posée (setCustomValidity) : on la garde, écrite sous le champ elle aussi.
      if (champ.validity.customError && !champ.dataset.messageChamp) { ecritSous(champ, champ.validationMessage); return; }
      champ.setCustomValidity("");
      const texte = messageDuChamp(champ);
      champ.setCustomValidity(texte);
      ecritSous(champ, texte);
    };
    const corrige = (e: Event) => {
      const champ = e.target;
      if (!estChamp(champ)) return;
      if (!champ.dataset.messageChamp && !(champ.type === "radio")) return;
      champ.setCustomValidity("");
      if (champ.type === "radio" && champ.name) {
        // Choisir un bouton du groupe efface le message du groupe.
        champ.form?.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(champ.name)}"]`).forEach((r) => { r.setCustomValidity(""); retire(r); });
        champ.closest("fieldset")?.querySelector(":scope > .champ-erreur")?.remove();
        return;
      }
      // (`validity.valid`, et pas checkValidity() : la page ne repart pas au champ à chaque lettre)
      if (champ.validity.valid) { retire(champ); return; }
      const texte = messageDuChamp(champ);
      champ.setCustomValidity(texte);
      ecritSous(champ, texte);
    };
    // Une page qui revient d'un envoi ordinaire, avec son refus et le champ qu'il nomme.
    const arrivee = window.setTimeout(() => montreLeChamp(new URL(window.location.href)), 0);
    document.addEventListener("invalid", invalide, true);
    document.addEventListener("input", corrige, true);
    document.addEventListener("change", corrige, true);
    return () => {
      window.clearTimeout(arrivee);
      document.removeEventListener("invalid", invalide, true);
      document.removeEventListener("input", corrige, true);
      document.removeEventListener("change", corrige, true);
    };
  }, []);
  return null;
}
