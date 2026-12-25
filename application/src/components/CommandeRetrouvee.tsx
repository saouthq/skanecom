"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { commandeADire, commandeDite, ecouteCommandePassee, envoiSansReponse, oublieEnvoi } from "@/lib/commande";
import { retrouveCommande } from "@/lib/commande-retrouvee";
import { t } from "@/lib/i18n";
import { usePanierLu } from "@/lib/panier";
import { Coche, Croix } from "./Icones";

/* ============================================================================
   « VOTRE COMMANDE EST BIEN ENREGISTRÉE » — quand la page s'est fermée avant
   d'ouvrir la page de fin :
   · la réponse était arrivée : la commande est notée, le panier déjà vidé ;
   · elle s'est perdue (page fermée ou réseau coupé pendant l'envoi) : on
     cherche la commande trois fois en une quinzaine de secondes (l'envoi peut
     encore être en route). Rien d'arrivé : le panier est intact, et confirmer
     de nouveau ne double rien.
   La ligne se lit sur toutes les pages et dans tous les onglets, une
   demi-heure, jusqu'à la page de fin ou la croix (alpha, clients N058).
   ========================================================================== */

const ESSAIS_MS = [0, 4000, 11000];

const useCommandeADire = (boutique: string) => useSyncExternalStore(ecouteCommandePassee, () => commandeADire(boutique), () => null);

/** Le tiroir du panier vide couvre la ligne du haut : il dit lui-même pourquoi il est vide. */
export function PourquoiVide({ boutique }: { boutique: string }) {
  const numero = useCommandeADire(boutique);
  if (!numero) return <p className="legende">{t.panier.videTexte}</p>;
  return (
    <p className="legende">
      {t.commande.retrouveeAvant} <bdi>{numero}</bdi> {t.commande.retrouveeApres}<br /><a className="btn-lien" href="/commande/merci">{t.commande.dejaPasseeRevoir}</a>
    </p>
  );
}

export function CommandeRetrouvee({ boutique }: { boutique: string }) {
  const chemin = usePathname();
  const panier = usePanierLu();
  const numero = useCommandeADire(boutique);
  useEffect(() => {
    if (!envoiSansReponse(boutique)) return;
    let actif = true;
    const minuteurs = ESSAIS_MS.map((delai, i) => window.setTimeout(async () => {
      if (!actif || !envoiSansReponse(boutique)) return;
      const trouvee = await retrouveCommande(boutique);
      if (actif && trouvee === "rien" && i === ESSAIS_MS.length - 1) oublieEnvoi(boutique);
    }, delai));
    return () => { actif = false; minuteurs.forEach((m) => window.clearTimeout(m)); };
  }, [boutique]);
  // La page de fin le dit déjà, en grand ; celle de commande aussi, tant qu'un nouveau panier ne la remplit pas.
  if (!numero || chemin?.endsWith("/commande/merci") || (chemin?.endsWith("/commande") && !panier?.lignes.length)) return null;
  return (
    <div className="commande-retrouvee" role="status">
      <Coche taille={18} />
      <p>{t.commande.retrouveeAvant} <bdi>{numero}</bdi> {t.commande.retrouveeApres} <a href="/commande/merci">{t.commande.dejaPasseeRevoir}</a></p>
      <button type="button" className="commande-retrouvee-fermer" onClick={() => commandeDite(boutique)} aria-label={t.catalogue.fermer}><Croix taille={16} /></button>
    </div>
  );
}
