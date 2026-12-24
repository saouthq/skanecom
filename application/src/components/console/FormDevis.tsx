"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icone } from "./Icone";
import { Liste } from "@/components/console/Liste";
import { TotauxTva } from "@/components/TotauxTva";
import { CaseQuantite } from "./CaseQuantite";
import { ChoixReglement } from "./ChoixReglement";
import { RechercheArticle, Vignette, nomComplet, type Trouvee as Trouve } from "./RechercheArticle";
import type { Lecture } from "./ScanCode";
import { formateMontant } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { ventilation } from "@/lib/tva";
import { libelleTaux, tauxMarge } from "@/lib/gestion/achats";
import {
  fraisHabituels, manqueDe, margeDevis, motAttente, phraseStock, prixRemise, rappelManque,
  type CatalogueDevis, type LigneDevisGestion, type ProduitDevis, type TarifUnique, type VersionDevis,
} from "@/lib/gestion/devis";
import type { Reglement } from "@/lib/reglement";

/* ============================================================================
   COMPOSER ET CHIFFRER UN DEVIS — « Nouveau devis » et la fiche d'un devis en
   cours, le même formulaire. Une ligne par article : la quantité, ce qu'il
   vaut au catalogue et aux professionnels, et son prix, proposé d'emblée (le
   prix pro du client, sinon celui du catalogue). Une remise en % se pose sur
   toute la liste ; un prix arrondi le dit (57,000 − 2,5 % : 55,575 → 55,600).

   · Les totaux suivent la saisie : hors taxe, TVA par taux et TTC quand chaque
     article a son taux ; la marge hors taxe, à qui voit les prix d'achat.
   · Une ligne qui manque de stock se voit : combien, où est le reste, ce qui
     est attendu. L'envoi le rappelle sans l'empêcher.
   · « Enregistrer » garde un brouillon (le client ne voit rien) ; « Envoyer »
     le lui envoie. Chez lui, un devis se corrige en le renvoyant.
   · La personne aux appels prépare la liste ; la direction fixe les prix et
     envoie (la base revérifie).

   Un formulaire HTML : `l:<version>` la quantité, `prix:<version>` le prix.
   Envoyé en place (Retours.tsx), enregistré, il revient à l'état du serveur
   (onReset). Seuls les boutons l'envoient : Entrée ne fait rien partir.
   ========================================================================== */

type ModeFrais = "boutique" | "offerte" | "montant";
type Stock = { stock: number; lieux: LigneDevisGestion["lieux"]; attendu: LigneDevisGestion["attendu"] };
type Ligne = {
  id: string; nom: string; libelle: string | null; sku: string | null; image: string | null; quantite: number;
  /** Le prix tapé ; null : le prix proposé, qui suit le client choisi. */
  prix: string | null;
  catalogue: number; pro: number | null; achat: number | null; tva: number | null; minimum: number; enVente: boolean;
  stock: number;
};

const deDevis = (l: LigneDevisGestion): Ligne => ({
  id: l.variante_id, nom: l.produit_nom, libelle: l.variante_libelle, sku: l.sku, image: null, quantite: l.quantite,
  prix: l.prix_devis_millimes === null ? null : formateMontant(l.prix_devis_millimes),
  catalogue: l.prix_actuel_millimes, pro: l.prix_pro_millimes, achat: l.achat_millimes, tva: l.tva, minimum: l.quantite_min, enVente: l.en_vente, stock: l.stock,
});
type Trouvee = Trouve<VersionDevis, ProduitDevis>;
const deCatalogue = ({ produit: p, declinaison: v }: Trouvee): Ligne => ({
  id: v.id, nom: p.nom, libelle: v.libelle, sku: v.sku, image: v.image ?? p.image, quantite: Math.max(1, v.quantite_min), prix: null,
  catalogue: v.prix_millimes, pro: v.prix_pro_millimes, achat: v.achat_millimes, tva: p.tva, minimum: v.quantite_min, enVente: true, stock: v.stock,
});

