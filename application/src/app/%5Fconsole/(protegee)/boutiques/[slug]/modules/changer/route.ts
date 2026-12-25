import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { LIBELLES_MODULES } from "@/lib/console/libelles";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* C3 · Activer ou couper un module (public.console_changer_module : la base
   revérifie l'administrateur, refuse un module à venir, trace le geste). */
// Où chaque module se voit, une fois prêt ; et où la boutique règle ce qui lui manque.
const DES_MAINTENANT: Record<string, string> = {
  retrait_magasin: "la fiche et la page de commande proposent le retrait au magasin, gratuit.",
  conseil_whatsapp: "chaque fiche propose « Demander conseil » sur WhatsApp.",
  sav: "la vitrine a sa page « Garantie et SAV » ; les demandes arrivent au backoffice (SAV).",
  avis: "un client livré peut noter ses articles ; chaque avis attend la relecture de la boutique (Avis).",
  devis: "le panier propose « Demander un devis » ; les demandes arrivent au backoffice (Devis).",
  comptes_pro: "« Vous êtes un professionnel ? » paraît au pied de la vitrine ; la boutique valide les demandes et pose ses prix pro (Clients → Comptes pro).",
  promotions: "la boutique crée ses codes (Promotions) ; la page de commande propose « Vous avez un code promo ? ».",
  skanfact: "chaque commande devient une facture dans le SkanFact de la boutique.",
};
const OU_IL_SE_MONTRE: Record<string, string> = {
  retrait_magasin: "la vitrine proposera le retrait",
  conseil_whatsapp: "le bouton « Demander conseil » paraîtra sur les fiches",
  skanfact: "les factures partiront",
};
const OU_LE_REGLER: Record<string, string> = {
  retrait_magasin: "Réglages → Livraison",
  conseil_whatsapp: "Réglages → Contact et réseaux",
  skanfact: "backoffice → SkanFact",
};

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}/modules`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const code = String(formulaire.get("module") ?? "");
    const actif = formulaire.get("actif") === "true";
    // Un module hors formule : l'ouvrir d'abord à cette boutique (un écart à sa formule, tracé).
    if (actif && new URL(req.url).searchParams.get("ouvrir") === "1") {
      const { error: e } = await clientService(ip).rpc("console_ouvrir_droit", {
        p_acteur: user.id, p_boutique_id: String(formulaire.get("boutique_id") ?? ""), p_droit: `module.${code}`, p_ouvert: true,
      });
      if (e) return versAvecErreur(retour, messageBase(e));
    }
    const { error } = await clientService(ip).rpc("console_changer_module", {
      p_acteur: user.id,
      p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
      p_module: code,
      p_actif: actif,
    });
    if (error) return versAvecErreur(retour, error.hint === "a_venir" ? (error.message ?? "") : messageBase(error));
    rafraichirVitrine(slug);
    const nom = LIBELLES_MODULES[code] ?? code;
    // Ce qui manque encore au module pour se montrer (…_modules_prets) : le message le dit, au lieu de promettre.
    const { data: manque } = actif
      ? await clientService(ip).rpc("console_module_manque", { p_boutique_id: String(formulaire.get("boutique_id") ?? ""), p_module: code })
      : { data: null };
    const ouvert = actif && new URL(req.url).searchParams.get("ouvrir") === "1" ? " Il lui est ouvert en plus de sa formule (onglet Formule)." : "";
    return vers(`${retour}?${new URLSearchParams({
      // Le paiement en ligne attend encore le compte Konnect de la boutique (migration …_konnect).
      // Le studio photo et la rédaction sont des outils du backoffice : la vitrine n'en montre rien.
      ok: actif
        ? code === "paiement_en_ligne"
          ? `« ${nom} » activé : la boutique branche maintenant son compte Konnect (Réglages → Paiement), puis l'allume.${ouvert}`
          : code === "studio_photo"
            ? `« ${nom} » activé : chaque photo d'un produit propose « Passer au studio » au backoffice.${ouvert}`
            : code === "redaction"
              ? `« ${nom} » activé : la fiche de chaque produit propose « Rédiger la description » au backoffice.${ouvert}`
              : `« ${nom} » activé : ${manque ? `${OU_IL_SE_MONTRE[code] ?? "la vitrine le proposera"} dès que la boutique aura donné ${manque} (${OU_LE_REGLER[code] ?? "ses Réglages"}).` : DES_MAINTENANT[code] ?? "la vitrine le propose dès maintenant."}${ouvert}`
        : code === "studio_photo"
          ? `« ${nom} » coupé : les photos déjà passées au studio restent.`
          : code === "redaction"
            ? `« ${nom} » coupé : les descriptions déjà enregistrées restent.`
            : `« ${nom} » coupé : la vitrine ne le propose plus.`,
    })}`);
  });
}
