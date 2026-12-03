"use client";

import { Icone } from "./Icone";

/** Ouvre la boîte d'impression du navigateur, où l'on choisit aussi « Enregistrer en PDF » —
 *  le bouton le dit (revue de Luna, R6) : un bordereau en PDF s'envoie au livreur par WhatsApp. */
export function BoutonImprimer({ libelle = "Imprimer", classe = "btn btn-primaire" }: { libelle?: string; classe?: string }) {
  return (
    <button type="button" className={classe} onClick={() => window.print()}
            title="Dans la fenêtre qui s'ouvre : imprimer, ou « Enregistrer en PDF » pour l'envoyer par WhatsApp">
      <Icone nom="fichier" /> {libelle} <span className="btn-suffixe">ou PDF</span>
    </button>
  );
}
