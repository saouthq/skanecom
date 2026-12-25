import { courrielConditions } from "@/lib/courriels/plateforme";
import { ecrireAuxProprietaires } from "./depart-serveur";
import { adresseGestion } from "./portes";
import { clientService } from "./service";

type ConditionsAAnnoncer = { boutique_id: string; slug: string; nom: string; version: number; changements: string | null; courriels: string[]; deja_signe?: boolean };

/** A-t-elle signé une autre version que celle-ci ? Sinon, il n'y a pas de « version d'avant » pour elle. */
export const aDejaSigne = (accords: { version: number }[], version: number | null): boolean => accords.some((a) => a.version !== version);

/** Écrire la nouvelle version des conditions de service à chaque commerçant, une seule fois
 *  (public.conditions_a_annoncer la marque en la prenant ; un envoi raté la rend, et l'heure suivante réessaie).
 *  Appelé à la publication et par la tâche de l'heure. Ne lève pas. */
export async function tourConditions(): Promise<{ essayes: number; partis: number; raison: string | null; erreur: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("conditions_a_annoncer", { p_limite: 10 });
  if (error) return { essayes: 0, partis: 0, raison: null, erreur: `Conditions à annoncer : ${error.message}` };
  const dues = (data ?? []) as ConditionsAAnnoncer[];
  let partis = 0;
  for (const d of dues) {
    const r = await ecrireAuxProprietaires(d.courriels, (k) => courrielConditions({ ...d, lien: `${adresseGestion() ?? ""}/gestion/${d.slug}/conditions` }, k));
    // Personne à qui écrire : rien à réessayer. Sinon, un envoi parti suffit.
    if (r.partis.length > 0 || d.courriels.length === 0) partis += 1;
    else await service.rpc("conditions_non_annoncees", { p_boutique_id: d.boutique_id, p_version: d.version });
  }
  return { essayes: dues.length, partis, raison: partis < dues.length ? "Les nouvelles conditions n'ont pas pu être écrites à un commerçant : réessayé dans une heure." : null, erreur: null };
}
