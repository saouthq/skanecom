"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { lienWhatsAppPartage } from "@/lib/console/equipe";
import { adresseDite, messageDePartage, messageEtLien } from "@/lib/gestion/partager";
import { BoutonCopier } from "./BoutonCopier";
import { Icone } from "./Icone";

/* ============================================================================
   « PARTAGER MA BOUTIQUE » — sur « Aujourd'hui », une fois la boutique
   ouverte. Le bouton montre d'abord le message prêt et le lien : on voit ce
   qui partira, on le change. Puis « Envoyer » ouvre la feuille de partage du
   téléphone (WhatsApp, Messenger, Instagram… ce que la personne a) ; sur un
   ordinateur, qui n'en a pas toujours, restent WhatsApp et la copie.
   ========================================================================== */

const sansAbonnement = () => () => undefined;
const partageDuTelephone = () => typeof navigator.share === "function";

export function PartagerBoutique({ nom, adresse }: { nom: string; adresse: string }) {
  const id = useId();
  const [message, setMessage] = useState(() => messageDePartage(nom));
  const natif = useSyncExternalStore(sansAbonnement, partageDuTelephone, () => false);
  const entier = messageEtLien(message, adresse);

  async function envoyer() {
    try {
      await navigator.share({ title: nom, text: message.trim(), url: adresse });
    } catch {
      // Refermée sans choisir, ou refusée par le navigateur : le message et les autres gestes restent là.
    }
  }

  return (
    <>
      <button type="button" popoverTarget={`${id}-partage`} className="btn btn-second"><Icone nom="lien" /> Partager ma boutique</button>
      <div id={`${id}-partage`} popover="auto" className="confirmation partage-boutique" role="dialog" aria-labelledby={`${id}-titre`}>
        <p id={`${id}-titre`} className="confirmation-titre">Partager ma boutique</p>
        <div className="champ">
          <label htmlFor={`${id}-message`}>Le message, à changer si vous voulez</label>
          <textarea id={`${id}-message`} className="entree" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
        </div>
        <p className="confirmation-texte">Le lien suit le message : <strong>{adresseDite(adresse)}</strong></p>
        <div className="partage-gestes">
          {natif ? <button type="button" className="btn btn-primaire" onClick={() => void envoyer()}><Icone nom="message" /> Envoyer</button> : null}
          <a className={`btn ${natif ? "btn-second" : "btn-succes"}`} href={lienWhatsAppPartage(entier)} target="_blank" rel="noopener noreferrer"><Icone nom="message" /> WhatsApp</a>
          <BoutonCopier texte={adresse} classe="btn btn-second" />
        </div>
        <p className="aide">Pour une story Instagram : copiez le lien, puis collez-le dans l&apos;autocollant « Lien ».</p>
        <button type="button" popoverTarget={`${id}-partage`} popoverTargetAction="hide" className="btn btn-second btn-petit">Fermer</button>
      </div>
    </>
  );
}
