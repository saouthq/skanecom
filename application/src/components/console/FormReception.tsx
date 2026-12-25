"use client";

import { chiffresLatins } from "@/lib/chiffres";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Image from "@/components/ImageFichier";
import { Icone } from "./Icone";
import { ScanCode, type Lecture } from "./ScanCode";
import { PAS_DE_LISTE, Suite } from "./Suite";
import { urlFichier } from "@/lib/photos";
import type { ProduitReception } from "@/lib/gestion/reception";
import { millimes } from "@/lib/console/import";
import { formateMontant } from "@/lib/prix";
import { QUANTITE } from "@/lib/gestion/quantite";
import { motsCherches, produitTrouve } from "@/lib/gestion/recherche-articles";
import { Liste } from "@/components/console/Liste";
import { prixSurprenants } from "@/lib/gestion/achats";
import { QuestionPrix } from "./QuestionPrix";

/* ============================================================================
   LA RÉCEPTION D'UN ARRIVAGE — toutes les déclinaisons en vente, produit par
   produit : on tape la quantité reçue en face de chacune (Entrée passe à la
   suivante, au lieu d'envoyer), le nouveau stock s'affiche, le total de
   l'arrivage suit en bas de l'écran avec la note du bon de livraison.
   Un filtre (nom, marque, référence) pour aller droit aux valises reçues.

   Un formulaire HTML ordinaire : sans JavaScript, on saisit et on envoie.
   Envoyé en place (Retours.tsx), la réception enregistrée remet le
   formulaire à zéro (onReset) : les quantités se vident — rien ne part deux
   fois —, le filtre reste, sur les stocks qui viennent de monter.
   ========================================================================== */

/** Au-delà, la page ne déroule pas tout le catalogue : on cherche, ou on part des stocks bas. */
const GROS_CATALOGUE = 20;

