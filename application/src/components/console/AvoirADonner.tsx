import { BoutonCopier } from "./BoutonCopier";
import { Icone } from "./Icone";
import { formateMontant } from "@/lib/prix";
import { messageAvoir, recoitDesMessages } from "@/lib/gestion/prevenir";
import { lienWhatsApp } from "@/lib/gestion/libelles";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   UN AVOIR, ET DE QUOI LE DONNER — le code, ce qu'il en reste, puis WhatsApp
   ou « Copier ». Sur la commande, sur le SAV, sur la fiche du client : il
   fallait dicter « AVOIR-29E39E526A » au téléphone (alpha, nadia N081).
   ========================================================================== */

const JOUR_AN = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

export type AQui = { prenom: string; telephone: string; boutique: string };

export function AvoirADonner({ avoir, montant, a, commande }: {
  avoir: { code: string; fin: string | null; solde_millimes: number };
  /** Ce qu'il valait en le donnant : le reste se dit quand il a déjà servi. */
  montant?: number; a: AQui; commande: string;
}) {
  const vide = avoir.solde_millimes <= 0;
  return (
    <span className="bo-avoir">
      <span>
        {vide ? "Son code : " : "Code à donner au client : "}<b className="bo-avoir-code">{avoir.code}</b>
        <span className="discret">
          {vide ? " · utilisé en entier"
            : `${montant === undefined ? ` · ${formateMontant(avoir.solde_millimes)} TND` : ""} · à dépenser sur le site, au téléphone ou au magasin${montant !== undefined && avoir.solde_millimes < montant ? ` · il reste ${formateMontant(avoir.solde_millimes)} TND` : ""}${avoir.fin ? ` · valable jusqu'au ${JOUR_AN.format(new Date(avoir.fin))}` : ""}`}
        </span>
      </span>
      {vide ? null : (
        <span className="bo-avoir-gestes">
          {recoitDesMessages(a.telephone) ? (
            <a className="btn btn-second btn-petit bo-whatsapp" target="_blank" rel="noopener noreferrer"
               href={lienWhatsApp(a.telephone, messageAvoir({ ...a, numero: commande, soldeMillimes: avoir.solde_millimes, code: avoir.code, jusquau: avoir.fin ? JOUR_AN.format(new Date(avoir.fin)) : null }))}>
              <Icone nom="message" taille={14} /> Lui envoyer sur WhatsApp
            </a>
          ) : null}
          <BoutonCopier texte={avoir.code} libelle="Copier le code" classe="btn btn-second btn-petit" />
        </span>
      )}
    </span>
  );
}