export function FormDevis({
  action, base, lignes: initiales, catalogue: donne = null, entete, champs, pretClient = null,
  frais, tarif, tvaLivraison, prixPro, note, validite = 15, version, envoye, direction, marge: voitMarge, echeance, reglement, aujourdhui, lienTva,
}: {
  action: string;
  /** /gestion/<slug>/devis : le catalogue et le stock s'y demandent. */
  base: string;
  lignes: LigneDevisGestion[];
  /** « Nouveau devis » l'a déjà ; la fiche le charge quand on ajoute un article. */
  catalogue?: CatalogueDevis | null;
  /** Au-dessus de la liste, dans le même formulaire : le client. */
  entete?: ReactNode;
  champs?: ReactNode;
  /** Ce qui manque encore au client pour enregistrer (« le client ») ; null : rien. */
  pretClient?: string | null;
  frais: number | null;
  /** Le même partout : les frais habituels se comptent dans le total tout de suite. */
  tarif?: TarifUnique | null;
  tvaLivraison: number | null;
  /** Le prix pro est proposé d'office : le compte professionnel du client est ouvert. */
  prixPro: boolean;
  note: string | null;
  validite?: number;
  version: string | null;
  /** Déjà chez le client : on le renvoie, on ne garde pas de brouillon sous ses yeux. */
  envoye: boolean;
  direction: boolean;
  marge: boolean;
  /** Le client est professionnel et la boutique fait des échéances. */
  echeance: boolean;
  reglement: Reglement | null;
  aujourdhui: string;
  lienTva: string;
}) {
  const id = useId();
  const [lignes, setLignes] = useState<Ligne[]>(() => initiales.map(deDevis));
  const [infos, setInfos] = useState<Record<string, Stock>>(() => Object.fromEntries(initiales.map((l) => [l.variante_id, { stock: l.stock, lieux: l.lieux, attendu: l.attendu }])));
  const [catalogue, setCatalogue] = useState<CatalogueDevis | "charge" | "echec" | null>(donne);
  const [remise, setRemise] = useState("");
  const [arrondir, setArrondir] = useState(true);
  /** Le prix exact des lignes que la remise a arrondies. */
  const [exacts, setExacts] = useState<Record<string, number>>({});
  const modeDu = (): ModeFrais => (frais === null ? "boutique" : frais === 0 ? "offerte" : "montant");
  const [modeFrais, setModeFrais] = useState<ModeFrais>(modeDu);
  const [montantFrais, setMontantFrais] = useState(() => (frais ? formateMontant(frais) : ""));
  const [mot, setMot] = useState(note ?? "");
  const remetAZero = () => {
    setLignes(initiales.map(deDevis));
    setRemise("");
    setExacts({});
    setModeFrais(modeDu());
    setMontantFrais(frais ? formateMontant(frais) : "");
    setMot(note ?? "");
  };

  const propose = (l: Ligne) => (prixPro && l.pro ? Math.min(l.pro, l.catalogue) : l.catalogue);
  const texteDe = (l: Ligne) => l.prix ?? formateMontant(propose(l));
  const lus = lignes.map((l) => ({ l, m: l.prix === null ? propose(l) : millimes(l.prix) }));
  const illisibles = lus.filter(({ m }) => m === null || Number.isNaN(m)).length;
  // Une ligne à 0 TND ne part pas (revue de Luna, V3) : une faute de frappe offrait l'article. La base refuse aussi.
  const aZero = lus.filter(({ m }) => m === 0).length;
  const sousTotal = lus.reduce((s, { l, m }) => s + (m && !Number.isNaN(m) ? m * l.quantite : 0), 0);
  const auCatalogue = lignes.reduce((s, l) => s + l.catalogue * l.quantite, 0);
  const fraisLus = modeFrais === "montant" ? millimes(montantFrais) : modeFrais === "offerte" ? 0 : fraisHabituels(tarif, sousTotal);
  const fraisMontant = fraisLus && !Number.isNaN(fraisLus) ? fraisLus : 0;
  const total = sousTotal + fraisMontant;
  const chiffrees = lus.map(({ l, m }) => ({ prix: m && !Number.isNaN(m) ? m : 0, quantite: l.quantite, achat: l.achat, tva: l.tva }));
  const horsTaxe = lignes.length ? ventilation([
    ...chiffrees.map((l) => ({ ttc: l.prix * l.quantite, tva: l.tva })),
    ...(fraisMontant ? [{ ttc: fraisMontant, tva: tvaLivraison }] : []),
  ]) : null;
  const sansTaux = lignes.filter((l) => l.tva === null).length;
  const marge = voitMarge && lignes.length ? margeDevis(chiffrees) : null;
  const ecart = auCatalogue > 0 ? Math.round((1 - sousTotal / auCatalogue) * 1000) / 10 : 0;
  const arrondies = Object.keys(exacts).filter((v) => lignes.some((l) => l.id === v));
  const effetArrondi = lus.reduce((s, { l, m }) => s + (exacts[l.id] !== undefined && m ? (m - exacts[l.id]) * l.quantite : 0), 0);
  const manques = lignes.map((l) => ({ quantite: l.quantite, stock: infos[l.id]?.stock ?? l.stock }));
  const rappel = rappelManque(manques);

  // Une ligne ajoutée qui manque de stock : où sont les pièces, ce qui est attendu.
  const aDemander = lignes.filter((l) => !infos[l.id] && manqueDe(l) > 0).map((l) => l.id).join(",");
  useEffect(() => {
    if (!aDemander) return;
    const arret = new AbortController();
    fetch(`${base}/stock?v=${aDemander}`, { signal: arret.signal, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, Stock>>) : {}))
      .then((d) => setInfos((avant) => ({ ...avant, ...d })))
      .catch(() => {});
    return () => arret.abort();
  }, [aDemander, base]);

  const charge = () => {
    setCatalogue("charge");
    fetch(`${base}/catalogue`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<CatalogueDevis>) : Promise.reject(new Error(String(r.status)))))
      .then(setCatalogue)
      .catch(() => setCatalogue("echec"));
  };

  const ajoute = (t: Trouvee) => setLignes((avant) => {
    const deja = avant.find((l) => l.id === t.declinaison.id);
    return deja ? avant.map((l) => (l === deja ? { ...l, quantite: Math.min(999, l.quantite + 1) } : l)) : [...avant, deCatalogue(t)];
  });
  // Lectures successives : la quantité se compte sans attendre le rendu.
  const comptes = useRef(new Map<string, number>());
  useEffect(() => { comptes.current = new Map(lignes.map((l) => [l.id, l.quantite])); }, [lignes]);
  const scanne = (t: Trouvee): Lecture => {
    const n = (comptes.current.get(t.declinaison.id) ?? Math.max(1, t.declinaison.quantite_min) - 1) + 1;
    comptes.current.set(t.declinaison.id, n);
    ajoute(t);
    return { ok: true, texte: `${nomComplet(t)} : ${n} dans le devis` };
  };
  const change = (ligne: string, n: Partial<Ligne>) => setLignes((avant) => avant.map((l) => (l.id === ligne ? { ...l, ...n } : l)));
  const quantite = (l: Ligne, q: number) => change(l.id, { quantite: Math.min(999, Math.max(1, q)) });
  const oublieExact = (ligne: string) => setExacts((avant) => Object.fromEntries(Object.entries(avant).filter(([v]) => v !== ligne)));

  const appliqueRemise = () => {
    const r = Number(remise.replace(",", "."));
    if (!remise.trim() || !Number.isFinite(r) || r < 0 || r >= 100) return;
    // Sur le prix proposé : le prix pro s'il y en a un (revue de Luna) — une « remise » sur le
    // catalogue faisait payer un professionnel plus cher que son prix.
    const nouveaux: Record<string, number> = {};
    setLignes(lignes.map((l) => {
      const { prix, exact } = prixRemise(propose(l), r, arrondir);
      if (exact !== null) nouveaux[l.id] = exact;
      return { ...l, prix: formateMontant(prix) };
    }));
    setExacts(nouveaux);
  };
  const avecPro = prixPro && lignes.some((l) => l.pro);
  const vide = lignes.length === 0;
  const manqueFrais = modeFrais === "montant" && (fraisLus === null || Number.isNaN(fraisLus));
  const bloque = vide || Boolean(pretClient) || illisibles > 0 || manqueFrais;

  return (
    <form method="post" action={action} className="dv-form" onReset={remetAZero}
          onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <input type="hidden" name="action" value="chiffrer" />
      {version ? <input type="hidden" name="version" value={version} /> : null}
      {champs}
      {entete}

      <section className="dv-liste-articles" aria-label="Les articles">
        <div className="dv-ajout">
          {entete ? <h2>Sa liste</h2> : null}
          {catalogue && typeof catalogue === "object" ? (
            catalogue.produits.length ? (
              <RechercheArticle id={`${id}-recherche`} base={base} produits={catalogue.produits} epuisees ajoute={ajoute} scanne={scanne} />
            ) : <p className="discret">Aucun produit n&apos;est en vente : publiez-en un au catalogue d&apos;abord.</p>
          ) : (
            <button type="button" className="btn btn-second btn-petit" onClick={charge} disabled={catalogue === "charge"}>
              <Icone nom="plus" taille={14} /> {catalogue === "charge" ? "Chargement du catalogue…" : catalogue === "echec" ? "Réessayer d'ouvrir le catalogue" : "Ajouter un article"}
            </button>
          )}
        </div>

        {vide ? (
          <p className="dv-vide discret">Cherchez un article : ↓ ↑ pour choisir, Entrée pour l&apos;ajouter. Une version épuisée se chiffre aussi : le devis dira ce qui manque.</p>
        ) : null}
        {!vide && direction ? (
          <div className="dv-remise">
            <label htmlFor="dv-remise">Remise sur toute la liste</label>
            <span className="dv-remise-champ">
              <input id="dv-remise" className="entree tabular-nums" inputMode="decimal" value={remise} placeholder="0"
                     onChange={(e) => setRemise(e.target.value.replace(/[^\d,.]/g, "").slice(0, 5))}
                     onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); appliqueRemise(); } }} />
              <span aria-hidden="true">%</span>
            </span>
            <button type="button" className="btn btn-second btn-petit" onClick={appliqueRemise}>Appliquer à toutes les lignes</button>
            <label className="opt dv-arrondir"><input type="checkbox" checked={arrondir} onChange={(e) => setArrondir(e.target.checked)} /> Arrondir les prix à 0,100 TND</label>
            <p className="aide dv-remise-aide">
              {arrondies.length
                ? `${arrondies.length > 1 ? `${arrondies.length} prix arrondis` : "Un prix arrondi"} : ${effetArrondi >= 0 ? "+" : "−"}${formateMontant(Math.abs(effetArrondi))} TND sur le devis.`
                : avecPro ? "Elle part du prix pro pour les articles qui en ont un, du prix du catalogue pour les autres." : "Elle part du prix du catalogue."}
            </p>
          </div>
        ) : null}

        <ul className="dv-lignes" role="list">
          {lus.map(({ l, m }) => {
            const invalide = m === null || Number.isNaN(m) || m === 0;
            const info = infos[l.id] ?? { stock: l.stock, lieux: null, attendu: [] };
            const manque = manqueDe({ quantite: l.quantite, stock: info.stock });
            const nom = `${l.nom}${l.libelle ? `, ${l.libelle}` : ""}`;
            const attente = manque ? motAttente({ quantite: l.quantite, nom, ...info }) : null;
            return (
              <li key={l.id} className="dv-ligne" data-invalide={invalide ? "" : undefined} data-manque={manque ? "" : undefined}>
                <span className="dv-ligne-quoi">
                  {entete ? <Vignette image={l.image} /> : null}
                  <span className="dv-ligne-nom">
                    <b>{l.nom}</b>
                    <span className="discret">{[l.libelle, l.sku].filter(Boolean).join(" · ")}</span>
                    <span className="dv-ligne-faits">
                      <span className="discret">Catalogue {formateMontant(l.catalogue)}</span>
                      {l.pro ? <span className="dv-pro">Pro {formateMontant(l.pro)}</span> : null}
                      {!manque ? <span className="discret">{info.stock} en stock</span> : null}
                      {voitMarge && l.achat !== null && !invalide ? <span className="discret">Marge {libelleTaux(tauxMarge(margeDevis([{ prix: m!, quantite: 1, achat: l.achat, tva: l.tva }]).base, l.achat))}</span> : null}
                      {!l.enVente ? <span className="ui-etat">Hors vente</span> : null}
                      {l.quantite < l.minimum ? <span className="dv-manque">Vendu par {l.minimum} au moins</span> : null}
                    </span>
                  </span>
                </span>
                <span className="sc-quantite dv-ligne-quantite">
                  <button type="button" className="btn-icone" onClick={() => quantite(l, l.quantite - 1)} disabled={l.quantite <= 1} aria-label={`Une de moins : ${nom}`}><Icone nom="moins" taille={14} /></button>
                  <CaseQuantite name={`l:${l.id}`} className="entree tabular-nums" valeur={l.quantite} max={999} aria-label={`Quantité : ${nom}`}
                                onQuantite={(q) => quantite(l, q)} />
                  <button type="button" className="btn-icone" onClick={() => quantite(l, l.quantite + 1)} aria-label={`Une de plus : ${nom}`}><Icone nom="plus" taille={14} /></button>
                </span>
                <span className="champ dv-ligne-prix">
                  <label htmlFor={`${id}-p-${l.id}`}>Prix unitaire <span className="facultatif">TND TTC</span></label>
                  <input id={`${id}-p-${l.id}`} name={`prix:${l.id}`} className="tabular-nums" inputMode="decimal" required value={texteDe(l)} readOnly={!direction}
                         aria-invalid={invalide ? true : undefined}
                         onChange={(e) => { change(l.id, { prix: e.target.value }); oublieExact(l.id); }} />
                  {exacts[l.id] !== undefined ? <span className="aide dv-arrondi">{formateMontant(exacts[l.id])} arrondi à {texteDe(l)}</span> : null}
                </span>
                <span className="dv-ligne-total tabular-nums">{invalide ? "—" : `${formateMontant((m ?? 0) * l.quantite)} TND`}</span>
                <button type="button" className="btn-icone dv-retirer" onClick={() => setLignes((avant) => avant.filter((x) => x.id !== l.id))} aria-label={`Retirer ${nom}`}><Icone nom="corbeille" taille={15} /></button>
                {manque ? (
                  <p className="dv-ligne-manque">
                    <Icone nom="alerte" taille={15} />
                    <span>
                      <b>Il manque {manque} pièce{manque > 1 ? "s" : ""}.</b> {phraseStock({ quantite: l.quantite, ...info })}
                      {attente && direction && !mot.includes(attente) ? (
                        <button type="button" className="btn-lien" onClick={() => setMot((avant) => `${avant.trim()}${avant.trim() ? "\n" : ""}${attente}`)}>Le dire au client</button>
                      ) : null}
                    </span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="dv-bas">
        {direction ? (
          <fieldset className="dv-frais">
            <legend>Transport</legend>
            <label className="opt"><input type="radio" name="frais_mode" value="boutique" checked={modeFrais === "boutique"} onChange={() => setModeFrais("boutique")} /> Frais habituels de la boutique</label>
            <label className="opt"><input type="radio" name="frais_mode" value="offerte" checked={modeFrais === "offerte"} onChange={() => setModeFrais("offerte")} /> Offert</label>
            <label className="opt dv-frais-montant">
              <input type="radio" name="frais_mode" value="montant" checked={modeFrais === "montant"} onChange={() => setModeFrais("montant")} /> Montant
              <input name="frais" className="entree tabular-nums" inputMode="decimal" value={montantFrais} placeholder="15,000" aria-label="Transport du devis, en dinars"
                     aria-invalid={manqueFrais || undefined}
                     onFocus={() => setModeFrais("montant")} onChange={(e) => setMontantFrais(e.target.value)} />
            </label>
          </fieldset>
        ) : null}
        {direction ? (
          <div className="champ dv-validite">
            <label htmlFor="dv-validite">Valable</label>
            <Liste id="dv-validite" name="validite" defaultValue={String(validite)}>
              {[...new Set([7, 15, 30, 60, validite])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} jours</option>)}
            </Liste>
          </div>
        ) : null}
        <div className="champ dv-note">
          <label htmlFor="dv-note">Le mot au client <span className="facultatif">facultatif, il le lira avec les prix</span></label>
          <textarea id="dv-note" name="note" rows={3} maxLength={1000} value={mot} onChange={(e) => setMot(e.target.value)}
                    placeholder="Ex. Prix valables pour la quantité ; livraison sur le chantier le mardi." />
        </div>
        {direction && echeance ? (
          <fieldset className="dv-reglement">
            <legend>Règlement</legend>
            <ChoixReglement key={JSON.stringify(reglement)} initial={reglement} aujourdhui={aujourdhui} />
          </fieldset>
        ) : null}
      </div>

      {!vide && sansTaux && direction ? (
        <p className="dv-sans-taux"><Icone nom="ampoule" taille={15} /> <span>Le hors taxe et la TVA ne se calculent pas : {sansTaux > 1 ? `${sansTaux} articles n'ont` : "un article n'a"} pas de taux. <Link href={lienTva}>Indiquez votre TVA</Link></span></p>
      ) : null}

      <div className="dv-barre">
        <dl className="dv-totaux" aria-live="polite">
          <div><dt>Articles</dt><dd className="tabular-nums">{formateMontant(sousTotal)} TND</dd></div>
          <div><dt>Transport</dt><dd>{fraisLus === null ? (modeFrais === "montant" ? "à écrire" : "selon la zone") : fraisLus === 0 ? "offert" : Number.isNaN(fraisLus) ? "illisible" : `${formateMontant(fraisLus)} TND`}</dd></div>
          {horsTaxe ? <TotauxTva v={horsTaxe} /> : null}
          <div className="dv-total"><dt>Total{horsTaxe ? " TTC" : ""}</dt><dd className="tabular-nums">{formateMontant(total)} TND</dd></div>
          {marge && marge.sansAchat < marge.lignes ? (
            <div className="dv-marge" data-perte={marge.marge < 0 ? "" : undefined}>
              <dt>Marge {marge.sansTva ? "sur prix TTC" : "hors taxe"}{marge.sansAchat ? ` (${marge.sansAchat} sans prix d'achat)` : ""}</dt>
              <dd className="tabular-nums">{formateMontant(marge.marge)} TND · {libelleTaux(tauxMarge(marge.base, marge.cout))}</dd>
            </div>
          ) : null}
          {auCatalogue > 0 && ecart !== 0 && !illisibles ? (
            <div className="dv-ecart" data-hausse={ecart < 0 ? "" : undefined}>
              <dt>Au catalogue</dt>
              <dd>{ecart > 0 ? `−${String(ecart).replace(".", ",")} %` : `+${String(-ecart).replace(".", ",")} %`}</dd>
            </div>
          ) : null}
        </dl>
        {rappel && !bloque ? <p className="dv-rappel" role="status"><Icone nom="alerte" taille={15} /> <span>{rappel}</span></p> : null}
        <span className="dv-gestes">
          {pretClient || vide ? <span className="dv-reste">Il manque {[pretClient, vide ? "un article au moins" : null].filter(Boolean).join(" et ")}.</span> : null}
          {envoye ? null : <button type="submit" name="envoyer" value="0" className="btn btn-second" disabled={bloque}>{direction ? "Enregistrer le brouillon" : "Enregistrer pour la direction"}</button>}
          {illisibles ? <span className="dv-zero" role="status"><Icone nom="alerte" taille={14} /> {illisibles > 1 ? `${illisibles} prix ne se lisent pas` : "Un prix ne se lit pas"} : écrivez par exemple 28,500.</span> : null}
          {aZero ? <span className="dv-zero" role="status"><Icone nom="alerte" taille={14} /> {aZero > 1 ? `${aZero} lignes sont` : "Une ligne est"} à 0 TND : donnez-lui un prix avant d&apos;envoyer.</span> : null}
          {direction ? (
            <button type="submit" name="envoyer" value="1" className="btn btn-primaire" disabled={bloque || aZero > 0}>
              <Icone nom="message" taille={16} /> {envoye ? "Renvoyer le devis" : "Envoyer le devis"}
            </button>
          ) : null}
        </span>
      </div>
    </form>
  );
}
