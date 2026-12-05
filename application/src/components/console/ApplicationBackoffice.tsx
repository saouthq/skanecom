"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Icone } from "@/components/console/Icone";

/* ============================================================================
   LE BACKOFFICE ET LA CONSOLE SUR L'ÉCRAN D'ACCUEIL (lib/gestion/application.ts).

   · <ApplicationBackoffice> : posé dans la coquille du backoffice, il déclare
     le manifeste et l'icône, et enregistre le service worker (qui ne garde
     aucune page — seulement l'écran « hors connexion »).
   · <ApplicationConsole> : le même, pour la console de la plateforme.
   · <InstallerApplication> : la carte de « Mon compte ». Sur Android et sur
     ordinateur, le navigateur sait installer : un bouton. Sur iPhone, Safari
     ne le propose pas de lui-même : la carte dit les deux gestes à faire.
     Une fois installée, elle le dit, et n'offre plus rien.
   ========================================================================== */

type DemandeInstallation = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// La demande d'installation du navigateur, gardée pour la carte (elle arrive une fois, tôt).
let demande: DemandeInstallation | null = null;
const abonnes = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    demande = e as DemandeInstallation;
    abonnes.forEach((f) => f());
  });
  window.addEventListener("appinstalled", () => {
    demande = null;
    abonnes.forEach((f) => f());
  });
}

function useServiceWorker(script: string, portee: string) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Un navigateur qui les interdit (cadre isolé, réglage de confidentialité) lève dès qu'on lit
    // navigator.serviceWorker, avant même la promesse : sans lui, rien ne manque.
    try {
      navigator.serviceWorker.register(script, { scope: portee }).catch(() => {});
    } catch { /* idem */ }
  }, [script, portee]);
}

export function ApplicationBackoffice({ slug }: { slug: string | null }) {
  useServiceWorker("/gestion/sw.js", "/gestion/");
  // React hisse ces balises dans l'en-tête de la page.
  return (
    <>
      <link rel="manifest" href={`/gestion/application.webmanifest${slug ? `?b=${encodeURIComponent(slug)}` : ""}`} crossOrigin="use-credentials" />
      <link rel="apple-touch-icon" href="/gestion/icone.png?t=apple" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    </>
  );
}

export function ApplicationConsole() {
  useServiceWorker("/sw.js", "/");
  return (
    <>
      <link rel="manifest" href="/application.webmanifest" />
      <link rel="apple-touch-icon" href="/icone.png?t=apple" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    </>
  );
}

type Etat = "inconnu" | "installee" | "iphone" | "autre";
const sabonner = (f: () => void) => { abonnes.add(f); return () => { abonnes.delete(f); }; };
/** Où l'on est : déjà dans l'application installée, sur un iPhone (Safari n'installe pas de lui-même), ou ailleurs. */
function lireEtat(): Etat {
  const autonome = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return autonome ? "installee" : iphone ? "iphone" : "autre";
}

/** `quoi` : ce qui s'installe, en tête de phrase (« Le backoffice de Maymar », « La console SkanEcom »). */
export function InstallerApplication({ quoi }: { quoi: string }) {
  // Lu dans le navigateur seulement : le serveur ne sait rien de l'appareil.
  const etat = useSyncExternalStore<Etat>(sabonner, lireEtat, () => "inconnu");
  const installable = useSyncExternalStore(sabonner, () => demande !== null, () => false);
  const [refusee, setRefusee] = useState(false);

  if (etat === "inconnu") return null;
  return (
    <section className="carte" aria-labelledby="t-application" id="application">
      <div className="carte-tete">
        <div>
          <h2 id="t-application" className="carte-titre-icone"><Icone nom="mobile" /> Sur votre téléphone, sur votre ordinateur</h2>
          <p>{quoi} s&apos;installe comme une application : une icône sur l&apos;écran d&apos;accueil ou dans le Dock, en plein écran, sans barre d&apos;adresse.</p>
        </div>
      </div>
      {etat === "installee" ? (
        <p className="message message-succes" role="status">C&apos;est fait : vous êtes dans l&apos;application installée.</p>
      ) : installable ? (
        <div className="ap-installer">
          <button
            type="button" className="btn btn-primaire"
            onClick={async () => {
              const d = demande;
              if (!d) return;
              await d.prompt();
              const { outcome } = await d.userChoice;
              demande = null;
              setRefusee(outcome === "dismissed");
              abonnes.forEach((f) => f());
            }}
          >
            Installer l&apos;application
          </button>
          <span className="aide">Rien à télécharger depuis un magasin d&apos;applications : c&apos;est ce site, posé sur votre écran d&apos;accueil.</span>
        </div>
      ) : etat === "iphone" ? (
        <ol className="ap-gestes">
          <li>Ouvrez cette page dans <b>Safari</b>.</li>
          <li>Touchez <b>Partager</b> <span aria-hidden="true">(le carré avec une flèche vers le haut)</span>.</li>
          <li>Choisissez <b>Sur l&apos;écran d&apos;accueil</b>, puis <b>Ajouter</b>.</li>
        </ol>
      ) : (
        <p className="aide">
          {refusee
            ? "Vous pourrez l'installer plus tard depuis le menu de votre navigateur : « Installer l'application » ou « Ajouter à l'écran d'accueil »."
            : "Dans le menu de votre navigateur (⋮), choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ». Sur Mac, dans Safari : Fichier, puis « Ajouter au Dock »."}
        </p>
      )}
    </section>
  );
}
