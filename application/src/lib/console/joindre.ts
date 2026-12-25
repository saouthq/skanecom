import type { ContactSkanEcom } from "@/lib/joindre-skanecom";
import { clientService } from "./service";

/* ============================================================================
   JOINDRE SKANECOM — l'adresse, le téléphone et le WhatsApp que la console
   règle (E-mails → Envoi), montrés à qui n'arrive plus à entrer et dans les
   e-mails de SkanEcom (migration …_joindre_skanecom). Un commerçant enfermé
   dehors ne peut pas ouvrir de ticket : sans cela, il ne savait pas où appeler.
   ========================================================================== */

export { moyensDeJoindre, moyensDirects, phraseJoindre, type ContactSkanEcom, type MoyenDeJoindre } from "@/lib/joindre-skanecom";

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
