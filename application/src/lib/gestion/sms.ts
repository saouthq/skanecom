import { formatePrix } from "@/lib/prix";
import { enNombre } from "./mots";

/* ============================================================================
   LES SMS DU MOIS, DITS AU COMMERÇANT (public.gestion_abonnement, envois.sms)
   — avant d'allumer « Un SMS à chaque étape », il lit combien sont partis,
   combien sont compris, et le prix au-delà (alpha, clients N063). Tant que
   SkanEcom ne les a pas fixés, la phrase le dit : jamais un prix inventé.
   ========================================================================== */

export type SmsDuMois = { envoyes: number; /** null : aucune limite fixée. */ quota: number | null; /** Un SMS au-delà du compris ; null : pas encore fixé. */ prix_millimes?: number | null };

export function compteSms(s: SmsDuMois): string {
  const partis = s.envoyes === 0 ? "Aucun SMS parti ce mois-ci" : `${enNombre(s.envoyes)} SMS parti${s.envoyes > 1 ? "s" : ""} ce mois-ci`;
  if (s.quota === null) return `${partis}, sans limite fixée pour l'instant. Demandez à SkanEcom ce qu'ils coûtent avant d'en envoyer beaucoup.`;
  const auDela = s.prix_millimes ? `${formatePrix(s.prix_millimes)} l'un` : "leur prix n'est pas encore fixé, demandez-le à SkanEcom";
  return s.quota === 0 ? `${partis}. Votre formule n'en comprend aucun : ${auDela}.` : `${partis}, sur ${enNombre(s.quota)} compris dans votre formule. Au-delà, ${auDela}.`;
}
