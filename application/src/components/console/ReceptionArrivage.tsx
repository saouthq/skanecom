"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { Icone } from "./Icone";
import { adresseDesCodes, useArticleDuCode } from "./CodesBarres";
import { Liste } from "./Liste";
import { QuestionPrix } from "./QuestionPrix";
import { chiffresLatins } from "@/lib/chiffres";
import { millimes } from "@/lib/console/import";
import type { LigneArrivage } from "@/lib/gestion/arrivages";
import { prixSurprenants, sommeRecue } from "@/lib/gestion/achats";
import { enNombre } from "@/lib/gestion/mots";
import { QUANTITE, saisieQuantite } from "@/lib/gestion/quantite";
import { motsCherches, seLit } from "@/lib/gestion/recherche-articles";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   RÉCEPTIONNER UN ARRIVAGE ANNONCÉ — le bon du fournisseur à la main : ce
   qu'il a vraiment livré, et à quel prix. Deux façons de pointer, parce que
   deux livraisons ne se ressemblent pas : tout est là et on corrige ce qui
   manque ; ou presque rien n'est là, et on coche les deux articles reçus au
   lieu de taper trente-trois zéros (alpha, Nadia N111).

   Le prix d'achat se corrige à côté de la quantité (Mourad N092) : le prix
   moyen et la marge suivent (private.recoit_au_prix). Il ne se montre qu'à
   ceux qui voient les prix d'achat ; la préparation ne voit que les pièces.

   Un formulaire ordinaire : sans JavaScript, les quantités annoncées sont
   là, on les corrige et on envoie.
   ========================================================================== */

/** Au-delà, un champ pour aller droit à une ligne du bon. */
const LONGUE = 12;

