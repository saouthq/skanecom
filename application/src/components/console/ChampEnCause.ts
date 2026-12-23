/* ============================================================================
   LE CHAMP EN CAUSE — un refus du serveur montre SON champ, et l'écran y va.

   Une commerçante de l'alpha (23/12) lisait « L'adresse électronique légale
   est illisible » en bas de l'écran, sans savoir de quel champ on parlait :
   il s'appelait « Courriel de la boutique », n'était pas en rouge, et était
   trois écrans plus haut. Une route qui refuse nomme le champ (`?champ=`,
   son `name` ou son `id`) ; ici, pour tous les formulaires du backoffice et
   de la console : le pli qui le cache s'ouvre, la phrase s'écrit dessous,
   l'écran s'y arrête et le curseur s'y pose. Elle s'efface dès qu'on corrige
   (components/console/MessagesChamps.tsx, qui écrit aussi celles du
   navigateur : un champ obligatoire vide, un nombre trop petit).
   ========================================================================== */

export type Champ = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export const estChamp = (e: unknown): e is Champ =>
  e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement;

/** Le refus dit pour toute la page : en tête, ou au pied de la carte des réglages, près d'« Enregistrer ». */
export const REFUS_DE_PAGE = "#principal :is(.message-erreur, .rg-pied-erreur)[role=alert]";

/** Où écrire la phrase d'un champ : sous lui, dans son groupe. */
const hoteDe = (champ: Element) => champ.closest(".champ, label, fieldset") ?? champ.parentElement;

/** Écrit la phrase sous le champ (une seule, remplacée si elle change) et le signale. */
export function ecritSous(champ: Champ, texte: string) {
  champ.setAttribute("aria-invalid", "true");
  // Un groupe de boutons radio : un seul message, sous le groupe.
  const hote = champ.type === "radio" ? champ.closest("fieldset") ?? hoteDe(champ) : hoteDe(champ);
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
}

/** Le champ que nomme le serveur, dans son formulaire d'abord : par son nom, puis par son identifiant. */
function trouve(nom: string, form: HTMLFormElement | null): Champ | null {
  const parmi = [...(form ? form.querySelectorAll("input, select, textarea") : document.querySelectorAll("#principal :is(input, select, textarea)"))].filter(estChamp);
  return parmi.find((c) => (c.name === nom || c.id === nom) && c.type !== "hidden") ?? (form ? trouve(nom, null) : null);
}

/** L'écran va au champ : ses plis ouverts, au milieu (jamais sous une barre collée), le curseur dedans. */
export function vaAuChamp(champ: Champ) {
  for (let pli = champ.closest("details"); pli; pli = pli.parentElement?.closest("details") ?? null) pli.open = true;
  // Un champ de fichier ou une liste habillée est invisible : c'est son groupe qu'on regarde.
  const vu = champ.getBoundingClientRect().height > 4 ? champ : hoteDe(champ) ?? champ;
  vu.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  champ.focus({ preventScroll: true });
}

/** Le refus d'une adresse (`?erreur=…&champ=…`) montré sur son champ ; plusieurs à la fois, chacun avec sa phrase
 *  (`&champ=a&dit=…&champ=b&dit=…`), et l'écran va au premier. Vrai s'il a trouvé où. */
export function montreLeChamp(adresse: URL, form: HTMLFormElement | null = null): boolean {
  const texte = adresse.searchParams.get("erreur");
  if (!texte) return false;
  const phrases = adresse.searchParams.getAll("dit");
  const champs = adresse.searchParams.getAll("champ").flatMap((nom, i) => {
    const champ = trouve(nom, form);
    return champ ? [{ champ, phrase: phrases[i] || texte }] : [];
  });
  if (!champs.length) return false;
  for (const { champ, phrase } of champs) ecritSous(champ, phrase);
  // La même phrase ailleurs dans la page : dite une fois, sous le champ (le geste suivant lui rend sa place, Retours.tsx).
  document.querySelectorAll<HTMLElement>(REFUS_DE_PAGE).forEach((m) => {
    if (champs.length === 1 && m.textContent?.trim() === champs[0].phrase.trim()) m.dataset.perime = "";
  });
  vaAuChamp(champs[0].champ);
  return true;
}
