import type { Metadata } from "next";
import { Gabarit } from "@/components/Gabarit";
import { RecuClient } from "@/components/RecuClient";
import { cadre as chargeCadre } from "@/lib/boutique";
import { t } from "@/lib/i18n";
import { vendeurDevis } from "@/lib/gestion/devis";
import { identiteLegale, nomJuridique } from "@/lib/legal";
import { urlFichier } from "@/lib/photos";
// Ici et pas dans RecuClient : partagée par deux composants du navigateur, elle appelle un morceau qui n'existe pas (404).
import "@/app/devis-lien.css";

/* ============================================================================
   LE REÇU DU CLIENT — /compte/recu?n=<numéro>, depuis le détail d'une de ses
   commandes (bêta, Hajer H013 : « impossible de trouver une facture, ni même le
   détail »). La page servie ne dit que qui vend ; la commande se lit dans le
   navigateur, avec la session de l'acheteur (components/RecuClient.tsx). Jamais
   indexée, jamais en cache (la façade pose `no-store`, comme sur /compte).
   ========================================================================== */

export const metadata: Metadata = { title: t.compte.recu.meta, robots: { index: false, follow: false } };

export default async function PageRecu({ params }: { params: Promise<{ boutique: string }> }) {
  const cadre = await chargeCadre((await params).boutique);
  const id = identiteLegale(cadre);
  const logo = cadre.theme.logo;
  return (
    <Gabarit className="enveloppe flex-1 compte-page dl-page">
      <RecuClient boutiqueId={cadre.boutique.id} vendeur={vendeurDevis(id, nomJuridique(id), logo ? { src: urlFichier(logo.chemin), image: logo.mode === "image", ratio: logo.ratio } : null)} />
    </Gabarit>
  );
}
