"use client";

import { chiffresLatins } from "@/lib/chiffres";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Image from "@/components/ImageFichier";
import { Icone } from "./Icone";
import { ScanCode, type Lecture } from "./ScanCode";
import { adresseDesCodes, useArticleDuCode } from "./CodesBarres";
import { PAS_DE_LISTE, Suite } from "./Suite";
import { urlFichier } from "@/lib/photos";
import { millimes } from "@/lib/console/import";
import { montantAchat, sansCompter } from "@/lib/gestion/achats";
import { formateMontant } from "@/lib/prix";
import type { ProduitReception } from "@/lib/gestion/reception";
import { QUANTITE } from "@/lib/gestion/quantite";
import { motsCherches, produitTrouve } from "@/lib/gestion/recherche-articles";
import type { Arrivage } from "@/lib/gestion/arrivages";
import { Liste } from "@/components/console/Liste";

/* ============================================================================
   ANNONCER UN ARRIVAGE (ou le changer tant qu'il est attendu) — son nom, sa
   date prévue, une note, puis la quantité attendue en face de chaque
   déclinaison : la même liste que la réception (Entrée passe à la suivante),
   avec un filtre et « les épuisées seulement » — celles qui se
   précommanderont dès l'annonce si le réglage est allumé.

   Un formulaire HTML ordinaire (`q:<id>`, comme la réception) : sans
   JavaScript, on saisit et on envoie.
   ========================================================================== */

/** Au-delà, la liste s'ouvre sur ce qui manque (comme la réception) : aligner deux cents produits
 *  au téléphone, c'était des dizaines d'écrans à faire défiler avant le bouton. */
const GROS_CATALOGUE = 20;

