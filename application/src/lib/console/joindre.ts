import { numeroLisible } from "@/lib/legal";
import { clientService } from "./service";

/* ============================================================================
   JOINDRE SKANECOM — l'adresse, le téléphone et le WhatsApp que la console
   règle (E-mails → Envoi), montrés à qui n'arrive plus à entrer et dans les
   e-mails de SkanEcom (migration …_joindre_skanecom). Un commerçant enfermé
   dehors ne peut pas ouvrir de ticket : sans cela, il ne savait pas où appeler.
   ========================================================================== */

export type ContactSkanEcom = { email: string | null; telephone: string | null; whatsapp: string | null };

const RIEN: ContactSkanEcom = { email: null, telephone: null, whatsapp: null };

/** Où joindre SkanEcom ; illisible ou pas réglé : rien, et la page s'ouvre quand même. */
export async function contactSkanEcom(): Promise<ContactSkanEcom> {
  try {
    const { data } = await clientService().rpc("contact_skanecom");
    return { ...RIEN, ...(data as Partial<ContactSkanEcom> | null) };
  } catch {
    return RIEN;
  }
}

export type MoyenDeJoindre = { cle: "telephone" | "whatsapp" | "email"; avant: string; texte: string; href: string };

/** Chaque moyen, avec son lien : le téléphone d'abord, c'est le plus rapide pour qui est bloqué. */
export function moyensDeJoindre(c: ContactSkanEcom): MoyenDeJoindre[] {
  const out: MoyenDeJoindre[] = [];
  if (c.telephone) out.push({ cle: "telephone", avant: "au ", texte: numeroLisible(c.telephone), href: `tel:${c.telephone}` });
  if (c.whatsapp) out.push({ cle: "whatsapp", avant: "sur WhatsApp au ", texte: numeroLisible(c.whatsapp), href: `https://wa.me/${c.whatsapp.replace(/\D/g, "")}` });
  if (c.email) out.push({ cle: "email", avant: "à ", texte: c.email, href: `mailto:${c.email}` });
  return out;
}

/** « au +216 71 000 000, sur WhatsApp au +216 20 000 000 ou à bonjour@skanecom.tn » ; null si rien n'est réglé. */
export function phraseJoindre(c: ContactSkanEcom): string | null {
  const m = moyensDeJoindre(c).map((x) => x.avant + x.texte);
  return m.length === 0 ? null : m.length === 1 ? m[0] : `${m.slice(0, -1).join(", ")} ou ${m[m.length - 1]}`;
}
