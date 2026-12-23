"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Enveloppe, Telephone } from "./Icones";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { chiffresTelephone, demandeGardee, estFixe, gardeDemande, telephoneLisible } from "@/lib/commande";
import { CHIFFRES_CODE, canauxDe, emailValide, refusDuCode, suggestionEmail, type Canal, type Verification } from "@/lib/connexion";
import { SuggestionEmail } from "./SuggestionEmail";
import { t } from "@/lib/i18n";
import { useControleRobot } from "@/lib/turnstile-navigateur";

/* ============================================================================
   LA CONNEXION DE L'ACHETEUR — un code reçu par SMS (six chiffres) ou par
   e-mail (huit) selon le réglage de la boutique (compte.verification) : le numéro
   ou l'adresse, puis le code — tapé, il vaut confirmation, sans autre clic.
   Avec « les deux », l'acheteur choisit d'un geste ; le SMS vient d'abord.

   <Identification> : les champs seuls, là où la connexion est une étape
   d'un formulaire (le tunnel) ; <Connexion> : la même chose dans son
   encadré, là où il en faut une sans quitter la page (Mes commandes, la
   demande de devis, le lien d'un devis). Un seul compte pour tous : la
   session qui s'ouvre, les pages l'apprennent par
   supabaseNavigateur().auth.onAuthStateChange.
   ========================================================================== */

const ATTENTE_RENVOI = 30;
const rienAEcouter = () => () => {};
/** La boutique de la page, posée par le layout sur <html data-boutique>. */
const boutiqueDeLaPage = () => document.documentElement.dataset.boutique ?? "boutique";

type Envoye = { canal: Canal; valeur: string };

