import { courrielFacture } from "@/lib/courriels/plateforme";
import { ecrireAuxProprietaires } from "./depart-serveur";
import type { Paiement } from "./payer";
import { adresseGestion } from "./portes";
import { clientService } from "./service";

/** Le compte de SkanEcom ; pas réglé ou illisible : null, et la page s'ouvre quand même. */
export async function paiementSkanEcom(): Promise<Paiement | null> {
  try {
    const { data } = await clientService().rpc("paiement_skanecom");
    return (data as Paiement | null) ?? null;
  } catch {
    return null;
  }
}

export type FactureAAnnoncer = {
  boutique_id: string; slug: string; nom: string; piece: string; numero: string; date: string;
  echeance: string | null; devise: string | null; net: string; reste: string; objet: string | null; courriels: string[];
};

/** Écrire au commerçant sa facture SkanEcom, une seule fois (public.factures_a_annoncer la marque en la prenant ; un
 *  envoi raté la rend, et l'heure suivante réessaie). Appelé dès l'avis « facture émise » de SkanFact, pour ses
 *  boutiques, et par la tâche de l'heure, pour toutes. Ne lève pas. */
export async function tourFactures(boutique: string | null = null): Promise<{ essayes: number; partis: number; raison: string | null; erreur: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("factures_a_annoncer", { p_boutique_id: boutique, p_limite: 10 });
  if (error) return { essayes: 0, partis: 0, raison: null, erreur: `Factures à annoncer : ${error.message}` };
  const dues = (data ?? []) as FactureAAnnoncer[];
  if (dues.length === 0) return { essayes: 0, partis: 0, raison: null, erreur: null };
  const paiement = await paiementSkanEcom();
  let partis = 0;
  for (const f of dues) {
    const lien = `${adresseGestion() ?? ""}/gestion/${f.slug}/abonnement`;
    const r = await ecrireAuxProprietaires(f.courriels, (k) => courrielFacture({ ...f, paiement, lien }, k));
    // Personne à qui écrire : rien à réessayer. Sinon, un envoi parti suffit.
    if (r.partis.length > 0 || f.courriels.length === 0) partis += 1;
    else await service.rpc("facture_non_annoncee", { p_boutique_id: f.boutique_id, p_piece: f.piece });
  }
  return { essayes: dues.length, partis, raison: partis < dues.length ? "Une facture n'a pas pu être écrite à son commerçant : réessayé dans une heure." : null, erreur: null };
}
