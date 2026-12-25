"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Icone } from "@/components/console/Icone";
import { factureDAbord } from "@/lib/gestion/facture-ou";
import { dePassage } from "@/lib/gestion/libelles";

/* ============================================================================
   CORRIGER LE NOM OU LE TÉLÉPHONE — un chiffre faux, et le livreur ne joint
   personne : il fallait annuler et ressaisir (bêta, Slim S018). Et le cadeau :
   « c'est ma mère qui reçoit », avec son numéro à elle pour le livreur (S015).
   Route …/contact → public.gestion_modifier_contact. Même en route : c'est
   souvent là qu'on l'apprend. Sans numéro (vendu au comptoir, puis un échange
   à retirer), le même geste l'ajoute (alpha, Mourad N104).
   ========================================================================== */

type Contact = { nom: string; telephone: string; recoit_nom: string; recoit_telephone: string };
type Reponse = { ok: boolean; raison?: string; inchangee?: boolean; colis_cree?: boolean; partie?: boolean };

const REFUS: Record<string, string> = {
  nom: "Le nom compte 2 à 80 caractères.",
  telephone: "Ce numéro n'est pas un numéro tunisien : huit chiffres.",
  recoit_nom: "Le nom de la personne qui reçoit compte 2 à 80 caractères.",
  recoit_telephone: "Le numéro de la personne qui reçoit n'est pas un numéro tunisien : huit chiffres.",
  facturee: "Sa facture est déjà faite à ce nom : le nom ne change plus ici. Le téléphone, si.",
  finie: "La commande est terminée entre-temps : son contact ne change plus.",
  comptoir: "Vendue au comptoir : corrigez plutôt la fiche du client.",
  role: "Corriger le contact revient à qui confirme les commandes.",
  session: "Votre session a expiré : reconnectez-vous, puis recommencez.",
};
const FAUTIF: Record<string, keyof Contact> = { nom: "nom", facturee: "nom", telephone: "telephone", recoit_nom: "recoit_nom", recoit_telephone: "recoit_telephone" };