export function Identification({
  verification,
  bouton = "primaire",
  aide = false,
  erreurExterne,
  refSaisie,
  surConnexion,
  canalDabord,
}: {
  verification: Verification;
  /** Le bouton « Recevoir le code » : plein, ou en second (dans le tunnel). */
  bouton?: "primaire" | "second";
  /** Une ligne sous le champ, qui dit à quoi sert le numéro ou l'adresse. */
  aide?: boolean;
  /** Une erreur du formulaire autour (le tunnel envoyé sans connexion). */
  erreurExterne?: string;
  /** Le champ de saisie, pour que le formulaire autour y mette le focus. */
  refSaisie?: (el: HTMLInputElement | null) => void;
  surConnexion?: () => void;
  /** Le canal proposé d'abord, s'il est ouvert (« retrouver la commande passée par e-mail »). */
  canalDabord?: Canal;
}) {
  const id = useId();
  const canaux = canauxDe(verification);
  const [canal, setCanal] = useState<Canal>(canalDabord && canaux.includes(canalDabord) ? canalDabord : canaux[0]);
  const [etape, setEtape] = useState<"saisie" | "code">("saisie");
  const [telephone, setTelephone] = useState("");
  const [email, setEmail] = useState("");
  // La faute de domaine proposée (« gmial.com ») : le champ quitté, ou au premier envoi.
  const [suggestionMontree, setSuggestionMontree] = useState(false);
  // Averti à l'envoi : toucher le bouton fait d'abord quitter le champ, la suggestion n'était pas encore lue.
  const [averti, setAverti] = useState(false);
  const [envoye, setEnvoye] = useState<Envoye | null>(null);
  const [code, setCode] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [verificationEnCours, setVerificationEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(0);
  // Les codes faux déjà essayés, et le code qui ne peut plus l'être (il en faut un nouveau).
  const [essais, setEssais] = useState(0);
  const [epuise, setEpuise] = useState(false);
  const refChamp = useRef<HTMLInputElement | null>(null);
  const refCode = useRef<HTMLInputElement>(null);
  const retourSaisie = useRef(false);

  // Le réglage a changé sous nos pieds (rare) : le canal suit.
  const canalActif: Canal = canaux.includes(canal) ? canal : canaux[0];
  const parSms = canalActif === "sms";
  // La vérification anti-robots (Turnstile, avec les clés de la plateforme) : un SMS coûte, et des codes
  // par e-mail envoyés en rafale au nom de la boutique fermeraient la porte aux vrais clients.
  const { zone: zoneRobot, jeton: jetonRobot } = useControleRobot(etape);

  // Le code demandé avant de quitter la page (lire le SMS dans sa messagerie, N016) : on y revient, le code
  // attendu est le même. Relu une fois le navigateur là : la page servie est la même pour tous.
  const navigateur = useSyncExternalStore(rienAEcouter, () => true, () => false);
  const [demandeRelue, setDemandeRelue] = useState(false);
  if (navigateur && !demandeRelue) {
    setDemandeRelue(true);
    const demande = demandeGardee(boutiqueDeLaPage());
    if (demande && canaux.includes(demande.canal)) {
      setCanal(demande.canal);
      if (demande.canal === "sms") setTelephone(demande.valeur.replace(/^\+216/, ""));
      else setEmail(demande.valeur);
      setEnvoye({ canal: demande.canal, valeur: demande.valeur });
      setEtape("code");
      setAttente(Math.max(0, ATTENTE_RENVOI - demande.age));
    }
  }

  useEffect(() => {
    if (attente <= 0) return;
    const minuterie = window.setTimeout(() => setAttente((a) => a - 1), 1000);
    return () => window.clearTimeout(minuterie);
  }, [attente]);

  // « Modifier le numéro » : le champ reprend le focus en revenant.
  useEffect(() => {
    if (etape === "saisie" && retourSaisie.current) {
      retourSaisie.current = false;
      refChamp.current?.focus();
    }
  }, [etape]);

  async function envoyerCode() {
    let cible: Envoye;
    if (parSms) {
      const huit = chiffresTelephone(telephone);
      if (!huit || estFixe(huit)) {
        setErreur(huit ? t.commande.telephoneFixe : t.commande.telephoneInvalide);
        refChamp.current?.focus();
        return;
      }
      cible = { canal: "sms", valeur: `+216${huit}` };
    } else {
      if (!emailValide(email)) {
        setErreur(t.connexion.emailInvalide);
        refChamp.current?.focus();
        return;
      }
      // Une faute probable : la correction proposée d'abord, une fois ; renvoyer, c'est garder l'adresse.
      if (suggestionEmail(email) && !averti) {
        setAverti(true);
        setSuggestionMontree(true);
        refChamp.current?.focus();
        return;
      }
      cible = { canal: "email", valeur: email.trim().toLowerCase() };
    }
    setEnvoi(true);
    setErreur(null);
    // Par SMS, le numéro annoncé d'abord : le crochet des SMS saura pour
    // quelle boutique le code part (compté à son mois). Il ne bloque que
    // l'anti-robots : sans vérification (clés posées), le crochet n'envoie rien.
    // Par e-mail, l'adresse annoncée de même (/compte/code-email) : avec l'anti-robots, le crochet des
    // e-mails n'envoie un code de connexion que pour une adresse dont l'annonce a été vérifiée.
    {
      const turnstile = await jetonRobot();
      const r = await fetch(cible.canal === "sms" ? "/compte/code-sms" : "/compte/code-email", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(cible.canal === "sms" ? { telephone: cible.valeur, turnstile } : { email: cible.valeur, turnstile }),
      }).catch(() => null);
      if (r?.status === 403 && ((await r.json().catch(() => null)) as { raison?: string } | null)?.raison === "robot") {
        setEnvoi(false);
        setErreur(t.connexion.robot);
        return;
      }
      // Trop de codes par e-mail depuis cette connexion dans l'heure (compte.max_codes_par_visiteur) : aucun ne partirait.
      if (r?.status === 429) {
        setEnvoi(false);
        setErreur(t.connexion.tropDeCodes);
        return;
      }
    }
    // Par e-mail, l'adresse de la boutique en lien de retour : l'e-mail part
    // à son nom et à ses couleurs (le crochet des e-mails, lib/courriels).
    const { error } = await supabaseNavigateur().auth.signInWithOtp(
      cible.canal === "sms"
        ? { phone: cible.valeur }
        : { email: cible.valeur, options: { emailRedirectTo: `${window.location.origin}/compte` } },
    );
    setEnvoi(false);
    if (error) {
      const tropTot = error.status === 429 || /rate|frequen|seconds/i.test(error.message);
      setErreur(tropTot ? t.commande.smsTropTot : cible.canal === "sms" ? t.commande.smsEchec : t.connexion.emailEchec);
      return;
    }
    gardeDemande(boutiqueDeLaPage(), { ...cible, le: Date.now() });
    setEnvoye(cible);
    setCode("");
    setEssais(0);
    setEpuise(false);
    setEtape("code"); // le champ du code prend le focus en apparaissant
    setAttente(ATTENTE_RENVOI);
  }

  async function validerCode(saisie = code) {
    if (verificationEnCours || !envoye || epuise) return;
    const chiffres = CHIFFRES_CODE[envoye.canal];
    if (saisie.length !== chiffres || !/^\d+$/.test(saisie)) {
      setErreur(t.commande.codeAttendu(chiffres));
      return;
    }
    setVerificationEnCours(true);
    setErreur(null);
    const auth = supabaseNavigateur().auth;
    const { data, error } =
      envoye.canal === "sms"
        ? await auth.verifyOtp({ phone: envoye.valeur, token: saisie, type: "sms" })
        : await auth.verifyOtp({ email: envoye.valeur, token: saisie, type: "email" });
    setVerificationEnCours(false);
    if (error || !data.session) {
      const refus = refusDuCode(error, essais);
      setEssais(refus.essais);
      if (refus.raison === "faux" && refus.reste === 0) {
        setEpuise(true);
        setCode("");
        setErreur(t.connexion.codeEpuise);
        return;
      }
      const faux = envoye.canal === "sms" ? t.commande.codeIncorrect : t.connexion.codeIncorrectEmail;
      setErreur(
        refus.raison === "trop" ? t.connexion.tropDEssais
        : refus.raison === "reseau" ? t.connexion.verificationEchec
        : refus.reste <= 3 ? `${faux} ${t.connexion.essaisRestants(refus.reste)}` : faux,
      );
      // Le code refusé reste lisible (une faute se repère), mais sélectionné : le chiffre suivant le remplace.
      // Sans cela, le champ plein (6 chiffres) ignorait la frappe : six effacements au téléphone.
      refCode.current?.focus();
      refCode.current?.select();
      return;
    }
    gardeDemande(boutiqueDeLaPage(), null);
    setEtape("saisie");
    setCode("");
    surConnexion?.();
  }

  function modifier() {
    gardeDemande(boutiqueDeLaPage(), null);
    retourSaisie.current = true;
    setErreur(null);
    setEtape("saisie");
  }

  const erreurMontree = erreur ?? erreurExterne ?? null;
  const classeBouton = bouton === "second" ? "btn btn-second" : "btn btn-primaire";

  if (etape === "code" && envoye) {
    const sms = envoye.canal === "sms";
    const chiffres = CHIFFRES_CODE[envoye.canal];
    return (
      <div className="champ">
        <p className="legende" aria-live="polite">
          {sms ? t.commande.codeEnvoye(telephoneLisible(envoye.valeur)) : t.connexion.codeEnvoyeEmail(envoye.valeur)}{" "}
          <button type="button" className="btn-lien" onClick={modifier}>
            {sms ? t.commande.modifierNumero : t.connexion.modifierEmail}
          </button>
        </p>
        <label htmlFor={`${id}-code`}>{sms ? t.commande.code : t.connexion.codeEmail}</label>
        <div className="tunnel-rangee">
          <input
            id={`${id}-code`}
            ref={refCode}
            className="tunnel-code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={chiffres}
            value={code}
            disabled={epuise}
            aria-invalid={erreurMontree ? true : undefined}
            aria-describedby={`${id}-erreur`}
            onChange={(e) => {
              const saisie = e.target.value.replace(/\D/g, "").slice(0, chiffres);
              setCode(saisie);
              if (saisie.length === chiffres) void validerCode(saisie);
            }}
            onKeyDown={(e: KeyboardEvent) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void validerCode();
              }
            }}
          />
          <button type="button" className="btn btn-primaire" onClick={() => void validerCode()} disabled={verificationEnCours || epuise}>
            {verificationEnCours ? t.commande.verification : t.commande.valider}
          </button>
        </div>
        <p id={`${id}-erreur`} className="champ-erreur" role={erreur ? "alert" : undefined}>{erreurMontree}</p>
        <button type="button" className={epuise ? "btn btn-second tunnel-renvoi" : "btn-lien legende tunnel-renvoi"} onClick={() => void envoyerCode()} disabled={attente > 0 || envoi}>
          {attente > 0 ? t.commande.renvoyerDans(attente) : t.commande.renvoyer}
        </button>
        <div ref={zoneRobot} className="controle-robot" />
      </div>
    );
  }

  const surEntree = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void envoyerCode();
    }
  };
  const lierChamp = (el: HTMLInputElement | null) => {
    refChamp.current = el;
    refSaisie?.(el);
  };
  const decrit = `${aide ? `${id}-aide ` : ""}${id}-erreur`;

  return (
    <div className="identification">
      {canaux.length > 1 ? (
        <fieldset className="identification-canaux">
          <legend>{t.connexion.canaux}</legend>
          <div className="identification-choix">
            {canaux.map((c) => (
              <label key={c} className="identification-canal">
                <input
                  type="radio"
                  name={`${id}-canal`}
                  value={c}
                  checked={canalActif === c}
                  onChange={() => {
                    setCanal(c);
                    setErreur(null);
                  }}
                />
                <span>
                  {c === "sms" ? <Telephone taille={16} /> : <Enveloppe taille={16} />}
                  {c === "sms" ? t.connexion.parSms : t.connexion.parEmail}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="champ">
        <label htmlFor={`${id}-saisie`}>{parSms ? t.commande.telephone : t.connexion.email}</label>
        <div className="tunnel-rangee">
          {parSms ? (
            <div className="tunnel-tel" data-invalide={erreurMontree ? "" : undefined}>
              <span aria-hidden="true">{t.commande.indicatif}</span>
              <input
                id={`${id}-saisie`}
                ref={lierChamp}
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="20 123 456"
                value={telephone}
                aria-invalid={erreurMontree ? true : undefined}
                aria-describedby={decrit}
                onChange={(e) => setTelephone(e.target.value.slice(0, 20))}
                onKeyDown={surEntree}
              />
            </div>
          ) : (
            <input
              id={`${id}-saisie`}
              ref={lierChamp}
              className="identification-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t.connexion.emailExemple}
              value={email}
              aria-invalid={erreurMontree ? true : undefined}
              aria-describedby={decrit}
              onChange={(e) => setEmail(e.target.value.slice(0, 254))}
              onBlur={() => setSuggestionMontree(true)}
              onKeyDown={surEntree}
            />
          )}
          <button type="button" className={classeBouton} onClick={() => void envoyerCode()} disabled={envoi}>
            {envoi ? t.commande.envoiCode : t.commande.recevoirCode}
          </button>
        </div>
        {aide ? (
          <p id={`${id}-aide`} className="legende">{parSms ? t.commande.telephoneAideCompte : t.connexion.aideEmail}</p>
        ) : null}
        {parSms ? null : (
          <SuggestionEmail valeur={email} montre={suggestionMontree} onChoisir={(c) => { setEmail(c); refChamp.current?.focus(); }} />
        )}
        <p id={`${id}-erreur`} className="champ-erreur" role={erreur ? "alert" : undefined}>{erreurMontree}</p>
        <div ref={zoneRobot} className="controle-robot" />
      </div>
    </div>
  );
}

export function Connexion({ titre, texte, verification, motDePasse = false, canalDabord }: {
  titre: string;
  texte: string;
  verification: Verification;
  /** Réglage compte.mot_de_passe : « Se connecter avec un mot de passe » en plus du code. */
  motDePasse?: boolean;
  canalDabord?: Canal;
}) {
  const id = useId();
  // Le dernier choix de l'acheteur est gardé sur cet appareil (rien de personnel).
  // (Mon compte ne rend la connexion qu'une fois la session lue, dans le navigateur : rien à hydrater.)
  const [mode, setMode] = useState<"code" | "mdp">(() => {
    if (!motDePasse || typeof window === "undefined") return "code";
    try { return localStorage.getItem("connexion.mode") === "mdp" ? "mdp" : "code"; } catch { return "code"; }
  });
  const choisir = (m: "code" | "mdp") => {
    setMode(m);
    try { localStorage.setItem("connexion.mode", m); } catch { /* stockage fermé */ }
  };
  const parMdp = motDePasse && mode === "mdp";
  return (
    <section className="compte-connexion" aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`}>{titre}</h2>
      <p className="legende">{parMdp ? t.compte.espace.avecMotDePasse + "." : texte}</p>
      {parMdp ? <ConnexionMotDePasse verification={verification} surCode={() => choisir("code")} /> : <Identification verification={verification} canalDabord={canalDabord} />}
      {motDePasse && !parMdp ? (
        <p className="compte-connexion-autre">
          <button type="button" className="btn-lien" onClick={() => choisir("mdp")}>{t.compte.espace.avecMotDePasse}</button>
        </p>
      ) : null}
    </section>
  );
}

/* --- Se connecter avec un mot de passe ------------------------------------------------ */

export function ConnexionMotDePasse({ verification, surCode }: { verification: Verification; surCode: () => void }) {
  const e = t.compte.espace;
  const id = useId();
  const [identifiant, setIdentifiant] = useState("");
  const [mdp, setMdp] = useState("");
  const [voir, setVoir] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  async function connecter(ev: React.FormEvent) {
    ev.preventDefault();
    const v = identifiant.trim();
    const huit = v.includes("@") ? null : chiffresTelephone(v);
    if (!v.includes("@") && !huit) { setErreur(e.identifiantIllisible); document.getElementById(`${id}-id`)?.focus(); return; }
    setEnvoi(true);
    setErreur(null);
    const { error } = await supabaseNavigateur().auth.signInWithPassword(
      huit ? { phone: `+216${huit}`, password: mdp } : { email: v.toLowerCase(), password: mdp },
    );
    setEnvoi(false);
    if (error) {
      setErreur(e.mdpIncorrect);
      document.getElementById(`${id}-mdp`)?.focus();
    }
    // Réussie : la page l'apprend par onAuthStateChange.
  }
  return (
    <form className="identification compte-connexion-mdp" onSubmit={connecter} noValidate>
      <div className="champ">
        <label htmlFor={`${id}-id`}>{e.identifiantMdp(verification)}</label>
        <input id={`${id}-id`} autoFocus type={verification === "sms" ? "tel" : verification === "email" ? "email" : "text"}
          inputMode={verification === "sms" ? "tel" : verification === "email" ? "email" : undefined}
          autoComplete="username" autoCapitalize="none" spellCheck={false} value={identifiant}
          placeholder={verification === "sms" ? "20 123 456" : t.connexion.emailExemple}
          onChange={(ev) => setIdentifiant(ev.target.value.slice(0, 254))} />
      </div>
      <div className="champ">
        <label htmlFor={`${id}-mdp`}>{e.motDePasse}</label>
        <div className="compte-mdp">
          <input id={`${id}-mdp`} type={voir ? "text" : "password"} autoComplete="current-password" value={mdp}
            aria-invalid={erreur ? true : undefined} aria-describedby={`${id}-erreur`}
            onChange={(ev) => setMdp(ev.target.value)} />
          <button type="button" className="compte-mdp-voir" aria-pressed={voir} onClick={() => setVoir((x) => !x)}>
            {voir ? e.mdpMasquer : e.mdpAfficher}
          </button>
        </div>
      </div>
      <p id={`${id}-erreur`} className="champ-erreur" role={erreur ? "alert" : undefined}>{erreur}</p>
      <div className="espace-actions">
        <button type="submit" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined}>
          {envoi ? e.connexionEnCours : e.seConnecter}
        </button>
        <button type="button" className="btn-lien legende" onClick={surCode}>{e.mdpOublie}</button>
      </div>
    </form>
  );
}
