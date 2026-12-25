"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bulle, Coche, Enveloppe } from "./Icones";
import { SuggestionEmail } from "./SuggestionEmail";
import { emailValide } from "@/lib/connexion";
import type { ConfirmationCommande } from "@/lib/commande";
import { t } from "@/lib/i18n";

/* ============================================================================
   GARDER UNE TRACE DE SA COMMANDE, sur la page de fin — qui s'est connecté
   par SMS n'a donné aucun e-mail : rien ne lui arrivait après « Merci », et
   la page ne le disait pas (testeurs du 23/12, N013). On dit donc ce qui part
   vraiment (les réglages de la boutique), on propose un e-mail quand il en
   manque un, le message WhatsApp déjà écrit, et toujours le numéro à noter :
   avec le téléphone, il retrouve la commande sans compte.
   ========================================================================== */

export function GarderCommande({ numero, recente, retrait, confirmation, email, whatsapp }: {
  numero: string;
  /** Pas encore confirmée : son premier e-mail vient de partir. */
  recente: boolean;
  /** Au magasin : c'est « prête » qu'il faut savoir, pas où en est le colis. */
  retrait: boolean;
  confirmation: ConfirmationCommande;
  /** L'adresse de la commande, si elle en porte une. */
  email: string | null;
  /** Le lien WhatsApp vers la boutique, le message déjà écrit ; null sans WhatsApp. */
  whatsapp: string | null;
}) {
  const id = useId();
  const [copie, setCopie] = useState(false);
  const [saisie, setSaisie] = useState("");
  const [quitte, setQuitte] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [parti, setParti] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  // Revenue par « Retour » depuis la mémoire du navigateur : relue, pour ne rien montrer d'une commande oubliée (N026).
  useEffect(() => {
    const revient = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pageshow", revient);
    return () => window.removeEventListener("pageshow", revient);
  }, []);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    if (!emailValide(saisie)) {
      setErreur(t.connexion.emailInvalide);
      champ.current?.focus();
      return;
    }
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/commande/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: saisie.trim() }) })
      .then((x) => x.json() as Promise<{ ok: boolean; raison?: string }>).catch(() => ({ ok: false, raison: "erreur" }));
    setEnvoi(false);
    if (r.ok) setParti(saisie.trim().toLowerCase());
    else setErreur(r.raison === "email" ? t.connexion.emailInvalide : r.raison === "deja" ? t.garder.deja : t.garder.erreur);
  }

  const parMessage = confirmation.message === "sms" ? t.garder.parSms : confirmation.message === "whatsapp" ? t.garder.parWhatsapp : null;
  return (
    <section className="garder" aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`}>{t.garder.titre}</h2>
      <p className="garder-numero">
        <span className="legende">{t.garder.numero}</span>
        <bdi>{numero}</bdi>
        <button type="button" className="btn-lien" onClick={() => { void navigator.clipboard?.writeText(numero).then(() => setCopie(true), () => {}); }}>
          {copie ? t.garder.copie : t.garder.copier}
        </button>
        <span className="sr-only" role="status">{copie ? t.garder.copie : ""}</span>
      </p>
      <p className="legende">{t.garder.aide} <a className="lien-souligne" href="/suivi">{t.suivi.titre}</a>.</p>

      {parti || confirmation.courriel === "connue" ? (
        <p className="garder-part" role="status"><Enveloppe taille={16} /> <span>{parti || recente ? t.garder.parEmail(parti ?? email) : t.garder.parEmailEnsuite(email)}</span></p>
      ) : null}
      {parMessage ? <p className="garder-part"><Coche taille={16} /> <span>{parMessage}</span></p> : null}
      {confirmation.courriel === "non" && !parMessage ? <p className="legende garder-rien">{t.garder.aucunMessage}</p> : null}

      {confirmation.courriel === "a_donner" && !parti ? (
        <form className="garder-email champ" onSubmit={envoyer} noValidate>
          <label htmlFor={`${id}-email`}>{t.garder.email} <span className="facultatif">({t.commande.facultatif})</span></label>
          {parMessage ? null : <p id={`${id}-sans`} className="legende garder-rien">{t.garder.sansEmail(retrait)}</p>}
          <div className="tunnel-rangee">
            <input ref={champ} id={`${id}-email`} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
              placeholder={t.connexion.emailExemple} value={saisie} aria-invalid={erreur ? true : undefined} aria-describedby={parMessage ? `${id}-erreur` : `${id}-sans ${id}-erreur`}
              onChange={(e) => setSaisie(e.target.value.slice(0, 254))} onBlur={() => setQuitte(true)} />
            <button type="submit" className="btn btn-second" disabled={envoi} aria-busy={envoi || undefined}>{envoi ? t.garder.envoi : t.garder.envoyer}</button>
          </div>
          <SuggestionEmail valeur={saisie} montre={quitte} onChoisir={(c) => { setSaisie(c); champ.current?.focus(); }} />
          <p id={`${id}-erreur`} className="champ-erreur" role={erreur ? "alert" : undefined}>{erreur}</p>
        </form>
      ) : null}

      {whatsapp ? (
        <a className="btn btn-second garder-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer"><Bulle taille={18} /> {t.garder.whatsapp}</a>
      ) : null}
    </section>
  );
}
