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
   Le champ « ou tapez le code » sert à un code abîmé, ou à un téléphone
   sans caméra. Il ne prend pas la main à l'ouverture (au téléphone, le
   clavier couvrirait la caméra) : une douchette, qui tape le code puis
   Entrée, est lue où que soit le curseur dans la feuille.

   Chaque lecture se VOIT et s'ENTEND : le cadre de la caméra s'éclaire
   (vert : compté, ambre : code inconnu), un bip, et la ligne de la lecture
   arrive en tête de la liste des dernières lectures — scanner deux fois le
   même article fait deux lignes, chacune avec son compte.
   `onCode` rend ce que l'écran a fait du code ({ ok, texte }) ; sans retour
   (une recherche), la feuille se ferme au premier code.
   ========================================================================== */

/** Ce que l'écran a fait d'un code lu : dit dans la feuille. */
export type Lecture = { ok: boolean; texte: string;
  /** Une phrase plus juste, qui arrive après (l'article demandé à la base) : elle remplace la première. */
  suite?: Promise<string> };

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

/** Un bip court (aigu : compté ; deux graves : refusé). Le son se prépare au geste qui ouvre la
 *  feuille : un navigateur de téléphone n'en joue pas autrement. */
function bip(audio: AudioContext | null, ok: boolean) {
  if (!audio) return;
  try {
    const notes = ok ? [[1320, 0]] : [[330, 0], [262, 0.14]];
    for (const [frequence, decalage] of notes) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = frequence;
      o.type = "sine";
      const t0 = audio.currentTime + decalage;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
      o.connect(g).connect(audio.destination);
      o.start(t0);
      o.stop(t0 + 0.12);
    }
  } catch { /* pas de son : la lumière et la ligne suffisent */ }
}

export function ScanCode({ onCode, libelle = "Scanner", continu = false }: {
  onCode: (code: string) => Lecture | void;
  libelle?: string;
  continu?: boolean;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const flux = useRef<MediaStream | null>(null);
  const boucle = useRef<number | null>(null);
  const vu = useRef<{ code: string; le: number } | null>(null);
  const [etat, setEtat] = useState<"arret" | "demarre" | "lit" | "sans-camera">("arret");
  const [saisi, setSaisi] = useState("");
  const saisie = useRef<HTMLInputElement>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  const audio = useRef<AudioContext | null>(null);
  // Les dernières lectures, la plus récente en tête (chacune son numéro : deux lectures du même
  // article font deux lignes) ; l'éclair du cadre suit la dernière.
  const [lectures, setLectures] = useState<(Lecture & { n: number; code: string })[]>([]);
  const compteur = useRef(0);
  const [eclair, setEclair] = useState<{ n: number; ok: boolean } | null>(null);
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
    const retour = onCode(propre);
    if (retour) {
      const n = ++compteur.current;
      setLectures((avant) => [{ ok: retour.ok, texte: retour.texte, n, code: propre }, ...avant].slice(0, 6));
      void retour.suite?.then((texte) => setLectures((ls) => ls.map((l) => (l.n === n ? { ...l, texte } : l))));
      setEclair({ n, ok: retour.ok });
      window.setTimeout(() => setEclair((e) => (e?.n === n ? null : e)), 650);
      bip(audio.current, retour.ok);
      navigator.vibrate?.(retour.ok ? 40 : [60, 60, 60]);
    } else {
      navigator.vibrate?.(40);
    }
    if (!continu) {
      arreter();
      dialogue.current?.close();
    }
  }, [onCode, continu, arreter]);

  const ouvrir = async () => {
    dialogue.current?.showModal();
    // La main au bouton « Terminé », pas au champ : au téléphone, le clavier ne s'ouvre pas sur la caméra.
    fermer.current?.focus({ preventScroll: true });
    setLectures([]);
    try {
      const Contexte = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Contexte && !audio.current) audio.current = new Contexte();
      void audio.current?.resume();
    } catch { /* sans son */ }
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
  // Une douchette tape le code puis Entrée, où que soit la main dans la feuille : hors du champ,
  // ses touches y sont versées (le clavier du téléphone, lui, reste fermé).
  const douchette = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.target === saisie.current || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 && /[\w-]/.test(e.key)) { e.preventDefault(); setSaisi((s) => s + e.key); }
    else if (e.key === "Enter" && saisi.trim()) { e.preventDefault(); valider(); }
  };
  const [derniere, ...avant] = lectures;

  return (
    <>
      <button type="button" className="btn btn-second sc-scan-bouton" onClick={() => void ouvrir()}>
        <Icone nom="codebarre" taille={16} /> {libelle}
      </button>
      {corps ? createPortal(
      <dialog ref={dialogue} className="sc-scan" aria-label="Scanner un code-barres" onClose={arreter} onKeyDown={douchette}>
        <div className="sc-scan-cadre" data-eclair={eclair ? (eclair.ok ? "ok" : "non") : undefined}>
          <video ref={video} playsInline muted className="sc-scan-video" hidden={etat !== "lit" && etat !== "demarre"} />
          {etat === "lit" ? <span className="sc-scan-viseur" aria-hidden="true" /> : null}
          {eclair ? <span key={eclair.n} className="sc-scan-coche" aria-hidden="true">{eclair.ok ? "✓" : "!"}</span> : null}
          {etat === "sans-camera" ? (
            <p className="sc-scan-sans">La caméra n&apos;est pas disponible (refusée, ou absente). Tapez le code ci-dessous, ou branchez une douchette.</p>
          ) : null}
        </div>
        {derniere ? (
          <div className="sc-lectures" aria-live="polite">
            <p key={derniere.n} className="sc-lecture sc-lecture-derniere" data-ok={derniere.ok ? "" : undefined}>
              <span className="sc-lecture-signe" aria-hidden="true">{derniere.ok ? "✓" : "!"}</span>
              <span>{derniere.texte}</span>
            </p>
            {avant.length ? (
              <ol className="sc-lectures-avant" aria-label="Lectures précédentes">
                {avant.map((l) => (
                  <li key={l.n} className="sc-lecture" data-ok={l.ok ? "" : undefined}>
                    <span className="sc-lecture-signe" aria-hidden="true">{l.ok ? "✓" : "!"}</span>
                    <span>{l.texte}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : (
          <p className="sc-scan-etat" aria-live="polite">
            {etat === "lit" ? "Visez le code-barres." : etat === "demarre" ? "La caméra s'allume…" : null}
          </p>
        )}
        {/* Pas de <form> ici : la feuille vit souvent dans un formulaire (la réception), et un formulaire ne s'imbrique pas. */}
        <div className="sc-scan-saisie">
          <label htmlFor={`${idSaisie}-code`} className="sr-only">Ou tapez le code</label>
          <input ref={saisie} id={`${idSaisie}-code`} className="entree" value={saisi} onChange={(e) => setSaisi(e.target.value)}
                 onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); valider(); } }}
                 inputMode="numeric" autoComplete="off" placeholder="Ou tapez le code" enterKeyHint="go" />
          <button type="button" className="btn btn-second" disabled={!saisi.trim()} onClick={valider}>OK</button>
        </div>
        <button ref={fermer} type="button" className="btn btn-primaire sc-scan-fermer" onClick={() => dialogue.current?.close()}>
          {continu ? "Terminé" : "Fermer"}
        </button>
      </dialog>,
      corps) : null}
    </>
  );
}
