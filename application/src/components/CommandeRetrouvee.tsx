"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { envoiSansReponse, oublieEnvoi } from "@/lib/commande";
import { retrouveCommande } from "@/lib/commande-retrouvee";
import { t } from "@/lib/i18n";
import { Coche, Croix } from "./Icones";

/* ============================================================================
   « VOTRE COMMANDE EST BIEN ENREGISTRÉE » — au retour dans la boutique, quand
   la page s'est fermée (ou le réseau coupé) pendant l'envoi : la commande est
   peut-être passée sans que rien l'ait dit. On la cherche trois fois en une
   quinzaine de secondes (l'envoi peut encore être en route) ; trouvée, le
   panier est vidé et cette ligne le dit, sur toutes les pages. Rien
   d'arrivé : le panier est intact, et confirmer de nouveau ne double rien.
   ========================================================================== */

const ESSAIS_MS = [0, 4000, 11000];

export function CommandeRetrouvee({ boutique }: { boutique: string }) {
  const chemin = usePathname();
  const [numero, setNumero] = useState<string | null>(null);
  useEffect(() => {
    if (!envoiSansReponse(boutique)) return;
    let actif = true;
    const minuteurs = ESSAIS_MS.map((delai, i) => window.setTimeout(async () => {
      if (!actif || !envoiSansReponse(boutique)) return;
      const trouvee = await retrouveCommande(boutique);
      if (!actif) return;
      if (typeof trouvee === "object") setNumero(trouvee.numero);
      else if (trouvee === "rien" && i === ESSAIS_MS.length - 1) oublieEnvoi(boutique);
    }, delai));
    return () => { actif = false; minuteurs.forEach((m) => window.clearTimeout(m)); };
  }, [boutique]);
  // La page de fin et la page de commande le disent déjà, en grand.
  if (!numero || chemin?.endsWith("/commande/merci") || chemin?.endsWith("/commande")) return null;
  return (
    <div className="commande-retrouvee" role="status">
      <Coche taille={18} />
      <p>{t.commande.retrouveeAvant} <bdi>{numero}</bdi> {t.commande.retrouveeApres} <a href="/commande/merci">{t.commande.dejaPasseeRevoir}</a></p>
      <button type="button" className="commande-retrouvee-fermer" onClick={() => setNumero(null)} aria-label={t.catalogue.fermer}><Croix taille={16} /></button>
    </div>
  );
}