export function ReceptionArrivage({ action, arrivageId, lignes, lieux, reliquat, achats }: {
  action: string; arrivageId: string; lignes: LigneArrivage[];
  /** Plusieurs lieux de stock : où entrent les pièces (celui qui reçoit les arrivages, d'abord). */
  lieux: { id: string; nom: string; recoit_les_arrivages: boolean }[];
  /** Le suivi des achats est allumé : ce qui manque reste attendu dans un nouvel arrivage. */
  reliquat: boolean;
  /** Les prix d'achat (propriétaire, administrateur) : ceux de l'arrivage, sinon ceux qu'on connaît. */
  achats?: { prix: Record<string, number>; couts: Record<string, number | null>; ventes: Record<string, number>; sans_tva: boolean };
}) {
  const annoncees = () => Object.fromEntries(lignes.map((l) => [l.variante_id, String(l.quantite)]));
  const [recues, setRecues] = useState<Record<string, string>>(annoncees);
  const [prix, setPrix] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(achats?.prix ?? {}).map(([k, m]) => [k, formateMontant(m)])));
  const [coche, setCoche] = useState(false);
  const [filtre, setFiltre] = useState("");

  const references = useMemo(() => new Map(lignes.map((l) => [l.sku.toUpperCase(), l.variante_id] as const)), [lignes]);
  const articleDuCode = useArticleDuCode(adresseDesCodes(action), references);
  const mots = motsCherches(filtre);
  const duCode = filtre.trim() ? articleDuCode(filtre) : null;
  const montree = (l: LigneArrivage) => mots.length === 0 || l.variante_id === duCode || seLit(mots, l.produit, l.libelle, l.sku);

  const pose = (id: string, q: string) => setRecues((a) => ({ ...a, [id]: q }));
  const recue = (id: string) => (QUANTITE.test(recues[id] ?? "") ? Number(recues[id]) : 0);
  const prixDe = (id: string) => { const m = millimes(prix[id] ?? ""); return m === null || Number.isNaN(m) ? null : m; };
  const illisibles = Object.values(recues).filter((q) => q !== "" && !QUANTITE.test(q)).length;
  const prixIllisibles = Object.values(prix).filter((p) => Number.isNaN(millimes(p) ?? 0)).length;
  const s = sommeRecue(lignes.map((l) => ({ annoncee: l.quantite, recue: recue(l.variante_id), prix: prixDe(l.variante_id), connu: achats?.couts[l.variante_id] ?? null })));
  const ht = achats?.sans_tva ? "" : " HT";
  const pl = (n: number, un: string, plusieurs: string) => `${enNombre(n)} ${n > 1 ? plusieurs : un}`;

  // Une virgule oubliée passait sans un mot (alpha, Mourad N100) : la question se pose avant d'enregistrer.
  const surprenants = achats ? prixSurprenants(lignes.filter((l) => recue(l.variante_id) > 0).map((l) => ({
    nom: `${l.produit}${l.libelle ? `, ${l.libelle}` : ""}`, prix: prixDe(l.variante_id), connu: achats.couts[l.variante_id], vente: achats.ventes[l.variante_id],
  }))) : [];

  // Entrée : la case suivante du bon, jamais l'envoi d'un bon à moitié pointé.
  const suivante = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const champs = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>(".ar-prix, .rc-quantite") ?? [])].filter((c) => c.offsetParent !== null);
    champs[champs.indexOf(e.currentTarget) + 1]?.focus();
  };

  return (
    <form method="post" action={action} className="ar-recevoir" data-prix={achats ? "" : undefined}>
      <input type="hidden" name="geste" value="recevoir" />
      <input type="hidden" name="arrivage_id" value={arrivageId} />
      {achats ? <input type="hidden" name="achats" value="1" /> : null}
      <p className="aide">
        Pointez le bon du fournisseur{achats ? ` : ce qu'il a livré, et à quel prix. Le prix d'achat moyen et la marge suivent` : ""}.{lignes.some((l) => l.precommandees > 0) ? " Les précommandes sont servies d'abord." : ""}
      </p>
      <div className="es-etats ar-pointer" role="group" aria-label="Comment pointer">
        <button type="button" className="es-etat" aria-current={coche ? undefined : "true"} onClick={() => { setCoche(false); setRecues(annoncees()); }}>Tout est là, je corrige</button>
        <button type="button" className="es-etat" aria-current={coche ? "true" : undefined} onClick={() => { setCoche(true); setRecues({}); }}>Rien reçu, je coche ce qui est là</button>
      </div>
      {lignes.length > LONGUE ? (
        <span className="bo-recherche-champ">
          <Icone nom="recherche" />
          <input type="search" className="entree" value={filtre} onChange={(e) => setFiltre(e.target.value)} autoComplete="off"
                 onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                 placeholder="Aller à : nom, référence ou code-barres" aria-label="Chercher une ligne de l'arrivage" />
        </span>
      ) : null}
      {achats ? (
        <p className="ar-entetes discret" aria-hidden="true"><span>Article</span><span>Prix d&apos;achat{ht}</span><span>Reçu</span></p>
      ) : null}
      <ul className="rc-lignes" role="list">
        {lignes.map((l) => {
          const id = `r-${arrivageId}-${l.variante_id}`;
          const q = recues[l.variante_id] ?? "";
          const nom = `${l.produit}${l.libelle ? `, ${l.libelle}` : ""}`;
          const connu = achats?.couts[l.variante_id];
          return (
            <li key={l.variante_id} className="rc-ligne" hidden={!montree(l)} data-saisie={recue(l.variante_id) > 0 ? "" : undefined}
                data-invalide={q && !QUANTITE.test(q) ? "" : undefined}>
              <input type="checkbox" className="ar-coche" checked={recue(l.variante_id) > 0} aria-label={`Reçu : ${nom}`}
                     onChange={(e) => pose(l.variante_id, e.target.checked ? String(l.quantite) : "")} />
              <label htmlFor={id} className="rc-quoi">
                <b>{l.produit}</b>
                <span className="discret tabular-nums">{[l.libelle, l.sku].filter(Boolean).join(" · ")}</span>
              </label>
              <span className="rc-stock tabular-nums">
                {pl(l.quantite, "annoncée", "annoncées")}
                {l.precommandees > 0 ? <span className="ar-pre"> · {enNombre(l.precommandees)} à servir</span> : null}
              </span>
              {achats ? (
                <input name={`p:${l.variante_id}`} className="entree ar-prix tabular-nums" inputMode="decimal" autoComplete="off"
                       value={prix[l.variante_id] ?? ""} placeholder={connu ? formateMontant(connu) : "Prix"}
                       onChange={(e) => setPrix((a) => ({ ...a, [l.variante_id]: chiffresLatins(e.target.value).replace(/\s/g, "") }))}
                       aria-invalid={Number.isNaN(millimes(prix[l.variante_id] ?? "") ?? 0) || undefined}
                       aria-label={`Prix d'achat unitaire${ht}, TND : ${nom}`} onKeyDown={suivante} />
              ) : null}
              <input id={id} name={`q:${l.variante_id}`} className="entree rc-quantite tabular-nums" inputMode="numeric" autoComplete="off"
                     placeholder="0" value={q} onChange={(e) => pose(l.variante_id, saisieQuantite(e.target.value))} onKeyDown={suivante}
                     aria-label={`Quantité reçue : ${nom}`} />
            </li>
          );
        })}
      </ul>
      {filtre && !lignes.some(montree) ? <p className="discret rc-rien">Rien de tel dans cet arrivage.</p> : null}
      {lieux.length > 1 ? (
        <label className="champ ar-lieu">
          <span>Les pièces entrent dans</span>
          <Liste name="lieu" className="entree rc-lieu" defaultValue={lieux.find((l) => l.recoit_les_arrivages)?.id ?? lieux[0].id}>
            {lieux.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
          </Liste>
        </label>
      ) : null}
      <p className="rc-total ar-total" aria-live="polite">
        {s.pieces === 0 ? "Rien de pointé : cochez ce qui est arrivé." : (
          <>
            <b className="tabular-nums">{enNombre(s.pieces)}</b> {s.pieces > 1 ? "pièces reçues" : "pièce reçue"}
            {s.manque ? <> · {pl(s.manque, "manque", "manquent")}{reliquat ? ` : un reliquat ${s.manque > 1 ? "les" : "l'"}attendra` : ", l'arrivage se ferme sans"}</> : null}
            {achats && s.montant ? <> · <b className="tabular-nums">{formateMontant(s.montant)}</b> TND{ht}</> : null}
          </>
        )}
        {achats && s.sans_prix ? <span className="ar-sans-prix"> {s.sans_prix > 1 ? `${enNombre(s.sans_prix)} articles reçus sont` : "Un article reçu est"} sans prix d&apos;achat : {s.sans_prix > 1 ? "leur" : "sa"} marge reste inconnue.</span> : null}
        {illisibles ? <span className="rc-invalide"> {pl(illisibles, "quantité illisible", "quantités illisibles")} : un nombre entier de pièces.</span> : null}
        {prixIllisibles ? <span className="rc-invalide"> {pl(prixIllisibles, "prix illisible", "prix illisibles")} : écrivez par exemple 12,500.</span> : null}
      </p>
      <QuestionPrix id={`r-${arrivageId}`} surprenants={surprenants} ht={ht} disabled={s.pieces === 0 || illisibles + prixIllisibles > 0}>
        <Icone nom="colis" taille={15} /> Enregistrer la réception
      </QuestionPrix>
    </form>
  );
}
