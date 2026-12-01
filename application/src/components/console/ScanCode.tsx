"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icone } from "./Icone";

/* ============================================================================
   SCANNER UN CODE-BARRES — un bouton « Scanner » ouvre la caméra arrière ;
   chaque code lu remonte par `onCode`. Le lecteur natif du navigateur
   (BarcodeDetector : Chrome sur Android) quand il existe, sinon une lecture
   en WebAssembly chargée à la demande (Safari sur iPhone) : rien ne pèse
   sur la page tant qu'on ne scanne pas.

   `continu` : la feuille reste ouverte (réception, inventaire : une pièce
   par lecture) ; sinon elle se ferme au premier code (recherche).
   Le champ « ou tapez le code » sert à une douchette, à un code abîmé, ou
   à un téléphone sans caméra.
   ========================================================================== */

type Detecteur = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

async function creerDetecteur(): Promise<Detecteur> {
  const natif = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => Detecteur }).BarcodeDetector;
  if (natif) {
    try { return new natif({ formats: FORMATS }); } catch { /* formats refusés : la lecture en WebAssembly */ }
  }
  const { BarcodeDetector } = await import("barcode-detector/ponyfill");
  return new BarcodeDetector({ formats: FORMATS as never }) as unknown as Detecteur;
}

export function ScanCode({ onCode, libelle = "Scanner", continu = false, dernier }: {
  onCode: (code: string) => void;
  libelle?: string;
  continu?: boolean;
  /** Ce que l'écran a fait du dernier code (« DCD791 : 3 reçues ») : dit dans la feuille. */
  dernier?: string | null;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const flux = useRef<MediaStream | null>(null);
  const boucle = useRef<number | null>(null);
  const vu = useRef<{ code: string; le: number } | null>(null);
  const [etat, setEtat] = useState<"arret" | "demarre" | "lit" | "sans-camera">("arret");
  const [saisi, setSaisi] = useState("");
  // La feuille vit dans <body> : ni dans le formulaire de la page (un formulaire ne s'imbrique pas),
  // ni dans le bloc qui porte le bouton (son champ ne se mêle pas aux champs de la page).
  const auNavigateur = useSyncExternalStore(() => () => {}, () => true, () => false);
  const corps = auNavigateur ? document.body : null;

  const arreter = useCallback(() => {
    if (boucle.current) cancelAnimationFrame(boucle.current);
    boucle.current = null;
    flux.current?.getTracks().forEach((t) => t.stop());
    flux.current = null;
    setEtat("arret");
  }, []);

  const remonter = useCallback((code: string) => {
    const propre = code.trim();
    if (!propre) return;
    // La même étiquette sous la caméra une seconde de suite : une seule lecture.
    const maintenant = Date.now();
    if (vu.current && vu.current.code === propre && maintenant - vu.current.le < 1500) return;
    vu.current = { code: propre, le: maintenant };
    navigator.vibrate?.(40);
    onCode(propre);
    if (!continu) {
      arreter();
      dialogue.current?.close();
    }
  }, [onCode, continu, arreter]);

  const ouvrir = async () => {
    dialogue.current?.showModal();
    setEtat("demarre");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("pas de caméra");
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      flux.current = s;
      const v = video.current!;
      v.srcObject = s;
      await v.play();
      const detecteur = await creerDetecteur();
      setEtat("lit");
      let occupe = false;
      const tour = async () => {
        if (!flux.current) return;
        if (!occupe && v.readyState >= 2) {
          occupe = true;
          try {
            const r = await detecteur.detect(v);
            if (r[0]?.rawValue) remonter(r[0].rawValue);
          } catch { /* une image illisible : la suivante */ }
          occupe = false;
        }
        if (flux.current) boucle.current = requestAnimationFrame(() => void tour());
      };
      void tour();
    } catch {
      arreter();
      setEtat("sans-camera");
    }
  };

  useEffect(() => arreter, [arreter]);
  const idSaisie = useId();
  const valider = () => { vu.current = null; remonter(saisi); setSaisi(""); };

  return (
    <>
      <button type="button" className="btn btn-second sc-scan-bouton" onClick={() => void ouvrir()}>
        <Icone nom="codebarre" taille={16} /> {libelle}
      </button>
      {corps ? createPortal(
      <dialog ref={dialogue} className="sc-scan" aria-label="Scanner un code-barres" onClose={arreter}>
        <div className="sc-scan-cadre">
          <video ref={video} playsInline muted className="sc-scan-video" hidden={etat !== "lit" && etat !== "demarre"} />
          {etat === "lit" ? <span className="sc-scan-viseur" aria-hidden="true" /> : null}
          {etat === "sans-camera" ? (
            <p className="sc-scan-sans">La caméra n&apos;est pas disponible (refusée, ou absente). Tapez le code ci-dessous, ou branchez une douchette.</p>
          ) : null}
        </div>
        <p className="sc-scan-etat" aria-live="polite">
          {dernier ? <b>{dernier}</b> : etat === "lit" ? "Visez le code-barres." : etat === "demarre" ? "La caméra s'allume…" : null}
        </p>
        {/* Pas de <form> ici : la feuille vit souvent dans un formulaire (la réception), et un formulaire ne s'imbrique pas. */}
        <div className="sc-scan-saisie">
          <label htmlFor={`${idSaisie}-code`} className="sr-only">Ou tapez le code</label>
          <input id={`${idSaisie}-code`} className="entree" value={saisi} onChange={(e) => setSaisi(e.target.value)}
                 onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); valider(); } }}
                 inputMode="numeric" autoComplete="off" placeholder="Ou tapez le code" enterKeyHint="go" />
          <button type="button" className="btn btn-second" disabled={!saisi.trim()} onClick={valider}>OK</button>
        </div>
        <button type="button" className="btn btn-primaire sc-scan-fermer" onClick={() => dialogue.current?.close()}>
          {continu ? "Terminé" : "Fermer"}
        </button>
      </dialog>,
      corps) : null}
    </>
  );
}
