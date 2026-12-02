"use client";

import { useSearchParams } from "next/navigation";

/* ============================================================================
   « CET ÉCRAN N'EST PAS OUVERT À VOTRE RÔLE » — un écran réservé (Équipe,
   Encaissements, Tableau de bord, Nouveau produit…) renvoie vers un écran
   voisin ; sans un mot, on croit à un lien cassé. Le renvoi porte
   `?reserve=<écran>` : ce bandeau dit lequel et à qui le demander ; il
   s'efface dès qu'on va ailleurs.
   Seuls les écrans de la liste sont nommés : l'adresse ne fait dire au
   backoffice que ce qui est prévu ici.
   ========================================================================== */

export const ECRANS_RESERVES: Record<string, { nom: string; qui: string }> = {
  equipe: { nom: "Équipe", qui: "au propriétaire et à l'administrateur" },
  clients: { nom: "Clients", qui: "au propriétaire, à l'administrateur et à la confirmation" },
  devis: { nom: "Devis", qui: "au propriétaire, à l'administrateur et à la confirmation" },
  encaissements: { nom: "Encaissements", qui: "au propriétaire et à l'administrateur" },
  tableau: { nom: "Tableau de bord", qui: "au propriétaire et à l'administrateur" },
  visites: { nom: "Visites", qui: "au propriétaire et à l'administrateur" },
  lettre: { nom: "Lettre", qui: "au propriétaire et à l'administrateur" },
  produit: { nom: "Nouveau produit", qui: "au propriétaire et à l'administrateur" },
  prix: { nom: "Prix en série", qui: "au propriétaire et à l'administrateur" },
  saisie: { nom: "Saisir une commande", qui: "au propriétaire, à l'administrateur et à la confirmation" },
  client: { nom: "Nouveau client", qui: "au propriétaire, à l'administrateur et à la confirmation" },
  reception: { nom: "Réception d'un arrivage", qui: "au propriétaire, à l'administrateur et à la préparation" },
  arrivages: { nom: "Arrivages", qui: "au propriétaire, à l'administrateur et à la préparation" },
  inventaire: { nom: "Inventaire", qui: "au propriétaire, à l'administrateur et à la préparation" },
  transfert: { nom: "Transférer des pièces", qui: "au propriétaire, à l'administrateur et à la préparation" },
};

export function AvisReserve({ role }: { role: string }) {
  const e = ECRANS_RESERVES[useSearchParams().get("reserve") ?? ""];
  if (!e) return null;
  return (
    <p className="message avis-reserve" role="status">
      <b>« {e.nom} » n&apos;est pas ouvert à votre rôle{role ? ` (${role})` : ""}.</b>{" "}
      Cet écran est réservé {e.qui} : demandez au propriétaire de la boutique s&apos;il vous le faut.
    </p>
  );
}
