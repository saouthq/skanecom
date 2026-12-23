"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useControleRobot } from "@/lib/turnstile-navigateur";
import { dureeDeSaisie } from "@/lib/duree-saisie";

/* ============================================================================
   « DEMANDER MA BOUTIQUE » (site public de SkanEcom) — la demande devient un
   prospect de la console (app/_site/demander/route.ts → public.site_demander),
   et l'équipe est prévenue par e-mail.

   Deux champs suffisent (le commerce, le numéro) ; le reste aide à préparer
   l'appel, dans un volet qu'on ouvre si l'on veut. Un bouton « Je veux ce style » d'un modèle (data-modele) remplit
   le modèle et amène ici. Contre les robots : un champ piège, la durée de
   saisie, Turnstile quand il est branché ; la base compte les demandes d'un
   même visiteur.
   ========================================================================== */

type Champ = "commerce" | "contact" | "telephone" | "email" | "ville" | "message";
const CHAMPS: Champ[] = ["commerce", "contact", "telephone", "email", "ville", "message"];
/** Un numéro tunisien (huit chiffres) se lit par groupes : « 56 624 349 » ; un autre, tel qu'il a été tapé. */
const lisible = (n: string) => (/^\d{8}$/.test(n.replace(/\s/g, "")) ? n.replace(/\s/g, "").replace(/^(\d{2})(\d{3})(\d{3})$/, "$1 $2 $3") : n);
const ERREUR = "La demande n'est pas partie. Réessayez, ou écrivez-nous plus tard : rien n'est perdu de votre côté.";