export function FormReception({ action, produits, filtreInitial = "", produit = null, codes = {}, associer, codeInconnu = "", lieux = [], achats }: {
  action: string; produits: ProduitReception[]; filtreInitial?: string;
  /** Plusieurs lieux de stock : où entrent les pièces reçues (celui qui reçoit les arrivages, d'abord). */
  lieux?: { id: string; nom: string; recoit_les_arrivages: boolean }[];
  /** Où rattacher un code-barres inconnu à une déclinaison (produits/code/route.ts). */
  associer?: string;
  /** Un code que la boutique ne connaît pas, apporté par l'adresse (?code=, depuis la recherche du catalogue). */
  codeInconnu?: string;
  /** Les codes-barres de la boutique ({ variante_id: code }) : un code scanné ajoute une pièce à sa ligne. */
  codes?: Record<string, string>;
  /** Le suivi des achats, pour qui voit les prix d'achat : le prix du bon, à côté de la quantité (alpha, Mourad N092). */
  achats?: { couts: Record<string, number | null>; ventes: Record<string, number>; sans_tva: boolean };
  /** Venu de la fiche de ce produit : la réception faite, la page propose d'y revenir. */
  produit?: string | null;
}) {
  const [quantites, setQuantites] = useState<Record<string, string>>({});
  const [prix, setPrix] = useState<Record<string, string>>({});
  const [filtre, setFiltre] = useState(filtreInitial);
  const [tout, setTout] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  const cherche = filtre.trim();
  const mots = motsCherches(cherche);
  const gros = produits.length > GROS_CATALOGUE;
  // Un gros catalogue s'ouvre sur ce qui manque (rupture, sous le seuil) et sur ce qui est déjà saisi.
  const prioritaire = (p: ProduitReception) => p.variantes.some((v) => v.stock <= 0 || (v.seuil !== null && v.stock <= v.seuil));
  const saisi = (p: ProduitReception) => p.variantes.some((v) => (quantites[v.id] ?? "") !== "");
  const visibles = useMemo(
    () =>
      produits.filter((p) =>
        cherche
          ? produitTrouve(mots, p)
          : !gros || tout || prioritaire(p) || saisi(p),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [produits, cherche, gros, tout, quantites],
  );
  const caches = produits.length - visibles.length;
  // Soixante produits à la fois ; celui qu'on vient de scanner passe en tête s'il n'est pas à l'écran.
  const [montre, setMontre] = useState(PAS_DE_LISTE);
  const [scannee, setScannee] = useState<string | null>(null);
  const premiers = visibles.slice(0, montre);
  const lue = scannee ? produits.find((p) => p.variantes.some((v) => v.id === scannee)) : undefined;
  const affiches = lue && !premiers.includes(lue) ? [lue, ...premiers] : premiers;
  const aLEcran = new Set(affiches.flatMap((p) => p.variantes.map((v) => v.id)));

  // Venu de la fiche d'un produit (filtre posé d'avance) : le curseur attend dans sa première quantité.
  const premiere = filtreInitial ? visibles[0]?.variantes[0]?.id : undefined;
  const saisies = Object.entries(quantites).filter(([, q]) => QUANTITE.test(q) && Number(q) > 0);
  const pieces = saisies.reduce((s, [, q]) => s + Number(q), 0);
  const invalides = Object.values(quantites).filter((q) => q !== "" && !QUANTITE.test(q)).length;
  const prixIllisibles = saisies.filter(([id]) => Number.isNaN(millimes(prix[id] ?? "") ?? 0)).length;
  const ht = achats?.sans_tva ? "" : " HT";
  // « -3 » n'est pas illisible : c'est une quantité négative, et le dire aide à corriger (revue de Luna).
  const negatives = Object.values(quantites).filter((q) => /^\s*[-−]\s*\d+\s*$/.test(q)).length;
  // Le récapitulatif : chaque ligne saisie, même cachée par le filtre.
  const recap = saisies.map(([id, q]) => {
    const p = produits.find((x) => x.variantes.some((v) => v.id === id));
    const v = p?.variantes.find((x) => x.id === id);
    return { id, q: Number(q), nom: p ? `${p.nom}${v?.libelle ? ` · ${v.libelle}` : ""}` : id, sku: v?.sku ?? "" };
  });

  // Une virgule oubliée dans un prix : la question se pose avant d'enregistrer (alpha, Mourad N100).
  const surprenants = achats ? prixSurprenants(recap.map((r) => {
    const m = millimes(prix[r.id] ?? "");
    return { nom: r.nom, prix: Number.isNaN(m ?? 0) ? null : m, connu: achats.couts[r.id], vente: achats.ventes[r.id] };
  })) : [];

  // Scanner : chaque lecture ajoute une pièce à la déclinaison du code (son code-barres, sinon sa référence).
  // Les quantités telles qu'elles viennent d'être saisies ou lues, sans attendre le rendu.
  const dernieres = useRef<Record<string, string>>({});
  useEffect(() => { dernieres.current = quantites; }, [quantites]);
  const [lu, setLu] = useState<string | null>(null);
  // Un code que la boutique ne connaît pas : on le rattache sur place à l'article qu'on a en main
  // (« C'est lui », sur sa ligne). `compter` : il vient d'être scanné, la pièce est là — elle est comptée.
  const [inconnu, setInconnu] = useState<{ code: string; compter: boolean } | null>(codeInconnu ? { code: codeInconnu, compter: false } : null);
  const [rattaches, setRattaches] = useState<Record<string, string>>({});
  const [rattache, setRattache] = useState<{ envoi: string | null; erreur: string | null }>({ envoi: null, erreur: null });
  const parCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of produits) for (const v of p.variantes) m.set(v.sku.toUpperCase(), v.id);
    for (const [vid, c] of Object.entries({ ...codes, ...rattaches })) m.set(c.toUpperCase(), vid);
    return m;
  }, [produits, codes, rattaches]);
  const scanne = (code: string, connue?: string): Lecture => {
    const vid = connue ?? parCode.get(code.toUpperCase());
    if (!vid) {
      setLu(null);
      setRattache({ envoi: null, erreur: null });
      setInconnu({ code, compter: true });
      return { ok: false, texte: `« ${code} » n'est sur aucune fiche : touchez « Terminé » pour le rattacher à un article.` };
    }
    const p = produits.find((x) => x.variantes.some((v) => v.id === vid))!;
    const v = p.variantes.find((x) => x.id === vid)!;
    // Le compte part du dernier état connu (deux lectures coup sur coup, ou une lecture au retour
    // d'un rattachement, n'attendent pas le rendu).
    const total = (QUANTITE.test(dernieres.current[vid] ?? "") ? Number(dernieres.current[vid]) : 0) + 1;
    dernieres.current = { ...dernieres.current, [vid]: String(total) };
    setQuantites((avant) => ({ ...avant, [vid]: String(total) }));
    setScannee(vid);
    // La ligne paraît (un gros catalogue la cachait) et se voit.
    window.setTimeout(() => {
      document.getElementById(`q-${vid}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      setLu(`${p.nom}${v.libelle ? ` · ${v.libelle}` : ""} : ${total} reçue${total > 1 ? "s" : ""}`);
    }, 0);
    return { ok: true, texte: `${p.nom}${v.libelle ? ` · ${v.libelle}` : ""} : ${total} reçue${total > 1 ? "s" : ""}` };
  };

  // « C'est lui » : le code inconnu est enregistré sur la fiche de cette déclinaison, et la pièce comptée.
  const rattacher = async (vid: string) => {
    if (!inconnu || !associer || rattache.envoi) return;
    setRattache({ envoi: vid, erreur: null });
    try {
      const r = await fetch(associer, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variante: vid, code: inconnu.code }) });
      const corps = (await r.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!r.ok || !corps?.ok) { setRattache({ envoi: null, erreur: corps?.message ?? "Le code n'a pas pu être enregistré. Réessayez." }); return; }
      setRattaches((avant) => ({ ...avant, [vid]: inconnu.code }));
      setRattache({ envoi: null, erreur: null });
      setInconnu(null);
      if (inconnu.compter) scanne(inconnu.code, vid);
      else {
        const p = produits.find((x) => x.variantes.some((v) => v.id === vid));
        const v = p?.variantes.find((x) => x.id === vid);
        setLu(`Code « ${inconnu.code} » enregistré sur ${p?.nom ?? "l'article"}${v?.libelle ? ` · ${v.libelle}` : ""}. Scannez-le pour compter les pièces reçues.`);
      }
    } catch {
      setRattache({ envoi: null, erreur: "Le code n'a pas pu être enregistré (réseau coupé ?). Réessayez." });
    }
  };

  // Entrée : la déclinaison suivante (on saisit un bon de livraison ligne à ligne).
  const suivante = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    // Les produits masqués par le filtre sont sautés.
    // Du prix, on passe à la quantité de la même ligne ; de la quantité, à la ligne suivante.
    if (e.currentTarget.classList.contains("ar-prix")) { e.currentTarget.parentElement?.querySelector<HTMLInputElement>(".rc-quantite")?.focus(); return; }
    const champs = [...document.querySelectorAll<HTMLInputElement>(".rc-quantite")].filter((c) => c.offsetParent !== null);
    champs[champs.indexOf(e.currentTarget) + 1]?.focus();
  };

  return (
    <form method="post" action={action} className="rc-form" data-envoi={envoi ? "" : undefined}
          onSubmit={() => { setEnvoi(true); window.setTimeout(() => setEnvoi(false), 8000); }}
          onReset={() => { setQuantites({}); setPrix({}); setEnvoi(false); }}>
      {achats ? <input type="hidden" name="achats" value="1" /> : null}
      {produit ? <><input type="hidden" name="produit" value={produit} /><input type="hidden" name="filtre" value={filtreInitial} /></> : null}
      <div className="rc-filtre">
        <span className="rc-filtre-ligne">
          <span className="bo-recherche-champ">
            <Icone nom="recherche" />
            <input type="search" className="entree" value={filtre} onChange={(e) => { setFiltre(e.target.value); setMontre(PAS_DE_LISTE); setScannee(null); }}
                   onKeyDown={(e) => {
                     // Une douchette tape le code puis Entrée : la pièce est comptée, le champ se vide.
                     // Entrée dans le filtre n'enregistre jamais la réception.
                     if (e.key !== "Enter") return;
                     e.preventDefault();
                     if (parCode.has(filtre.trim().toUpperCase())) { scanne(filtre.trim()); setFiltre(""); }
                     // Un code-barres (que des chiffres) que la boutique ne connaît pas : on propose de le rattacher.
                     else if (/^\d{8,14}$/.test(filtre.trim())) { scanne(filtre.trim()); setFiltre(""); }
                   }}
                   placeholder="Chercher : nom, marque, référence ou code-barres" aria-label="Chercher les produits reçus" autoComplete="off" />
          </span>
          <ScanCode onCode={(c) => scanne(c)} continu />
        </span>
        {lu ? <p className="rc-lu" role="status">{lu}</p> : null}
        {inconnu ? (
          <div className="rc-inconnu" role="alert">
            <p>
              <b>« {inconnu.code} » n&apos;est encore sur aucune fiche.</b>{" "}
              {associer
                ? <>Cherchez l&apos;article qu&apos;il désigne, puis touchez <b>C&apos;est lui</b> sur sa ligne : le code est enregistré sur sa fiche{inconnu.compter ? ", et la pièce comptée" : ""}.</>
                : <>Ouvrez la fiche de l&apos;article (Catalogue), onglet « Prix et stock » : chaque version a son champ « Code-barres ».</>}
            </p>
            {rattache.erreur ? <p className="rc-inconnu-erreur">{rattache.erreur}</p> : null}
            <button type="button" className="lien" onClick={() => { setInconnu(null); setRattache({ envoi: null, erreur: null }); }}>Ne pas le rattacher</button>
          </div>
        ) : null}
        {achats ? <p className="rc-aide discret">Le prix d&apos;achat{ht} se change ici si le bon en porte un autre. Le prix moyen et la marge suivent. Laissé vide, il ne bouge pas.</p> : null}
        {gros && !cherche ? (
          <p className="rc-aide discret">
            {tout
              ? <>Tout le catalogue ({produits.length} produits). </>
              : <>En tête : les ruptures et les stocks bas ({visibles.length}). Pour le reste, cherchez la référence du bon de livraison{caches ? ` (${caches} autres produits)` : ""}. </>}
            <button type="button" className="lien" onClick={() => setTout((t) => !t)}>{tout ? "Ne montrer que les stocks bas" : "Tout afficher"}</button>
          </p>
        ) : null}
      </div>

      <div className="rc-produits">
        {affiches.map((p) => (
          <section key={p.id} className="carte rc-produit" aria-labelledby={`rc-${p.id}`}>
            <div className="rc-produit-tete">
              <span className="rc-vignette" aria-hidden="true">
                {p.image ? <Image src={urlFichier(p.image)} alt="" fill sizes="44px" /> : <Icone nom="colis" taille={18} />}
              </span>
              <h2 id={`rc-${p.id}`} className="rc-produit-nom">
                {p.nom}
                {p.marque ? <span className="discret"> · {p.marque}</span> : null}
              </h2>
              {!p.publie ? <span className="ui-etat">Brouillon</span> : null}
            </div>
            {/* Des pointures, des tailles : en cases côte à côte, pas une ligne chacune (sept fois moins haut).
                Un code à rattacher (« C'est lui ») garde les lignes : le bouton y a sa place. */}
            <ul className="rc-lignes" data-grille={!achats && !inconnu && p.variantes.length >= 4 && p.variantes.every((x) => (x.libelle ?? "").length > 0 && (x.libelle ?? "").length <= 14) ? "" : undefined}>
              {p.variantes.map((v) => {
                const q = quantites[v.id] ?? "";
                const lisible = QUANTITE.test(q) && Number(q) > 0;
                const bas = v.seuil !== null && v.stock <= v.seuil;
                return (
                  <li key={v.id} className="rc-ligne" data-saisie={lisible ? "" : undefined} data-invalide={q && !QUANTITE.test(q) ? "" : undefined}>
                    <label htmlFor={`q-${v.id}`} className="rc-quoi" title={v.sku ?? undefined}>
                      <b>{v.libelle || "Modèle unique"}</b>
                      <span className="discret tabular-nums">{v.sku}</span>
                    </label>
                    {inconnu && associer ? (
                      <button type="button" className="btn btn-second btn-petit rc-cest-lui" disabled={rattache.envoi !== null} onClick={() => rattacher(v.id)}
                              aria-label={`C'est lui : rattacher le code ${inconnu.code} à ${p.nom}${v.libelle ? `, ${v.libelle}` : ""}`}>
                        {rattache.envoi === v.id ? "…" : "C'est lui"}
                      </button>
                    ) : null}
                    <span className={`rc-stock tabular-nums${bas ? " rc-stock-bas" : ""}`}>
                      {v.stock} <span className="rc-unite">en stock</span>
                      {lisible ? <span className="rc-apres"> → {v.stock + Number(q)}</span> : null}
                    </span>
                    {/* Pendant qu'on rattache un code, « C'est lui » prend la place du prix ; ce qui est tapé part quand même. */}
                    {achats && inconnu && associer ? (prix[v.id] ? <input type="hidden" name={`p:${v.id}`} value={prix[v.id]} /> : null) : achats ? (
                      <input name={`p:${v.id}`} className="entree ar-prix tabular-nums" inputMode="decimal" autoComplete="off"
                             value={prix[v.id] ?? ""} placeholder={achats.couts[v.id] ? formateMontant(achats.couts[v.id]!) : `Achat${ht}`}
                             onChange={(e) => setPrix((a) => ({ ...a, [v.id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))}
                             onKeyDown={suivante} aria-invalid={Number.isNaN(millimes(prix[v.id] ?? "") ?? 0) || undefined}
                             aria-label={`Prix d'achat unitaire${ht}, TND : ${p.nom}${v.libelle ? `, ${v.libelle}` : ""}`} />
                    ) : null}
                    <input
                      id={`q-${v.id}`}
                      name={`q:${v.id}`}
                      className="entree rc-quantite tabular-nums"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      value={q}
                      onChange={(e) => setQuantites((avant) => ({ ...avant, [v.id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))}
                      onKeyDown={suivante}
                      autoFocus={v.id === premiere}
                      aria-label={`Quantité reçue : ${p.nom}${v.libelle ? `, ${v.libelle}` : ""}`}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <Suite reste={visibles.length - premiers.length} quoi={["produit", "produits"]} onSuite={() => setMontre((n) => n + PAS_DE_LISTE)} />
        {/* Saisi puis caché par la recherche, ou plus bas dans la liste : ça s'enregistre quand même. */}
        {Object.entries(quantites).filter(([v, q]) => q !== "" && !aLEcran.has(v)).map(([v, q]) => (
          <Fragment key={v}><input type="hidden" name={`q:${v}`} value={q} />{achats && prix[v] ? <input type="hidden" name={`p:${v}`} value={prix[v]} /> : null}</Fragment>
        ))}
        {visibles.length === 0 ? (
          <p className="discret rc-rien">{cherche ? <>Aucun produit ne correspond à « {filtre} ».</> : "Aucune rupture ni stock bas : cherchez les produits reçus par leur nom ou leur référence."}</p>
        ) : null}
      </div>

      <div className="rc-barre" data-vide={saisies.length === 0 && !invalides ? "" : undefined}>
        {recap.length ? (
          <details className="rc-recap">
            <summary>{recap.length > 1 ? `Voir les ${recap.length} lignes saisies` : "Voir la ligne saisie"}</summary>
            <ul>
              {recap.map((r) => (
                <li key={r.id}>
                  <span className="tabular-nums rc-recap-q">+{r.q}</span>
                  <span className="rc-recap-nom">{r.nom} <span className="discret">{r.sku}</span></span>
                  <button type="button" className="lien" onClick={() => setQuantites((a) => { const n = { ...a }; delete n[r.id]; return n; })}
                          aria-label={`Retirer ${r.nom}`}>Retirer</button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <p className="rc-total" aria-live="polite">
          {saisies.length === 0 ? (
            "Tapez les quantités reçues."
          ) : (
            <>
              <b className="tabular-nums">{pieces}</b> pièce{pieces > 1 ? "s" : ""} sur <b className="tabular-nums">{saisies.length}</b> version{saisies.length > 1 ? "s" : ""}
            </>
          )}
          {negatives ? <span className="rc-invalide"> · {negatives} quantité{negatives > 1 ? "s" : ""} négative{negatives > 1 ? "s" : ""} : on reçoit des pièces, en chiffres positifs</span> : null}
          {invalides - negatives ? <span className="rc-invalide"> · {invalides - negatives} quantité{invalides - negatives > 1 ? "s" : ""} illisible{invalides - negatives > 1 ? "s" : ""}</span> : null}
          {prixIllisibles ? <span className="rc-invalide"> · {prixIllisibles} prix d&apos;achat illisible{prixIllisibles > 1 ? "s" : ""} : écrivez par exemple 12,500</span> : null}
        </p>
        {lieux.length > 0 ? (
          <Liste name="lieu" className="entree rc-lieu" aria-label="Le lieu où entrent les pièces" defaultValue={lieux.find((l) => l.recoit_les_arrivages)?.id ?? lieux[0].id}>
            {lieux.map((l) => <option key={l.id} value={l.id}>Dans : {l.nom}</option>)}
          </Liste>
        ) : null}
        <input name="note" className="entree rc-note" maxLength={300} placeholder="Note : n° du bon de livraison, fournisseur…" aria-label="Note de la réception" />
        <QuestionPrix id="reception" surprenants={surprenants} ht={ht} disabled={envoi || saisies.length === 0 || invalides + prixIllisibles > 0} envoi={envoi}>
          <Icone nom="colis" taille={16} /> {envoi ? "Enregistrement…" : "Enregistrer la réception"}
        </QuestionPrix>
      </div>
    </form>
  );
}
