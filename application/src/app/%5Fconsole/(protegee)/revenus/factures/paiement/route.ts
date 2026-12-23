import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versCarte } from "@/lib/console/http";

/* Le compte où les commerçants paient leur facture SkanEcom
   (public.console_regler_paiement) : la base revérifie le super-administrateur,
   la clé du RIB, et trace. Vide : retiré. Un refus rend la saisie, sauf le RIB,
   qui n'a rien à faire dans une adresse de page. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const champ = (cle: string) => String(formulaire.get(cle) ?? "").trim().slice(0, 200);
    const [titulaire, banque, rib] = ["titulaire", "banque", "rib"].map(champ);
    const { data, error } = await clientService(ip).rpc("console_regler_paiement", { p_acteur: user.id, p_titulaire: titulaire, p_banque: banque, p_rib: rib });
    if (error) {
      return vers(`/revenus/factures?${new URLSearchParams({ carte: "paiement", titulaire, banque, erreur: `${error.hint === "rib" || error.hint === "titulaire" || error.hint === "banque" ? error.message : messageBase(error)}`.replace(/\.?$/, "."), ...(error.hint ? { champ: error.hint } : {}) })}#t-paiement`);
    }
    return versCarte("/revenus/factures", "paiement", {
      ok: !data ? "Rien n'a changé." : rib ? "Enregistré : vos clients le voient avec leurs factures, et dans l'e-mail de la prochaine." : "Retiré : vos clients ne voient plus où payer.",
    });
  });
}
