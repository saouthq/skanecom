"use client";

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Image from "@/components/ImageFichier";
import { urlFichier } from "@/lib/photos";
import { apresEnvoi, cleComptage, ecritComptage, garde, litComptage, oublie, reprend, type Comptage } from "@/lib/gestion/comptage";
import { articleDuCode } from "./CodesBarres";
import { phraseCodeLu } from "@/lib/gestion/inventaire";
import { MOT_ENTIER, QUANTITE, quantiteIllisible, saisieQuantite } from "@/lib/gestion/quantite";
import { Icone } from "./Icone";
import { OuvreQuestion } from "./OuvreQuestion";
import { ScanCode, type Lecture } from "./ScanCode";
import { PAS_DE_LISTE, Suite } from "./Suite";
import { dateFr } from "@/lib/dates";
import { useRouter } from "next/navigation";
import { avancement, ecartEnorme, type Fait } from "@/lib/gestion/inventaire";
import { enNombre } from "@/lib/gestion/mots";
import { motsCherches, seLit } from "@/lib/gestion/recherche-articles";

/* ============================================================================
   L'INVENTAIRE EN SÉRIE (Stock › Faire un inventaire) — une ligne par
   déclinaison du rayon : ce qui doit être SUR L'ÉTAGÈRE (le stock à vendre,
   plus les pièces promises à des commandes pas encore parties), la case de ce
   qu'on a compté. L'écart se lit à la frappe (+2 en vert, −1 en rouge) ;
   Entrée passe à la ligne suivante ; une case vide n'est pas comptée. Un
   seul envoi : chaque écart passe au journal (« Inventaire »), le reste est
   confirmé sans rien écrire.

   Un modèle qui se décline en tailles (quatre déclinaisons ou plus, au nom
   court) se compte en CASES, côte à côte : sept pointures tiennent sur une
   rangée au lieu de sept lignes. Mêmes champs, même ordre d'Entrée.

   Ce qui est compté se garde sur l'appareil à chaque frappe (lib/gestion/
   comptage) : la page fermée, rechargée, un autre rayon ouvert, on reprend où
   l'on en était. L'enregistrement réussi l'efface.

   Ce qui est enregistré se voit sur la ligne (« Compté à 09:16 par Bilel »).
   À deux dans le même rayon, la page demande toutes les vingt secondes si
   l'autre a enregistré, et se relit alors : ce qu'on est en train de taper
   reste (alpha, mourad N091).
   ========================================================================== */

type Ligne = {
  variante_id: string; nom: string; libelle: string | null; sku: string | null; stock: number;
  /** Promis à des commandes en cours : encore sur l'étagère. */
  reserve?: number; hors_vente?: boolean;
  photo: string | null; produit_id: string;
  /** Le dernier comptage enregistré de cette ligne. */
  fait?: Fait;
};
/** Ce qu'on doit trouver sur l'étagère. */
const attendu = (l: Ligne) => l.stock + (l.reserve ?? 0);
/** Au-delà, la liste a sa recherche ; en deçà, elle se lit d'un regard. */
const A_CHERCHER = 20;
/** Les lignes d'un même article, à la suite. */
type Groupe = { lignes: Ligne[] };
const enCases = (g: Groupe) => g.lignes.length >= 4 && g.lignes.every((l) => l.libelle && l.libelle.length <= 14);

