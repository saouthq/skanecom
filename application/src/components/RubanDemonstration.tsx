"use client";

import { useEffect, useId, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useControleRobot } from "@/lib/turnstile-navigateur";
import { dureeDeSaisie } from "@/lib/duree-saisie";

/* ============================================================================
   LE RUBAN DES BOUTIQUES DE DÉMONSTRATION — en tête de chaque page : « Boutique
   de démonstration », et « Vous voulez la même ? ». Le bouton ouvre une
   feuille : le nom du commerce, un prénom, un numéro. La demande part au
   serveur (/demonstration/demander) et devient un prospect de la console.

   Il dit aussi la vérité au visiteur : rien n'est livré, les commandes sont
   fictives. Montré aux seules boutiques marquées « démonstration ».
   ========================================================================== */

type Champ = "commerce" | "telephone";

export function RubanDemonstration() {
  const base = useId();
  const feuille = useRef<HTMLDialogElement>(null);
  const merci = useRef<HTMLHeadingElement>(null);
  // Fermée, la feuille est vide : ses champs n'existent que le temps de la demande.
  const [ouverte, setOuverte] = useState(false);
  const [etat, setEtat] = useState<"saisie" | "envoi" | "envoyee">("saisie");
  const [erreur, setErreur] = useState<{ champ: Champ | null; message: string } | null>(null);
  // L'heure où la feuille s'ouvre : un envoi en moins de deux secondes est un robot.
  const depart = useRef(0);
  const { zone: zoneRobot, jeton: jetonRobot } = useControleRobot(etat !== "envoyee");

  // Le lien du pied de page ouvre la même feuille.
  useEffect(() => {
    const ouvrir = () => { depart.current = Date.now(); setOuverte(true); feuille.current?.showModal(); };
    window.addEventListener("skanecom:demonstration", ouvrir);
    return () => window.removeEventListener("skanecom:demonstration", ouvrir);
  }, []);

  const ouvrir = () => { depart.current = Date.now(); setOuverte(true); feuille.current?.showModal(); };
  const fermer = () => feuille.current?.close();

  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (etat === "envoi") return;
    const f = new FormData(e.currentTarget);
    const val = (n: string) => String(f.get(n) ?? "").trim();
    if (val("commerce").length < 2) { setErreur({ champ: "commerce", message: t.demonstration.manqueCommerce }); return; }
    if (val("telephone").replace(/\D/g, "").length < 8) { setErreur({ champ: "telephone", message: t.demonstration.manqueTelephone }); return; }
    setErreur(null);
    setEtat("envoi");
    try {
      const duree = await dureeDeSaisie(depart.current);
      const turnstile = await jetonRobot();
      const r = await fetch("/demonstration/demander", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          commerce: f.get("commerce"), contact: f.get("contact"), telephone: f.get("telephone"),
          site: f.get("site"), duree, turnstile,
        }),
      });
      const corps = (await r.json().catch(() => null)) as { ok?: boolean; champ?: string; message?: string } | null;
      if (r.ok && corps?.ok) {
        setEtat("envoyee");
        requestAnimationFrame(() => merci.current?.focus());
        return;
      }
      setErreur({ champ: corps?.champ === "commerce" || corps?.champ === "telephone" ? corps.champ : null, message: corps?.message || t.formulaire.erreur });
      setEtat("saisie");
    } catch {
      setErreur({ champ: null, message: t.formulaire.erreur });
      setEtat("saisie");
    }
  }

  const sous = (c: Champ) => (erreur?.champ === c ? <p className="fc-erreur" id={`${base}-${c}-erreur`} role="alert">{erreur.message}</p> : null);

  return (
    <>
      <aside className="ruban-demo" aria-label={t.demonstration.titre}>
        <span className="ruban-demo-etat">{t.demonstration.titre}</span>
        <span className="ruban-demo-texte">{t.demonstration.fictif}</span>
        <button type="button" className="ruban-demo-bouton" onClick={ouvrir}>{t.demonstration.appel}</button>
      </aside>
      <dialog ref={feuille} className="ruban-demo-feuille" aria-labelledby={`${base}-titre`} onClose={() => setOuverte(false)}
        onClick={(e) => { if (e.target === e.currentTarget) fermer(); }}>
        {ouverte ? (
        <div className="ruban-demo-corps">
          <button type="button" className="ruban-demo-fermer" onClick={fermer} aria-label={t.demonstration.fermer}>×</button>
          {etat === "envoyee" ? (
            <>
              <h2 id={`${base}-titre`} ref={merci} tabIndex={-1}>{t.demonstration.merciTitre}</h2>
              <p>{t.demonstration.merciTexte}</p>
              <button type="button" className="btn btn-primaire" onClick={fermer}>{t.demonstration.continuer}</button>
            </>
          ) : (
            <>
              <h2 id={`${base}-titre`}>{t.demonstration.feuilleTitre}</h2>
              <p>{t.demonstration.feuilleTexte}</p>
              <form onSubmit={envoyer} noValidate>
                <div className="fc-champ">
                  <label htmlFor={`${base}-commerce`}>{t.demonstration.commerce}</label>
                  <input id={`${base}-commerce`} name="commerce" autoComplete="organization" required maxLength={120}
                    aria-invalid={erreur?.champ === "commerce" || undefined} aria-describedby={erreur?.champ === "commerce" ? `${base}-commerce-erreur` : undefined} />
                  {sous("commerce")}
                </div>
                <div className="fc-champ">
                  <label htmlFor={`${base}-contact`}>{t.demonstration.contact}</label>
                  <input id={`${base}-contact`} name="contact" autoComplete="name" maxLength={120} />
                </div>
                <div className="fc-champ">
                  <label htmlFor={`${base}-telephone`}>{t.demonstration.telephone}</label>
                  <input id={`${base}-telephone`} name="telephone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={24}
                    aria-invalid={erreur?.champ === "telephone" || undefined} aria-describedby={erreur?.champ === "telephone" ? `${base}-telephone-erreur` : undefined} />
                  {sous("telephone")}
                </div>
                {/* Le piège à robots : invisible, hors du clavier et des lecteurs d'écran. */}
                <div className="fc-piege" aria-hidden="true">
                  <label htmlFor={`${base}-site`}>Site</label>
                  <input id={`${base}-site`} name="site" tabIndex={-1} autoComplete="off" />
                </div>
                {erreur && !erreur.champ ? <p className="fc-erreur" role="alert">{erreur.message}</p> : null}
                <div ref={zoneRobot} className="controle-robot" />
                <button type="submit" className="btn btn-primaire" disabled={etat === "envoi"}>
                  {etat === "envoi" ? t.formulaire.envoi : t.demonstration.envoyer}
                </button>
                <p className="fc-aide">{t.demonstration.mention}</p>
              </form>
            </>
          )}
        </div>
        ) : null}
      </dialog>
    </>
  );
}

/** Le lien du pied de page : la même feuille. */
export function OuvrirDemonstration({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("skanecom:demonstration"))}>
      {t.demonstration.piedAppel}
    </button>
  );
}