export function FormArrivage({ action, produits, arrivage, aujourdhui, suffixe, achats, initiales, precommandes = false }: {
  action: string;
  produits: ProduitReception[];
  /** Changer un arrivage attendu : ses champs et ses quantités partent de là. */
  arrivage?: Arrivage;
  /** AAAA-MM-JJ à Tunis : une annonce ne se fait pas pour hier. */
  aujourdhui: string;
  suffixe: string;
  /** La vitrine propose de précommander : le dire sur les lignes épuisées. */
  precommandes?: boolean;
  /** Des quantités déjà connues (le bon de commande du Stock) : { déclinaison: quantité }. */
  initiales?: Record<string, string>;
  /** Le suivi des achats (réglage achats.suivi) : le fournisseur, et un prix d'achat par ligne. */
  achats?: { fournisseurs: { id: string; nom: string }[]; fournisseur_id: string | null; prix: Record<string, number>; couts: Record<string, number | null>; sans_tva: boolean };
}) {
  const [quantites, setQuantites] = useState<Record<string, string>>(
    () => arrivage ? Object.fromEntries(arrivage.lignes.map((l) => [l.variante_id, String(l.quantite)])) : { ...(initiales ?? {}) },
  );
  // Le prix d'achat de chaque ligne : celui de l'arrivage, sinon le prix d'achat connu de la déclinaison.
  const [prix, setPrix] = useState<Record<string, string>>(() => Object.fromEntries([
    // Venu du bon de commande : le prix d'achat connu, à corriger si le fournisseur a changé le sien.
    ...Object.keys(initiales ?? {}).flatMap((k) => (achats?.couts[k] ? [[k, achats.couts[k]!] as const] : [])),
    ...Object.entries(achats?.prix ?? {}),
  ].map(([k, m]) => [k, formateMontant(Number(m))])));
  // Une boutique qui ne s'occupe pas de TVA tape ce qu'elle a payé (bêta, Slim S007).
  const ht = achats?.sans_tva ? "" : " HT";
  const [filtre, setFiltre] = useState("");
  const [lu, setLu] = useState<Lecture | null>(null);
  // Les produits qu'un scan a touchés : ils restent à l'écran, même quand la liste ne montre que les stocks bas.
  const [montres, setMontres] = useState<Set<string>>(() => new Set());
  // Scanner les articles commandés : chaque lecture ajoute une pièce à la ligne (le code-barres, sinon la référence).
  const references = useMemo(
    () => new Map(produits.flatMap((p) => p.variantes.map((v) => [v.sku.toUpperCase(), v.id] as const))),
    [produits],
  );
  const articleDuCode = useArticleDuCode(adresseDesCodes(action), references);
  const dernieres = useRef(quantites);
  useEffect(() => { dernieres.current = quantites; }, [quantites]);
  const scanne = (code: string): Lecture => {
    const vid = articleDuCode(code);
    const p = vid ? produits.find((x) => x.variantes.some((v) => v.id === vid)) : undefined;
    const v = p?.variantes.find((x) => x.id === vid);
    if (!p || !v) return { ok: false, texte: `« ${code} » : aucun article ne porte ce code. Rattachez-le d'abord (Catalogue → Arrivage, ou la fiche de l'article).` };
    const total = (QUANTITE.test(dernieres.current[v.id] ?? "") ? Number(dernieres.current[v.id]) : 0) + 1;
    const suivantes = { ...dernieres.current, [v.id]: String(total) };
    dernieres.current = suivantes;
    setQuantites(suivantes);
    setMontres((m) => (m.has(p.id) ? m : new Set(m).add(p.id)));
    return { ok: true, texte: `${p.nom}${v.libelle ? ` · ${v.libelle}` : ""} : ${total} attendue${total > 1 ? "s" : ""}` };
  };
  // Venu du bon de commande : on ne montre d'abord que ses lignes (« les épuisées seulement » les garde aussi).
  const [epuisees, setEpuisees] = useState(Boolean(initiales && Object.keys(initiales).length));

  const [tout, setTout] = useState(false);
  const cherche = filtre.trim();
  const mots = motsCherches(cherche);
  // Un code-barres tapé en entier dans le filtre montre son article.
  const duCode = cherche ? articleDuCode(cherche) : null;
  const gros = produits.length > GROS_CATALOGUE;
  // Un gros catalogue s'ouvre sur ce qu'il faut recommander (rupture, sous le seuil) et sur ce qui est déjà saisi.
  const prioritaire = (p: ProduitReception) => p.variantes.some((v) => v.stock <= 0 || (v.seuil !== null && v.stock <= v.seuil) || quantites[v.id]);
  // Ce que l'arrivage apporte déjà passe en tête, dans son ordre : on ouvre « Changer » pour ces lignes-là, pas pour
  // les deux cents ruptures du catalogue (alpha, Mourad N092). Figé à l'ouverture : une quantité tapée ne déplace rien.
  const [siens] = useState(() => new Set(Object.keys(quantites)));
  const sien = (p: ProduitReception) => p.variantes.some((v) => siens.has(v.id));
  // … et dans chacun, ses versions d'abord : la neuvième taille ne se cherche pas sous les huit autres.
  const siennesDAbord = (p: ProduitReception): ProduitReception =>
    ({ ...p, variantes: [...p.variantes.filter((v) => siens.has(v.id)), ...p.variantes.filter((v) => !siens.has(v.id))] });
  const enTete = useMemo(() => (siens.size ? [...produits.filter(sien).map(siennesDAbord), ...produits.filter((p) => !sien(p))] : produits),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [produits, siens]);
  const visibles = useMemo(
    () =>
      enTete.filter(
        (p) =>
          (!epuisees || p.variantes.some((v) => v.stock <= 0 || quantites[v.id])) &&
          (cherche
            ? p.variantes.some((v) => v.id === duCode) || produitTrouve(mots, p)
            : !gros || tout || epuisees || prioritaire(p) || montres.has(p.id)),
      ),
    // Les quantités ne refont pas la liste : une valeur tapée n'escamote pas sa ligne.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enTete, cherche, epuisees, duCode, gros, tout, montres],
  );
  const caches = produits.length - visibles.length;
  // Soixante produits à la fois ; ceux qu'un scan vient de toucher passent en tête s'ils ne sont pas à l'écran.
  const [montre, setMontre] = useState(PAS_DE_LISTE);
  const premiers = visibles.slice(0, montre);
  const affiches = [...enTete.filter((p) => montres.has(p.id) && !premiers.includes(p)), ...premiers];
  // Où finissent ses lignes et où commence ce qu'on peut y ajouter : la même liste, coupée d'un titre.
  const siennes = affiches.filter(sien).length;
  const premierAjout = arrivage && siennes ? affiches.findIndex((p) => !sien(p) && !montres.has(p.id)) : -1;
  const aLEcran = new Set(affiches.flatMap((p) => p.variantes.map((v) => v.id)));

  const saisies = Object.entries(quantites).filter(([, q]) => QUANTITE.test(q) && Number(q) > 0);
  const pieces = saisies.reduce((s, [, q]) => s + Number(q), 0);
  const invalides = Object.values(quantites).filter((q) => q !== "" && !QUANTITE.test(q)).length;
  // « -3 » n'est pas illisible : c'est une quantité négative, et le dire aide à corriger (revue de Luna).
  const negatives = Object.values(quantites).filter((q) => /^\s*[-−]\s*\d+\s*$/.test(q)).length;
  const stockDe = new Map(produits.flatMap((p) => p.variantes.map((v) => [v.id, v.stock] as const)));
  const aPrecommander = saisies.filter(([id]) => (stockDe.get(id) ?? 0) <= 0).length;
  // Le montant de la commande au fournisseur, et combien d'articles il laisse de côté faute de prix (Nadia N111).
  const { montant, sans_prix } = achats
    ? montantAchat(saisies.map(([vid, q]) => { const m = millimes(prix[vid] ?? ""); return { quantite: Number(q), prix: m === null || Number.isNaN(m) ? null : m }; }))
    : { montant: 0, sans_prix: 0 };

  const suivante = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    // Les produits masqués par le filtre sont sautés.
    const champs = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>(".rc-quantite") ?? [])].filter((c) => c.offsetParent !== null);
    champs[champs.indexOf(e.currentTarget) + 1]?.focus();
  };

  const id = (x: string) => `${x}-${suffixe}`;

  return (
    <form method="post" action={action} className="rc-form ar-form" onReset={() => setQuantites({})}>
      <input type="hidden" name="geste" value="enregistrer" />
      {arrivage ? <input type="hidden" name="arrivage_id" value={arrivage.id} /> : null}

      <div className="ar-champs">
        <div className="champ">
          <label htmlFor={id("nom")}>Nom de l&apos;arrivage</label>
          <input id={id("nom")} name="nom" className="entree" required minLength={2} maxLength={60}
                 defaultValue={arrivage?.nom ?? ""} placeholder="Conteneur d'octobre" autoComplete="off" />
        </div>
        <div className="champ">
          <label htmlFor={id("date")}>Arrivée prévue</label>
          <input id={id("date")} name="date_prevue" type="date" className="entree" required
                 min={arrivage ? undefined : aujourdhui} defaultValue={arrivage?.date_prevue ?? ""} />
        </div>
        {achats ? (
          <div className="champ">
            <input type="hidden" name="achats" value="1" />
            <label htmlFor={id("fournisseur")}>Fournisseur</label>
            <Liste id={id("fournisseur")} name="fournisseur_id" className="entree" defaultValue={achats.fournisseur_id ?? ""}>
              <option value="">Sans fournisseur</option>
              {achats.fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
            </Liste>
          </div>
        ) : null}
        <div className="champ ar-champ-note">
          <label htmlFor={id("note")}>Note <span className="discret">(facultatif)</span></label>
          <input id={id("note")} name="note" className="entree" maxLength={300}
                 defaultValue={arrivage?.note ?? ""} placeholder="Fournisseur, n° de commande, port…" autoComplete="off" />
        </div>
      </div>

      <div className="rc-filtre ar-filtre">
        <span className="bo-recherche-champ">
          <Icone nom="recherche" />
          <input type="search" className="entree" value={filtre} onChange={(e) => { setFiltre(e.target.value); setMontre(PAS_DE_LISTE); }}
                 onKeyDown={(e) => {
                   // Entrée dans le filtre n'enregistre jamais la commande. Une douchette tape le code puis
                   // Entrée : une pièce de plus sur la ligne de l'article, le champ se vide.
                   if (e.key !== "Enter") return;
                   e.preventDefault();
                   const code = filtre.trim();
                   if (articleDuCode(code) || /^\d{8,14}$/.test(code)) { setLu(scanne(code)); setFiltre(""); }
                 }}
                 placeholder="Filtrer : nom, marque, référence ou code-barres" aria-label="Filtrer les produits" autoComplete="off" />
        </span>
        <ScanCode onCode={scanne} continu libelle="Scanner" />
        {lu ? <p className={lu.ok ? "rc-lu" : "rc-lu rc-lu-refus"} role="status">{lu.texte}</p> : null}
        {achats ? <p className="ar-colonnes discret">Sur chaque ligne : le prix d&apos;achat unitaire {achats.sans_tva ? "(TND)" : "hors taxe (TND HT)"}, puis la quantité attendue.</p> : null}
        <label className="ar-epuisees">
          <input type="checkbox" checked={epuisees} onChange={(e) => setEpuisees(e.target.checked)} />
          Les épuisées seulement
        </label>
        {gros && !cherche && !epuisees ? (
          <p className="rc-aide discret">
            {tout
              ? <>Tout le catalogue ({produits.length} produits). </>
              : <>{arrivage ? "D'abord ses lignes, puis les" : "En tête : les"} ruptures et les stocks bas ({visibles.length}). Pour le reste, cherchez un nom ou une référence, ou scannez{caches ? ` (${caches} autres produits)` : ""}. </>}
            <button type="button" className="lien" onClick={() => setTout((t) => !t)}>{tout ? "Ne montrer que les stocks bas" : "Tout afficher"}</button>
          </p>
        ) : null}
      </div>

      <div className="rc-produits">
        {arrivage && siennes ? <h2 className="ar-groupe">Dans cet arrivage <span className="compte-onglet">{siennes}</span></h2> : null}
        {affiches.map((p, i) => (
          <Fragment key={p.id}>
          {i === premierAjout ? <h2 className="ar-groupe">{cherche ? "Hors de cet arrivage" : "À y ajouter"}</h2> : null}
          <section className="carte rc-produit" aria-labelledby={id(`ar-${p.id}`)}>
            <div className="rc-produit-tete">
              <span className="rc-vignette" aria-hidden="true">
                {p.image ? <Image src={urlFichier(p.image)} alt="" fill sizes="44px" /> : <Icone nom="colis" taille={18} />}
              </span>
              <h3 id={id(`ar-${p.id}`)} className="rc-produit-nom">
                {p.nom}
                {p.marque ? <span className="discret"> · {p.marque}</span> : null}
              </h3>
              {!p.publie ? <span className="ui-etat">Brouillon</span> : null}
            </div>
            {/* Des pointures, des tailles : en cases côte à côte (sans prix d'achat à taper sur chaque ligne). */}
            <ul className="rc-lignes" data-grille={!achats && p.variantes.length >= 4 && p.variantes.every((x) => (x.libelle ?? "").length > 0 && (x.libelle ?? "").length <= 14) ? "" : undefined}>
              {p.variantes.map((v) => {
                const q = quantites[v.id] ?? "";
                const lisible = QUANTITE.test(q) && Number(q) > 0;
                const epuisee = v.stock <= 0;
                // « Les épuisées seulement » : une déclinaison en stock, sans quantité tapée, se cache aussi.
                return (
                  <li key={v.id} className="rc-ligne" hidden={epuisees && !epuisee && !q}
                      data-saisie={lisible ? "" : undefined} data-invalide={q && !QUANTITE.test(q) ? "" : undefined}>
                    <label htmlFor={id(`q-${v.id}`)} className="rc-quoi" title={v.sku ?? undefined}>
                      <b>{v.libelle || "Modèle unique"}</b>
                      <span className="discret tabular-nums">{v.sku}</span>
                    </label>
                    <span className={`rc-stock tabular-nums${epuisee ? " rc-stock-bas" : ""}`}>
                      {epuisee ? "Épuisée" : `${v.stock} en stock`}
                      {lisible && epuisee && precommandes ? <span className="rc-apres"> · se précommande</span> : null}
                    </span>
                    {achats ? (
                      <input
                        name={`p:${v.id}`}
                        className="entree ar-prix tabular-nums"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder={achats.couts[v.id] ? formateMontant(achats.couts[v.id]!) : `Prix d'achat${ht}`}
                        value={prix[v.id] ?? ""}
                        onChange={(e) => setPrix((avant) => ({ ...avant, [v.id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))}
                        aria-label={`Prix d'achat unitaire${ht}, TND : ${p.nom}${v.libelle ? `, ${v.libelle}` : ""}`}
                        title={`Prix d'achat unitaire (TND${ht})`}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); document.getElementById(id(`q-${v.id}`))?.focus(); } }}
                      />
                    ) : null}
                    <input
                      id={id(`q-${v.id}`)}
                      name={`q:${v.id}`}
                      className="entree rc-quantite tabular-nums"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      value={q}
                      onChange={(e) => setQuantites((avant) => ({ ...avant, [v.id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))}
                      onKeyDown={suivante}
                      aria-label={`Quantité attendue : ${p.nom}${v.libelle ? `, ${v.libelle}` : ""}`}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
          </Fragment>
        ))}
        <Suite reste={visibles.length - premiers.length} quoi={["produit", "produits"]} onSuite={() => setMontre((n) => n + PAS_DE_LISTE)} />
        {/* Saisi puis caché par le filtre, ou plus bas dans la liste : la quantité et son prix partent quand même. */}
        {Object.entries(quantites).filter(([v, q]) => q !== "" && !aLEcran.has(v)).map(([v, q]) => (
          <Fragment key={v}><input type="hidden" name={`q:${v}`} value={q} />{achats && prix[v] ? <input type="hidden" name={`p:${v}`} value={prix[v]} /> : null}</Fragment>
        ))}
        {visibles.length === 0 ? (
          <p className="discret rc-rien">{cherche ? `Aucun produit ne correspond à « ${filtre} ».` : epuisees ? "Aucune version épuisée." : "Aucune rupture ni stock bas : cherchez les produits attendus par leur nom ou leur référence."}</p>
        ) : null}
      </div>

      <div className="rc-barre" data-vide={saisies.length === 0 && !invalides ? "" : undefined}>
        <p className="rc-total" aria-live="polite">
          {saisies.length === 0 ? (
            "Tapez les quantités attendues."
          ) : (
            <>
              <b className="tabular-nums">{pieces}</b> pièce{pieces > 1 ? "s" : ""} sur <b className="tabular-nums">{saisies.length}</b> version{saisies.length > 1 ? "s" : ""}
              {montant > 0 ? <span> · <b className="tabular-nums">{formateMontant(montant)}</b> TND{ht}{sans_prix ? <span className="discret">, {sansCompter(sans_prix)}</span> : null}</span> : null}
              {aPrecommander ? <span className="discret"> · {aPrecommander} épuisée{aPrecommander > 1 ? "s" : ""}</span> : null}
            </>
          )}
          {negatives ? <span className="rc-invalide"> · {negatives} quantité{negatives > 1 ? "s" : ""} négative{negatives > 1 ? "s" : ""} : on reçoit des pièces, en chiffres positifs</span> : null}
          {invalides - negatives ? <span className="rc-invalide"> · {invalides - negatives} quantité{invalides - negatives > 1 ? "s" : ""} illisible{invalides - negatives > 1 ? "s" : ""}</span> : null}
        </p>
        <button type="submit" className="btn btn-primaire" disabled={saisies.length === 0 || invalides > 0}>
          <Icone nom="calendrier" taille={16} /> {arrivage ? "Enregistrer les changements" : "Annoncer l'arrivage"}
        </button>
      </div>
    </form>
  );
}