const LE = dateFr({ weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

export function SaisieInventaire({ action, lignes, codes = {}, fiches, boutique, lieu = null, reponse = null, dernier, veille }: {
  action: string; lignes: Ligne[];
  /** Où garder le comptage : une boutique, un lieu. */
  boutique: string; lieu?: string | null;
  /** La page revient d'un enregistrement : réussi, ou refusé. */
  reponse?: "ok" | "erreur" | null;
  /** L'adresse des fiches du catalogue : « …/produits ». */
  fiches: string;
  /** Le dernier comptage enregistré ici quand la page a été lue ; `veille` : l'adresse qui dit s'il y en a eu un autre. */
  dernier: string | null; veille: string;
  /** Les codes-barres ({ variante_id: code }) : chaque pièce scannée compte un de plus. */
  codes?: Record<string, string>;
}) {
  const id = useId();
  const [comptes, setComptes] = useState<Record<string, string>>({});
  // Le comptage gardé sur l'appareil. (Navigation privée, mémoire pleine : on compte sans filet, comme avant.)
  const comptage = useRef<Comptage>({ cases: {} });
  const [gardable, setGardable] = useState(false);
  const enMemoire = useRef(false);
  // Ce qu'on attendait quand la case a été comptée : c'est cela qui part, même si la page s'est relue depuis.
  const [attendus, setAttendus] = useState<Record<string, number>>({});
  const [repris, setRepris] = useState<{ n: number; le: number | null; bouge: string[] } | null>(null);
  const cle = cleComptage(boutique, lieu);
  const ecrit = useCallback((c: Comptage) => {
    comptage.current = c;
    try {
      const t = ecritComptage(c);
      if (t === null) window.localStorage.removeItem(cle); else window.localStorage.setItem(cle, t);
      enMemoire.current = false;
      setGardable(true);
    } catch { enMemoire.current = true; setGardable(false); }
  }, [cle]);
  // À l'ouverture du rayon, puis chaque fois que la page revient du serveur (après un enregistrement, elle
  // ne se recharge pas : ses lignes et sa réponse changent).
  const premiere = useRef(true);
  useEffect(() => {
    const lit = requestAnimationFrame(() => {
      const ouverture = premiere.current;
      premiere.current = false;
      // (rien ne se garde sur l'appareil : le comptage de la page suffit, et se compare au stock de la même façon)
      let brut: string | null = ecritComptage(comptage.current);
      if (!enMemoire.current) try { brut = window.localStorage.getItem(cle); } catch { enMemoire.current = true; }
      const lu = litComptage(brut, Date.now());
      const c = apresEnvoi(lu, reponse);
      const partis = reponse === "ok" ? lu.envoi ?? [] : [];
      const r = reprend(c, lignes.map((l) => ({ variante_id: l.variante_id, attendu: attendu(l) })));
      ecrit(oublie(c, r.bouge));
      const n = Object.keys(r.comptes).length;
      setAttendus((a) => ({ ...a, ...Object.fromEntries(Object.keys(r.comptes).map((v) => [v, c.cases[v][1]])) }));
      setComptes((deja) => ({ ...r.comptes, ...Object.fromEntries(Object.entries(deja).filter(([v]) => !partis.includes(v) && !r.bouge.includes(v))) }));
      if (r.bouge.length || (ouverture && n)) {
        setRepris({ n: ouverture ? n : 0, le: r.le, bouge: r.bouge.map((v) => { const l = lignes.find((x) => x.variante_id === v)!; return `${l.nom}${l.libelle ? ` ${l.libelle}` : ""}`; }) });
      } else if (partis.length) setRepris(null);
    });
    return () => cancelAnimationFrame(lit);
  }, [cle, ecrit, lignes, reponse]);
  const compte = (l: Ligne, valeur: string) => {
    setComptes((c) => ({ ...c, [l.variante_id]: valeur }));
    setAttendus((a) => ({ ...a, [l.variante_id]: attendu(l) }));
    ecrit(garde(comptage.current, l.variante_id, valeur, attendu(l), Date.now()));
  };
  const router = useRouter();
  useEffect(() => {
    let vivant = true;
    const regarde = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch(veille, { cache: "no-store" });
        const d = r.ok ? ((await r.json()) as { dernier: string | null }) : null;
        if (vivant && d && d.dernier !== dernier) router.refresh();
      } catch { /* hors ligne : on compte quand même */ }
    };
    const tic = window.setInterval(() => void regarde(), 20_000);
    const revient = () => void regarde();
    document.addEventListener("visibilitychange", revient);
    return () => { vivant = false; window.clearInterval(tic); document.removeEventListener("visibilitychange", revient); };
  }, [veille, dernier, router]);
  const [resteSeul, setResteSeul] = useState(false);
  const ou = useMemo(() => avancement(lignes.map((l) => l.fait)), [lignes]);
  const [lu, setLu] = useState<string | null>(null);
  const [filtre, setFiltre] = useState("");
  // (la frappe d'abord, le tri de la liste juste après)
  const cherche = useDeferredValue(filtre.trim());
  const [montre, setMontre] = useState(PAS_DE_LISTE);
  const [scannee, setScannee] = useState<string | null>(null);
  const parCode = useMemo(() => {
    const m = new Map<string, number>();
    lignes.forEach((l, i) => { if (l.sku) m.set(l.sku.toUpperCase(), i); });
    lignes.forEach((l, i) => { const c = codes[l.variante_id]; if (c) m.set(c.toUpperCase(), i); });
    return m;
  }, [lignes, codes]);
  // Compter en scannant : chaque pièce passée sous la caméra (ou la douchette) ajoute un.
  const scanne = (code: string): Lecture => {
    const i = parCode.get(code.toUpperCase());
    if (i === undefined) {
      // Inconnu, ou rangé dans un autre rayon : ce n'est pas le même geste (alpha, mourad).
      const texte = `« ${code} » : pas dans ce rayon.`;
      const suite = articleDuCode(fiches, code).then((a) => { const t = phraseCodeLu(code, a, "pas dans ce rayon"); setLu(t); return t; });
      setLu(texte);
      return { ok: false, texte, suite };
    }
    const l = lignes[i];
    const n = (QUANTITE.test(comptes[l.variante_id] ?? "") ? Number(comptes[l.variante_id]) : 0) + 1;
    compte(l, String(n));
    const texte = `${l.nom}${l.libelle ? ` · ${l.libelle}` : ""} : ${n} compté${n > 1 ? "s" : ""}`;
    setLu(texte);
    setScannee(l.variante_id);
    window.setTimeout(() => document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
    return { ok: true, texte };
  };
  const groupes = useMemo(() => {
    const g: Groupe[] = [];
    lignes.forEach((l) => {
      const dernier = g[g.length - 1];
      if (dernier && dernier.lignes[0].produit_id === l.produit_id) dernier.lignes.push(l);
      else g.push({ lignes: [l] });
    });
    return g;
  }, [lignes]);
  const rang = useMemo(() => new Map(lignes.map((l, i) => [l.variante_id, i])), [lignes]);
  // « Reste à compter » : sans ce qui est enregistré, sauf ce qu'on est en train de recompter.
  const aMontrer = useMemo(() => (!resteSeul ? groupes : groupes
    .map((g) => ({ lignes: g.lignes.filter((l) => !l.fait?.recent || comptes[l.variante_id]) }))
    .filter((g) => g.lignes.length)), [groupes, resteSeul, comptes]);
  const trouves = useMemo(() => {
    const mots = motsCherches(cherche);
    return aMontrer.filter((g) => g.lignes.some((l) => seLit(mots, l.nom, l.sku, l.libelle, codes[l.variante_id])));
  }, [aMontrer, cherche, codes]);
  // Soixante articles à la fois. La dernière pièce scannée, si elle n'est pas à l'écran, passe en tête.
  const premiers = trouves.slice(0, montre);
  const lue = scannee ? groupes.find((g) => g.lignes.some((l) => l.variante_id === scannee)) : undefined;
  const visibles = lue && !premiers.includes(lue) ? [lue, ...premiers] : premiers;
  const montrees = new Set(visibles.flatMap((g) => g.lignes.map((l) => l.variante_id)));
  const saisis = lignes.filter((l) => QUANTITE.test(comptes[l.variante_id] ?? ""));
  const faux = lignes.filter((l) => quantiteIllisible(comptes[l.variante_id]));
  const ecarts = saisis.filter((l) => Number(comptes[l.variante_id]) !== attendu(l));
  const enormes = ecarts.filter((l) => ecartEnorme(attendu(l), Number(comptes[l.variante_id])));
  const solde = ecarts.reduce((s, l) => s + Number(comptes[l.variante_id]) - attendu(l), 0);
  const geste = ecarts.length ? `Corriger ${enNombre(ecarts.length)} écart${ecarts.length > 1 ? "s" : ""}` : saisis.length ? "Confirmer le stock" : "Enregistrer l'inventaire";
  const suivant = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    // La case suivante à l'écran ; au bout, la suite de la liste s'affiche et l'on continue.
    const champs = () => [...(document.getElementById(`${id}-liste`)?.querySelectorAll<HTMLInputElement>("input") ?? [])];
    const rang = champs().indexOf(e.currentTarget);
    const va = (c: HTMLInputElement | undefined) => { c?.focus(); c?.select(); };
    if (champs()[rang + 1]) { e.preventDefault(); va(champs()[rang + 1]); }
    else if (premiers.length < trouves.length) { e.preventDefault(); setMontre((n) => n + PAS_DE_LISTE); window.setTimeout(() => va(champs()[rang + 1]), 0); }
  };
  return (
    <form method="post" action={action} className="carte ss-form inv-form"
          // Ce qui part s'efface de l'appareil quand la réponse dit « enregistré », pas avant.
          onSubmit={() => ecrit({ ...comptage.current, envoi: saisis.map((l) => l.variante_id) })}>
      <input type="hidden" name="action" value="inventaire" />
      {/* Ce qu'on attendait en comptant : une vente passée entre-temps ne s'efface pas (alpha, Mourad N081). */}
      <input type="hidden" name="vus" value={JSON.stringify(Object.fromEntries(saisis.map((l) => [l.variante_id, attendus[l.variante_id] ?? attendu(l)])))} />
      {repris ? (
        <div className="message message-info inv-repris" role="status">
          <span>
            {repris.n ? <><b>Comptage repris : {repris.n} version{repris.n > 1 ? "s" : ""}</b>{repris.le ? <> comptée{repris.n > 1 ? "s" : ""} {LE.format(repris.le)}</> : null}. </> : null}
            {repris.bouge.length ? (
              <><b>À recompter</b>, {repris.bouge.length > 1 ? "leur" : "son"} stock a bougé depuis : {repris.bouge.slice(0, 4).join(", ")}{repris.bouge.length > 4 ? ` et ${repris.bouge.length - 4} autre${repris.bouge.length > 5 ? "s" : ""}` : ""}.</>
            ) : null}
          </span>
          {repris.n ? (
            <button type="button" className="btn-lien" onClick={() => { ecrit(oublie(comptage.current, lignes.map((l) => l.variante_id))); setComptes({}); setRepris(null); }}>Repartir de zéro</button>
          ) : null}
        </div>
      ) : null}
      {ou.comptees ? (
        <div className="inv-ou">
          <p role="status">
            <b>{enNombre(ou.comptees)} version{ou.comptees > 1 ? "s" : ""} sur {enNombre(lignes.length)}</b> comptée{ou.comptees > 1 ? "s" : ""} depuis une semaine
            {ou.par.length ? <span className="discret"> · {ou.par.slice(0, 3).map(([qui, n]) => `${qui} ${enNombre(n)}`).join(", ")}{ou.par.length > 3 ? "…" : ""}</span> : null}
          </p>
          <div className="es-etats" role="group" aria-label="Ce que la liste montre">
            <button type="button" className="es-etat" aria-pressed={!resteSeul} aria-current={!resteSeul || undefined} onClick={() => setResteSeul(false)}>Tout le rayon</button>
            <button type="button" className="es-etat" aria-pressed={resteSeul} aria-current={resteSeul || undefined} onClick={() => { setResteSeul(true); setMontre(PAS_DE_LISTE); }}>Reste à compter ({enNombre(ou.reste)})</button>
          </div>
        </div>
      ) : null}
      <div className="inv-scan">
        <ScanCode onCode={scanne} continu libelle="Compter en scannant" />
        {groupes.length > A_CHERCHER ? (
          <label className="tr-cherche">
            <span className="sr-only">Chercher un article à compter</span>
            <Icone nom="recherche" taille={15} />
            <input type="search" value={filtre} onChange={(e) => { setFiltre(e.target.value); setMontre(PAS_DE_LISTE); setScannee(null); }} placeholder="Chercher : nom, référence ou code-barres" autoComplete="off"
                   onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          </label>
        ) : null}
        {lu ? <p className="rc-lu" role="status">{lu}</p> : null}
      </div>
      {visibles.length === 0 ? <p className="discret tr-rien">{cherche ? <>Rien ne correspond à « {filtre.trim()} » dans cette liste.</> : <>Tout ce rayon est compté.</>}</p> : null}
      <ol className="ss-liste" id={`${id}-liste`}>
        {visibles.map((g) => {
          const champ = (l: Ligne) => (
            <input id={`${id}-${rang.get(l.variante_id)}`} name={`v_${l.variante_id}`} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
                   aria-label={`Compté : ${l.nom}${l.libelle ? ` ${l.libelle}` : ""}`} placeholder="compté" value={comptes[l.variante_id] ?? ""}
                   aria-invalid={quantiteIllisible(comptes[l.variante_id]) || undefined} title={quantiteIllisible(comptes[l.variante_id]) ? MOT_ENTIER : undefined}
                   onChange={(e) => compte(l, saisieQuantite(e.target.value))}
                   onKeyDown={suivant} />
          );
          const badge = (l: Ligne) => {
            const v = comptes[l.variante_id] ?? "";
            const ecart = QUANTITE.test(v) ? Number(v) - attendu(l) : null;
            return (
              <span className="inv-ecart tabular-nums" data-sens={quantiteIllisible(v) ? "moins" : ecart === null ? undefined : ecart > 0 ? "plus" : ecart < 0 ? "moins" : "nul"} aria-live="polite">
                {quantiteIllisible(v) ? <><span aria-hidden="true">?</span><span className="sr-only">{MOT_ENTIER}</span></> : ecart === null ? "" : ecart === 0 ? "✓" : `${ecart > 0 ? "+" : "−"}${Math.abs(ecart)}`}
              </span>
            );
          };
          if (enCases(g)) {
            const t = g.lignes[0];
            const total = g.lignes.reduce((n, l) => n + attendu(l), 0);
            return (
              <li key={t.variante_id} className="inv-groupe">
                <div className="inv-groupe-tete">
                  <span className="ss-vignette" aria-hidden="true">{t.photo ? <Image src={urlFichier(t.photo)} alt="" width={44} height={44} /> : null}</span>
                  <span className="ss-produit">
                    <a href={`${fiches}/${t.produit_id}`} target="_blank" rel="noopener"><span className="ss-nom">{t.nom}</span></a>
                    <span className="discret tabular-nums">{g.lignes.length} versions · {total} pièce{total > 1 ? "s" : ""} sur l&apos;étagère</span>
                  </span>
                </div>
                <ul className="inv-cases" role="list">
                  {g.lignes.map((l) => (
                    <li key={l.variante_id} className="inv-ligne inv-case" data-hors-vente={l.hors_vente ? "" : undefined} title={[l.sku, l.hors_vente ? "hors vente" : null].filter(Boolean).join(" · ") || undefined}>
                      <b className="ss-decl inv-taille">{l.libelle}</b>
                      <span className="inv-attendu tabular-nums">
                        <span className="discret">sur l&apos;étagère</span> <b>{attendu(l)}</b>
                        {l.reserve ? <span className="discret inv-reserve">dont {l.reserve} promise{l.reserve > 1 ? "s" : ""}</span> : null}
                      </span>
                      <span className="inv-compte">{champ(l)}{badge(l)}</span>
                      {l.fait ? <span className="inv-fait" data-recent={l.fait.recent || undefined} title={l.fait.phrase}><Icone nom="coche" taille={11} /> <span aria-hidden="true">{l.fait.court}</span><span className="sr-only">{l.fait.phrase}</span></span> : null}
                    </li>
                  ))}
                </ul>
              </li>
            );
          }
          return g.lignes.map((l) => (
            <li key={l.variante_id} className="ss-ligne inv-ligne">
              <span className="ss-vignette" aria-hidden="true">{l.photo ? <Image src={urlFichier(l.photo)} alt="" width={44} height={44} /> : null}</span>
              <span className="ss-produit">
                <a href={`${fiches}/${l.produit_id}`} target="_blank" rel="noopener"><span className="ss-nom">{l.nom}</span>{l.libelle ? <b className="ss-decl">{l.libelle}</b> : null}</a>
                <span className="discret">{[l.sku, l.hors_vente ? "hors vente" : null].filter(Boolean).join(" · ")}</span>
                {l.fait ? <span className="inv-fait" data-recent={l.fait.recent || undefined}><Icone nom="coche" taille={12} /> {l.fait.phrase}</span> : null}
              </span>
              <span className="inv-attendu tabular-nums">
                <span className="discret">sur l&apos;étagère</span> <b>{attendu(l)}</b>
                {l.reserve ? <span className="discret inv-reserve">dont {l.reserve} promise{l.reserve > 1 ? "s" : ""}</span> : null}
              </span>
              <span className="inv-compte">{champ(l)}{badge(l)}</span>
            </li>
          ));
        })}
      </ol>
      <Suite reste={trouves.length - premiers.length} quoi={["article", "articles"]} onSuite={() => setMontre((n) => n + PAS_DE_LISTE)} />
      {/* Compté puis caché par la recherche, ou plus bas dans la liste : ça s'enregistre quand même. */}
      {saisis.filter((l) => !montrees.has(l.variante_id)).map((l) => (
        <input key={l.variante_id} type="hidden" name={`v_${l.variante_id}`} value={comptes[l.variante_id]} />
      ))}
      <div className="ss-bas">
        <div className="champ inv-note">
          <label htmlFor={`${id}-note`} className="sr-only">Note de l&apos;inventaire</label>
          <input id={`${id}-note`} name="note" maxLength={120} placeholder="Note (facultatif) : inventaire de fin de mois…" />
        </div>
        <p className="discret" aria-live="polite">
          {faux.length ? (
            <span className="inv-faux">{faux.length} case{faux.length > 1 ? "s" : ""} à corriger ({faux.slice(0, 2).map((l) => `${l.nom}${l.libelle ? ` ${l.libelle}` : ""} : « ${comptes[l.variante_id]} »`).join(", ")}{faux.length > 2 ? "…" : ""}) : un nombre entier de pièces.</span>
          ) : saisis.length ? `${saisis.length} compté${saisis.length > 1 ? "s" : ""} · ${ecarts.length} écart${ecarts.length > 1 ? "s" : ""}${ecarts.length ? ` (${solde > 0 ? "+" : solde < 0 ? "−" : ""}${enNombre(Math.abs(solde))} pièce${Math.abs(solde) > 1 ? "s" : ""})` : ""}${gardable ? " · gardé sur cet appareil" : ""}` : "Tapez ce que vous comptez ; une case vide n'est pas comptée."}
        </p>
        {/* Un écart énorme ressemble à une faute de frappe : on le relit avant qu'il ne parte. */}
        {enormes.length && !faux.length ? (
          <>
            <OuvreQuestion id={`${id}-sur`}>{geste}</OuvreQuestion>
            <div id={`${id}-sur`} popover="auto" className="confirmation" role="dialog" aria-labelledby={`${id}-sur-titre`}>
              <p id={`${id}-sur-titre`} className="confirmation-titre">{enormes.length > 1 ? "Ces écarts sont très grands" : "Cet écart est très grand"}</p>
              <ul className="inv-enormes">
                {enormes.slice(0, 5).map((l) => (
                  <li key={l.variante_id}>{l.nom}{l.libelle ? ` ${l.libelle}` : ""} : <b className="tabular-nums">{enNombre(Number(comptes[l.variante_id]))} compté{Number(comptes[l.variante_id]) > 1 ? "s" : ""}, {enNombre(attendu(l))} attendu{attendu(l) > 1 ? "s" : ""}</b></li>
                ))}
                {enormes.length > 5 ? <li className="discret">et {enormes.length - 5} autre{enormes.length > 6 ? "s" : ""}</li> : null}
              </ul>
              <p className="confirmation-texte">Le stock prendra ce que vous avez compté. Sûr de vous ?</p>
              <div className="confirmation-gestes">
                <button type="button" popoverTarget={`${id}-sur`} popoverTargetAction="hide" className="btn btn-second btn-petit">Revoir</button>
                <button type="submit" className="btn btn-primaire btn-petit">Oui, enregistrer</button>
              </div>
            </div>
          </>
        ) : <button type="submit" className="btn btn-primaire" disabled={!saisis.length || faux.length > 0}>{geste}</button>}
      </div>
    </form>
  );
}
