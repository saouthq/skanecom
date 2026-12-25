import { courrielFermee, courrielRappelEffacement, envoyerDeSkanEcom } from "@/lib/courriels/plateforme";
import type { Courriel } from "@/lib/courriels/modele";
import { contactSkanEcom, type ContactSkanEcom } from "./joindre";
import { enumere, type EnCours } from "./depart";
import { adresseGestion } from "./portes";
import { clientService } from "./service";
import { rafraichirVitrine } from "./vitrine-cache";

/* Écrire aux propriétaires d'une boutique qu'elle est suspendue, fermée,
   rouverte, bientôt effacée. Ne lève jamais : le geste, lui, est fait ; la
   console dit seulement si l'e-mail est parti, et sinon qui appeler. */

/** Le même e-mail à chacun ; rend la phrase qui se lit après le geste. */
export async function ecrireAuxProprietaires(adresses: string[], compose: (k: ContactSkanEcom) => Courriel): Promise<{ partis: string[]; phrase: string }> {
  if (adresses.length === 0) return { partis: [], phrase: "Cette boutique n'a pas de propriétaire à prévenir." };
  const courriel = compose(await contactSkanEcom());
  const partis: string[] = [], refuses: string[] = [];
  for (const a of adresses) ((await envoyerDeSkanEcom(a, courriel)).ok ? partis : refuses).push(a);
  const phrases = [
    partis.length ? `Un e-mail est parti à ${enumere(partis)}.` : null,
    refuses.length ? `L'e-mail n'est pas parti à ${enumere(refuses)} : prévenez-les par téléphone.` : null,
  ].filter(Boolean);
  return { partis, phrase: phrases.join(" ") };
}

type FermeeCeSoir = { boutique_id: string; slug: string; nom: string; message: string | null; effacer_avant: string; en_cours: EnCours; courriels: string[] };

/** Les fermetures notées dont le dernier jour est passé (…_fermer_a_une_date) : la base ferme, la vitrine tombe, et le
 *  commerçant reçoit le même e-mail qu'une fermeture faite à la main. Rend combien. */
export async function fermerCellesDuJour(): Promise<number> {
  const { data, error } = await clientService().rpc("fermetures_du_jour", { p_limite: 20 });
  if (error) throw new Error(error.message);
  const fermees = (data ?? []) as FermeeCeSoir[];
  for (const b of fermees) {
    rafraichirVitrine(b.slug);
    if (b.courriels.length === 0) continue;
    await ecrireAuxProprietaires(b.courriels, (k) => courrielFermee({
      nom: b.nom, message: b.message, enCours: b.en_cours, effacerAvant: b.effacer_avant, lien: `${adresseGestion() ?? ""}/gestion/${b.slug}/reglages/donnees` }, k));
  }
  return fermees.length;
}

type ARappeler = { boutique_id: string; slug: string; nom: string; effacer_avant: string; jours: number; export_le: string | null; courriels: string[]; quand: string };

/** Le rappel au commerçant, trente puis sept jours avant la date promise. Un tour de la tâche de l'heure, de la
 *  même forme que les autres files d'e-mails (lib/console/taches.ts). Il écrit ; il n'efface rien. */
export async function tourRappelsDepart(): Promise<{ essayes: number; partis: number; raison: string | null; erreur: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("departs_a_rappeler", { p_limite: 10 });
  if (error) return { essayes: 0, partis: 0, raison: null, erreur: `Rappels de départ : ${error.message}` };
  const dus = (data ?? []) as ARappeler[];
  let partis = 0;
  for (const d of dus) {
    const lien = `${adresseGestion() ?? ""}/gestion/${d.slug}/reglages/donnees`;
    const r = await ecrireAuxProprietaires(d.courriels, (k) => courrielRappelEffacement({ nom: d.nom, effacerAvant: d.effacer_avant, jours: d.jours, exportLe: d.export_le, lien }, k));
    // Sans propriétaire à prévenir, c'est réglé aussi : la console, elle, le voit toujours.
    const fait = r.partis.length > 0 || d.courriels.length === 0;
    if (fait) partis += 1;
    await service.rpc("depart_rappele", { p_boutique_id: d.boutique_id, p_quand: fait ? d.quand : "essai" });
  }
  return { essayes: dus.length, partis, raison: partis < dus.length ? "Un rappel de départ n'est pas parti : retenté demain." : null, erreur: null };
}
