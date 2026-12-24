"use client";

import { useCallback, useState } from "react";
import { ChoixClient, type ClientDuDevis } from "./ChoixClient";
import { FormDevis } from "./FormDevis";
import type { CatalogueDevis, ClientTrouve } from "@/lib/gestion/devis";

/* ============================================================================
   NOUVEAU DEVIS — le client, puis la liste (FormDevis) : un artisan appelle ou
   envoie sa liste par WhatsApp, l'équipe la compose pour lui. Le client choisi
   décide des prix proposés (les siens, s'il a un compte professionnel) et de
   son règlement ; en changer garde la liste.
   ========================================================================== */
export function NouveauDevis({ base, clients, catalogue, client, cle, aujourdhui, lienTva }: {
  /** /gestion/<slug>/devis */
  base: string;
  /** Où chercher un client. */
  clients: string;
  catalogue: CatalogueDevis;
  /** Depuis la fiche d'un client : déjà choisi. */
  client: ClientTrouve | null;
  cle: string;
  aujourdhui: string;
  lienTva: string;
}) {
  const [pour, setPour] = useState<ClientDuDevis>({ pret: Boolean(client), pro: Boolean(client?.pro), reglement: client?.reglement ?? null, choisi: client });
  const change = useCallback((c: ClientDuDevis) => setPour(c), []);
  return (
    <FormDevis
      action={`${base}/enregistrer`} base={base} lignes={[]} catalogue={catalogue}
      champs={<input type="hidden" name="cle" value={cle} />}
      entete={
        <section className="dv-client" aria-labelledby="t-dv-client">
          <h2 id="t-dv-client">Pour qui</h2>
          <ChoixClient url={clients} initial={client} ouvrePro={catalogue.direction && catalogue.pro} verification={catalogue.verification} onChange={change} />
        </section>
      }
      pretClient={pour.pret ? null : "le client"}
      frais={null} tarif={catalogue.tarif} tvaLivraison={catalogue.tva_livraison} prixPro={pour.pro} note={null} version={null} envoye={false}
      direction={catalogue.direction} marge={catalogue.marge} echeance={catalogue.echeance && pour.pro} reglement={pour.reglement}
      aujourdhui={aujourdhui} lienTva={lienTva}
    />
  );
}