export function FormulaireSite({ metiers, modeles }: { metiers: { code: string; nom: string }[]; modeles: string[] }) {
  const base = useId().replace(/:/g, "");
  const [etat, setEtat] = useState<"saisie" | "envoi" | "envoyee">("saisie");
  const [erreur, setErreur] = useState<{ champ: Champ | null; message: string } | null>(null);
  const [modele, setModele] = useState("");
  const [rappel, setRappel] = useState("");
  const [courriel, setCourriel] = useState("");
  const depart = useRef(0);
  const formulaire = useRef<HTMLFormElement>(null);
  const plus = useRef<HTMLDetailsElement>(null);
  const merci = useRef<HTMLHeadingElement>(null);
  const { zone, jeton } = useControleRobot(etat !== "envoyee");

  // L'heure où le formulaire est paru : un envoi en moins de deux secondes est celui d'un robot.
  useEffect(() => { depart.current = Date.now(); }, []);

  // « Je veux ce style » sur un modèle : le formulaire le retient, et la main passe au premier champ.
  useEffect(() => {
    const surClic = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLElement>("[data-modele]");
      if (!a) return;
      setModele(a.dataset.modele ?? "");
      window.setTimeout(() => formulaire.current?.querySelector<HTMLInputElement>("input[name=commerce]")?.focus({ preventScroll: true }), 450);
    };
    document.addEventListener("click", surClic);
    return () => document.removeEventListener("click", surClic);
  }, []);

  // Le champ à corriger vient sous les yeux, le curseur dedans : au téléphone, le bouton est un écran plus
  // bas que lui, et trois personnes de l'alpha ont cru le bouton mort (23/12).
  function refuser(champ: Champ | null, message: string) {
    setErreur({ champ, message });
    if (!champ) return;
    const vise = formulaire.current?.querySelector<HTMLElement>(`[name=${champ}]`);
    if (!vise) return;
    if (plus.current?.contains(vise)) plus.current.open = true;
    vise.focus({ preventScroll: true });
    vise.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (etat === "envoi") return;
    const f = new FormData(e.currentTarget);
    const val = (n: string) => String(f.get(n) ?? "").trim();
    if (val("commerce").length < 2) { refuser("commerce", "Le nom de votre commerce, s'il vous plaît."); return; }
    if (val("telephone").replace(/\D/g, "").length < 8) { refuser("telephone", "Votre numéro : huit chiffres, ou l'indicatif du pays."); return; }
    setErreur(null);
    setEtat("envoi");
    try {
      const duree = await dureeDeSaisie(depart.current);
      const turnstile = await jeton();
      const r = await fetch("/demander", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          commerce: f.get("commerce"), contact: f.get("contact"), telephone: f.get("telephone"), email: f.get("email"),
          metier: f.get("metier"), ville: f.get("ville"), message: f.get("message"), modele: f.get("modele"),
          site: f.get("site"), duree, turnstile,
        }),
      });
      const corps = (await r.json().catch(() => null)) as { ok?: boolean; champ?: string; message?: string; accuse?: boolean } | null;
      if (r.ok && corps?.ok) {
        setRappel(lisible(val("telephone")));
        setCourriel(corps.accuse ? val("email") : "");
        setEtat("envoyee");
        requestAnimationFrame(() => merci.current?.focus());
        return;
      }
      const champ = CHAMPS.find((c) => c === corps?.champ) ?? null;
      setEtat("saisie");
      refuser(champ, corps?.message || ERREUR);
    } catch {
      setErreur({ champ: null, message: ERREUR });
      setEtat("saisie");
    }
  }

  if (etat === "envoyee") {
    return (
      <div className="sp-merci" role="status">
        <span className="sp-merci-coche" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
        </span>
        <h3 ref={merci} tabIndex={-1}>C&apos;est noté, merci.</h3>
        <p>Nous vous rappelons au <b>{rappel}</b> pour parler de votre boutique et vous montrer la démonstration de votre métier.</p>
        {courriel ? <p className="sp-merci-suite">Un e-mail vient de partir à <b>{courriel}</b> : votre demande est bien arrivée.</p> : null}
      </div>
    );
  }

  const aide = (c: Champ) => (erreur?.champ === c ? `${base}-${c}-erreur` : undefined);
  const sous = (c: Champ) => (erreur?.champ === c ? <p className="sp-erreur" id={`${base}-${c}-erreur`} role="alert">{erreur.message}</p> : null);

  return (
    <form ref={formulaire} className="sp-formulaire" onSubmit={envoyer} noValidate
      // Corrigé : le message rouge s'efface dès qu'on retape, il ne parle plus de ce qu'on voit.
      onInput={(e) => { if (erreur && (e.target as HTMLInputElement).name === erreur.champ) setErreur(null); }} aria-describedby={`${base}-assurance`}>
      <div className="sp-champs">
        <div className="sp-champ">
          <label htmlFor={`${base}-commerce`}>Votre commerce</label>
          <input id={`${base}-commerce`} name="commerce" autoComplete="organization" required maxLength={120} placeholder="Ex. Chaussures Ben Salah"
            aria-invalid={erreur?.champ === "commerce" || undefined} aria-describedby={aide("commerce")} />
          {sous("commerce")}
        </div>
        <div className="sp-champ">
          <label htmlFor={`${base}-telephone`}>Votre numéro</label>
          <input id={`${base}-telephone`} name="telephone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={40} placeholder="20 123 456"
            aria-invalid={erreur?.champ === "telephone" || undefined} aria-describedby={aide("telephone")} />
          {sous("telephone")}
        </div>
        <div className="sp-piege" aria-hidden="true">
          <label htmlFor={`${base}-site`}>Site</label>
          <input id={`${base}-site`} name="site" tabIndex={-1} autoComplete="off" />
        </div>
      </div>
      <details className="sp-plus" ref={plus}>
        <summary>{modele ? `Style choisi : ${modele}` : "Préparer l'appel (facultatif)"}</summary>
        <div className="sp-champs">
          <div className="sp-champ">
            <label htmlFor={`${base}-contact`}>Votre nom</label>
            <input id={`${base}-contact`} name="contact" autoComplete="name" maxLength={120}
              aria-invalid={erreur?.champ === "contact" || undefined} aria-describedby={aide("contact")} />
            {sous("contact")}
          </div>
          <div className="sp-champ">
            <label htmlFor={`${base}-email`}>Votre e-mail</label>
            <input id={`${base}-email`} name="email" type="email" inputMode="email" autoComplete="email" maxLength={200}
              aria-invalid={erreur?.champ === "email" || undefined} aria-describedby={aide("email")} />
            {sous("email")}
          </div>
          <div className="sp-champ">
            <label htmlFor={`${base}-metier`}>Ce que vous vendez</label>
            <select id={`${base}-metier`} name="metier" defaultValue="">
              <option value="">Choisir…</option>
              {metiers.map((m) => <option key={m.code} value={m.code}>{m.nom}</option>)}
              <option value="autre">Autre chose</option>
            </select>
          </div>
          <div className="sp-champ">
            <label htmlFor={`${base}-ville`}>Votre ville</label>
            <input id={`${base}-ville`} name="ville" autoComplete="address-level2" maxLength={80}
              aria-invalid={erreur?.champ === "ville" || undefined} aria-describedby={aide("ville")} />
            {sous("ville")}
          </div>
          {modeles.length ? (
            <div className="sp-champ sp-champ-large">
              <label htmlFor={`${base}-modele`}>Le style qui vous plaît</label>
              <select id={`${base}-modele`} name="modele" value={modele} onChange={(e) => setModele(e.currentTarget.value)}>
                <option value="">Pas encore choisi</option>
                {modeles.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          ) : null}
          <div className="sp-champ sp-champ-large">
            <label htmlFor={`${base}-message`}>Un mot sur votre projet</label>
            <textarea id={`${base}-message`} name="message" rows={3} maxLength={1000} placeholder="Combien d'articles, vos réseaux, votre nom de domaine…"
              aria-invalid={erreur?.champ === "message" || undefined} aria-describedby={aide("message")} />
            {sous("message")}
          </div>
        </div>
      </details>
      <div ref={zone} className="sp-robot" />
      {erreur && !erreur.champ ? <p className="sp-erreur" role="alert">{erreur.message}</p> : null}
      <div className="sp-envoi">
        <button type="submit" className="sp-bouton" disabled={etat === "envoi"} aria-busy={etat === "envoi" || undefined}>
          {etat === "envoi" ? "Envoi…" : "Demander ma boutique"}
        </button>
        <p id={`${base}-assurance`} className="sp-assurance">
          Votre numéro sert à vous rappeler, rien d&apos;autre. En parler ne coûte rien.
        </p>
      </div>
    </form>
  );
}
