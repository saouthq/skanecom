import { numeroLisible } from "@/lib/legal";

/* ============================================================================
   OÙ JOINDRE SKANECOM, EN MOTS ET EN LIENS — la part pure (la lecture en base
   est dans lib/console/joindre.ts) : le site public, les portes de la console
   et les e-mails de SkanEcom écrivent les mêmes moyens, dans le même ordre.
   ========================================================================== */

export type ContactSkanEcom = { email: string | null; telephone: string | null; whatsapp: string | null };

export type MoyenDeJoindre = { cle: "telephone" | "whatsapp" | "email"; avant: string; texte: string; href: string };

/** Chaque moyen, avec son lien : le téléphone d'abord, c'est le plus rapide pour qui est bloqué. */
export function moyensDeJoindre(c: ContactSkanEcom): MoyenDeJoindre[] {
  const out: MoyenDeJoindre[] = [];
  if (c.telephone) out.push({ cle: "telephone", avant: "au ", texte: numeroLisible(c.telephone), href: `tel:${c.telephone}` });
  if (c.whatsapp) out.push({ cle: "whatsapp", avant: "sur WhatsApp au ", texte: numeroLisible(c.whatsapp), href: `https://wa.me/${c.whatsapp.replace(/\D/g, "")}` });
  if (c.email) out.push({ cle: "email", avant: "à ", texte: c.email, href: `mailto:${c.email}` });
  return out;
}

/** Le téléphone et le WhatsApp seulement : là où l'e-mail a déjà son bouton, ou serait trop lent. */
export const moyensDirects = (c: ContactSkanEcom): MoyenDeJoindre[] => moyensDeJoindre(c).filter((m) => m.cle !== "email");

/** « au +216 71 000 000, sur WhatsApp au +216 20 000 000 ou à bonjour@skanecom.tn » ; null si rien n'est réglé. */
export function phraseJoindre(c: ContactSkanEcom): string | null {
  const m = moyensDeJoindre(c).map((x) => x.avant + x.texte);
  return m.length === 0 ? null : m.length === 1 ? m[0] : `${m.slice(0, -1).join(", ")} ou ${m[m.length - 1]}`;
}