export function ModifierContact({ slug, numero, actuel, domicile, compte = false, factureIci = null, peutAnnulerFacture = false }: {
  slug: string; numero: string; actuel: Contact;
  /** Livrée à domicile : quelqu'un d'autre peut recevoir le colis. */
  domicile: boolean;
  /** Il a un compte : sa fiche garde le numéro avec lequel il se connecte (private.change_telephone ; alpha, Nadia N097). */
  compte?: boolean;
  /** La facture faite ici, en cours : elle s'annule par un avoir avant de corriger ; et qui lit peut-il le faire ? */
  factureIci?: string | null; peutAnnulerFacture?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const sansNumero = !actuel.telephone;
  // « Client comptoir » n'est pas son nom : il se demande avec son numéro.
  const depart: Contact = dePassage(actuel) ? { ...actuel, nom: "" } : actuel;
  const [c, setC] = useState<Contact>(depart);
  const [autre, setAutre] = useState(Boolean(actuel.recoit_nom || actuel.recoit_telephone));
  const [envoi, setEnvoi] = useState(false);
  const [raison, setRaison] = useState<string | null>(null);
  const change = (k: keyof Contact, v: string) => { setC((x) => ({ ...x, [k]: v })); setRaison(null); };
  const voulu: Contact = autre ? c : { ...c, recoit_nom: "", recoit_telephone: "" };
  const inchange = (Object.keys(actuel) as (keyof Contact)[]).every((k) => voulu[k].trim() === actuel[k].trim());
  const incomplet = sansNumero && (!voulu.nom.trim() || !voulu.telephone.trim());
  // « Ajoutez-le », dans l'étape en cours : le formulaire s'ouvre, sans un second geste.
  useEffect(() => {
    const clic = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('a[href$="#contact"]')) setOuvert(true); };
    document.addEventListener("click", clic);
    return () => document.removeEventListener("click", clic);
  }, []);

  async function envoyer() {
    setEnvoi(true);
    setRaison(null);
    const r = await fetch(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}/contact`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contact: voulu }),
    }).then((x) => x.json() as Promise<Reponse>).catch(() => ({ ok: false, raison: "erreur" }) as Reponse);
    setEnvoi(false);
    if (!r.ok) return setRaison(r.raison ?? "erreur");
    setOuvert(false);
    if (!r.inchangee) router.replace(`/gestion/${slug}/commandes/${encodeURIComponent(numero)}?fait=${sansNumero ? "numero" : r.partie ? "contact-parti" : r.colis_cree ? "contact-colis" : "contact"}`);
  }

  if (!ouvert) {
    return (
      <button type="button" id="contact" className="btn btn-second btn-petit bo-adresse-modifier" onClick={() => setOuvert(true)}>
        <Icone nom={sansNumero ? "telephone" : "crayon"} taille={14} /> {sansNumero ? "Ajouter son numéro" : "Corriger le nom ou le téléphone"}
      </button>
    );
  }

  const fautif = raison ? FAUTIF[raison] : undefined;
  // Facturée ici : le nom attend l'avoir, le téléphone non.
  const refus = raison === "facturee" && factureIci ? `${factureDAbord(factureIci, peutAnnulerFacture)} Le téléphone, lui, se corrige tout de suite.`
    : raison ? REFUS[raison] ?? "Le changement n'a pas abouti. Réessayez dans un instant." : null;
  const champ = (k: keyof Contact, libelle: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className="champ">
      <label htmlFor={`${id}-${k}`}>{libelle}</label>
      <input id={`${id}-${k}`} value={c[k]} onChange={(e) => change(k, e.target.value)} autoComplete="off" aria-invalid={fautif === k || undefined}
        aria-describedby={fautif === k ? `${id}-refus` : undefined} {...props} />
    </div>
  );
  return (
    <form id="contact" className="bo-modif" aria-labelledby={`${id}-titre`} noValidate onSubmit={(e) => { e.preventDefault(); if (!envoi && !inchange && !incomplet) void envoyer(); }}>
      <p id={`${id}-titre`} className="bo-modif-titre"><b>{sansNumero ? "Ajouter son numéro" : "Corriger le nom ou le téléphone"}</b>{sansNumero ? " : vous pourrez le prévenir." : compte ? " de cette commande. Son compte garde l'ancien numéro : c'est avec lui qu'il se connecte." : " : la fiche du client suit."}</p>
      <div className="bo-adresse-champs">
        {champ("nom", "Nom du client", { maxLength: 80 })}
        {champ("telephone", "Son téléphone", { type: "tel", inputMode: "tel", maxLength: 20 })}
        {domicile ? (
          <label className="bo-echange-case">
            <input type="checkbox" checked={autre} onChange={(e) => { setAutre(e.target.checked); setRaison(null); }} />
            <span>Quelqu&apos;un d&apos;autre reçoit le colis</span>
          </label>
        ) : null}
        {autre ? (
          <>
            {champ("recoit_nom", "Qui reçoit", { maxLength: 80 })}
            {champ("recoit_telephone", "Son téléphone, pour le livreur", { type: "tel", inputMode: "tel", maxLength: 20 })}
          </>
        ) : null}
      </div>
      {refus ? <p id={`${id}-refus`} className="bo-modif-refus" role="alert">{refus}</p> : null}
      <div className="bo-modif-actions">
        <button type="submit" className="btn btn-primaire" disabled={envoi || inchange || incomplet} aria-busy={envoi || undefined}><Icone nom="coche" taille={16} /> Enregistrer</button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setC(depart); setAutre(Boolean(actuel.recoit_nom || actuel.recoit_telephone)); setRaison(null); }}>Annuler</button>
      </div>
    </form>
  );
}
