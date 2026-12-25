"use client";

import { useState } from "react";
import { Coche, Panier } from "./Icones";
import { ajouteAuPanier, annonceAjout } from "@/lib/panier";
import { photoVisible } from "@/lib/envol";
import { doubleAppui } from "@/lib/double-appui";
import { prixApplique, prixAuPanier, usePrixPro } from "@/lib/prix-pro";
import { t } from "@/lib/i18n";
import type { LignePanier } from "@/lib/panier-contrat";
import { useCommandeEnLigne } from "./CommandeEnLigne";
import { useStockFrais } from "@/lib/stock-frais";

/* L'ajout direct depuis une carte (gabarit technique) — seulement quand le
   produit n'a qu'UNE déclinaison, en stock : il n'y a rien à choisir, on ne
   fait pas ouvrir la fiche pour rien. Sinon la carte propose « Choisir ».
   Une déclinaison vendue par lot (des vis par dix) s'ajoute par son minimum,
   et le bouton le dit : « Ajouter ×10 ». */
export function AjoutRapide({ ligne, stock: servi, nom, produitId, repli }: {
  ligne: Omit<LignePanier, "ajouteLe">;
  stock: number;
  nom: string;
  /** Pour le prix pro d'un pro connecté (module comptes_pro). */
  produitId: string;
  /** Vendue depuis que la page a été gardée en cache : le lien vers sa fiche, à la place. */
  repli: React.ReactNode;
}) {
  const [ajoute, setAjoute] = useState(false);
  const pro = usePrixPro([produitId]);
  const ouverte = useCommandeEnLigne();
  const frais = useStockFrais([produitId])[produitId];
  const stock = frais ? (frais[ligne.varianteId]?.stock ?? 0) : servi;
  // Un site vitrine ne vend pas en ligne : la carte mène à sa fiche, rien d'autre.
  if (!ouverte) return null;
  if (stock <= 0 || stock < ligne.quantite) return repli;
  return (
    <button
      type="button"
      className="btn btn-primaire btn-bloc te-carte-ajout"
      data-ajoute={ajoute ? "" : undefined}
      aria-label={`${ligne.quantite > 1 ? t.produit.ajouterLot(ligne.quantite) : t.produit.ajouterAuPanier} — ${nom}`}
      onClick={(e) => {
        if (doubleAppui(ligne.varianteId)) return;
        const prix = prixApplique(pro, { id: ligne.varianteId, prix_millimes: ligne.prixMillimesAjout });
        ajouteAuPanier({ ...ligne, produitId, ...prixAuPanier(ligne.prixMillimesAjout, prix) }, stock);
        setAjoute(true);
        // La photo de la carte part vers le panier.
        const bouton = e.currentTarget;
        annonceAjout({
          libelle: ligne.libelle,
          quantite: ligne.quantite,
          prixMillimes: prix,
          ...(ligne.image ? { image: ligne.image } : {}),
          depuis: photoVisible(bouton.closest(".te-carte")) ?? bouton,
          bouton,
          auClavier: e.detail === 0,
        });
      }}
    >
      {ajoute ? <Coche taille={18} /> : <Panier taille={18} />}
      {ajoute ? t.panier.ajoute : ligne.quantite > 1 ? `${t.produit.ajouter} ×${ligne.quantite}` : t.produit.ajouter}
    </button>
  );
}
