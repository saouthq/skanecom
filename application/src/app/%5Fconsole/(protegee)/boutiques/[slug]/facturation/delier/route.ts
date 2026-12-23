import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { changerContrat, configSkanFact } from "@/lib/console/skanfact";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";

/* Délier une boutique de son client SkanFact : la console oublie le lien et
   la situation gardée ; dans SkanFact, rien ne change (ni le client, ni ses
   factures). Sauf l'abonnement, si on le demande : reliée au mauvais client,
   la boutique laissait un contrat facturer un inconnu (alpha, console N072).
   Il est alors suspendu d'abord ; sans ça, rien n'est délié. Tracé. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip, roleAdmin }) => {
    const boutique = await boutiqueDe(slug);
    if (!boutique) return vers("/");
    const service = clientService(ip);
    let reste = "Ses factures, elles, restent dans SkanFact.";
    if (formulaire.get("suspendre") === "1") {
      if (roleAdmin !== "super_admin") return versAvecErreur(retour, "Suspendre un abonnement est réservé au super-administrateur.");
      const config = configSkanFact();
      if (!config) return versAvecErreur(retour, "SkanFact n'est pas branché sur cette console.");
      const { data } = await service.rpc("console_facturation", { p_boutique_id: boutique.id });
      const lien = (data as { lien: { raison_sociale: string; contrat: string | null } | null } | null)?.lien;
      if (lien?.contrat) {
        const r = await changerContrat(config, lien.contrat, "suspendre");
        if (!r.ok && r.statut !== 404) return versAvecErreur(retour, `Rien n'est délié : l'abonnement n'a pas pu être suspendu. ${r.raison}.`);
        if (r.ok) {
          await service.rpc("console_noter_abonnement", { p_acteur: user.id, p_boutique_id: boutique.id, p_geste: "suspendu", p_objet: r.donnees.objet });
          reste = `Son abonnement est suspendu : plus aucune facture ne partira au nom de « ${lien.raison_sociale} ». Le contrat reste sur sa fiche, dans SkanFact ; s'il a été fait par erreur, supprimez-le là-bas.`;
        }
      }
    }
    const { error } = await service.rpc("console_delier_skanfact", { p_acteur: user.id, p_boutique_id: boutique.id });
    if (error) return versAvecErreur(retour, messageBase(error));
    return vers(`${retour}?${new URLSearchParams({ ok: `${boutique.nom} n'est plus reliée à SkanFact. ${reste}` })}`);
  });
}
