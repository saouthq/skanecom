"use client";

import { useDeferredValue, useId, useMemo, useState, type KeyboardEvent } from "react";
import Image from "@/components/ImageFichier";
import { urlFichier } from "@/lib/photos";
import { Icone } from "./Icone";
import { articleDuCode } from "./CodesBarres";
import { phraseCodeLu } from "@/lib/gestion/inventaire";
import { ScanCode, type Lecture } from "./ScanCode";
import { PAS_DE_LISTE, Suite } from "./Suite";
import { Liste } from "@/components/console/Liste";
import { MOT_ENTIER, QUANTITE, quantiteIllisible, saisieQuantite } from "@/lib/gestion/quantite";
import { motsCherches, seLit } from "@/lib/gestion/recherche-articles";

/* ============================================================================
   LE TRANSFERT EN SÉRIE (Stock › Lieux › Transférer des pièces) — réassortir
   le magasin depuis le dépôt en un envoi : la liste de ce que le lieu de
   départ contient, une case par déclinaison (les tailles d'un modèle côte à
   côte), la quantité qui part. On cherche, on scanne (chaque lecture ajoute
   une pièce), « Tout » prend tout ce que le lieu a d'un modèle. Le stock à
   vendre ne bouge pas : seules les pièces changent de lieu.

   Un formulaire ordinaire (q:<variante> = quantité) ; la base revérifie
   tout, et refuse le lot entier si un lieu n'a pas assez d'une pièce.
   ========================================================================== */

type Ligne = {
  variante_id: string; nom: string; libelle: string | null; sku: string | null;
  /** Ce que le lieu de départ en contient, à vendre. */
  stock: number;
  photo: string | null; produit_id: string;
};
type Groupe = { debut: number; lignes: Ligne[] };

export function SaisieTransfert({ action, lignes, de, vers, autres, codes = {}, fiches }: {
  action: string; lignes: Ligne[];
  /** L'adresse des fiches du catalogue : « …/produits ». */
  fiches: string;
  de: { id: string; nom: string };
  /** Le lieu d'arrivée proposé d'abord, et les autres lieux possibles. */
  vers: string; autres: { id: string; nom: string }[];
  codes?: Record<string, string>;
}) {
  const id = useId();
  const [quantites, setQuantites] = useState<Record<string, string>>({});
  const [filtre, setFiltre] = useState("");
  const [lu, setLu] = useState<string | null>(null);

  // (la frappe d'abord, le tri de la liste juste après)
  const cherche = useDeferredValue(filtre.trim());
  const groupes = useMemo(() => {
    const g: Groupe[] = [];
    lignes.forEach((l, i) => {
      const dernier = g[g.length - 1];
      if (dernier && dernier.lignes[0].produit_id === l.produit_id) dernier.lignes.push(l);
      else g.push({ debut: i, lignes: [l] });
    });
    return g;
  }, [lignes]);
  const trouves = useMemo(() => {
    const mots = motsCherches(cherche);
    return groupes.filter((g) => g.lignes.some((l) => seLit(mots, l.nom, l.sku, l.libelle, codes[l.variante_id])));
  }, [groupes, cherche, codes]);
  // Soixante articles à la fois ; la dernière pièce scannée passe en tête, où qu'elle soit dans la liste.
  const [montre, setMontre] = useState(PAS_DE_LISTE);
  const [scannee, setScannee] = useState<string | null>(null);
  const enTete = scannee ? groupes.find((g) => g.lignes.some((l) => l.variante_id === scannee)) : undefined;
  const visibles = [...(enTete ? [enTete] : []), ...trouves.filter((g) => g !== enTete).slice(0, montre)];
  const montrees = new Set(visibles.flatMap((g) => g.lignes.map((l) => l.variante_id)));
  const parCode = useMemo(() => {
    const m = new Map<string, Ligne>();
    lignes.forEach((l) => { if (l.sku) m.set(l.sku.toUpperCase(), l); });
    lignes.forEach((l) => { const c = codes[l.variante_id]; if (c) m.set(c.toUpperCase(), l); });
    return m;
  }, [lignes, codes]);

  const pose = (l: Ligne, brut: string) => setQuantites((q) => ({ ...q, [l.variante_id]: saisieQuantite(brut) }));
  // Chaque lecture ajoute une pièce, jamais plus que le lieu n'en contient.
  const scanne = (code: string): Lecture => {
    const l = parCode.get(code.toUpperCase());
    if (!l) {
      const texte = `« ${code} » : rien de tel dans « ${de.nom} ».`;
      const suite = articleDuCode(fiches, code).then((a) => { const t = phraseCodeLu(code, a && { ...a, rayon: null }, `rien de tel dans « ${de.nom} »`); setLu(t); return t; });
      setLu(texte);
      return { ok: false, texte, suite };
    }
    const deja = QUANTITE.test(quantites[l.variante_id] ?? "") ? Number(quantites[l.variante_id]) : 0;
    if (deja >= l.stock) {
      const texte = `${l.nom}${l.libelle ? ` · ${l.libelle}` : ""} : « ${de.nom} » n'en a que ${l.stock}.`;
      setLu(texte);
      return { ok: false, texte };
    }
    pose(l, String(deja + 1));
    setScannee(l.variante_id);
    const texte = `${l.nom}${l.libelle ? ` · ${l.libelle}` : ""} : ${deja + 1} à transférer`;
    setLu(texte);
    return { ok: true, texte };
  };

  const saisies = lignes.filter((l) => QUANTITE.test(quantites[l.variante_id] ?? "") && Number(quantites[l.variante_id]) > 0);
  const pieces = saisies.reduce((n, l) => n + Number(quantites[l.variante_id]), 0);
  const trop = saisies.filter((l) => Number(quantites[l.variante_id]) > l.stock);
  const faux = lignes.filter((l) => quantiteIllisible(quantites[l.variante_id])).length;
  const suivant = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    // Entrée passe à la case suivante ; elle n'envoie jamais un transfert à moitié saisi.
    e.preventDefault();
    const cases = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>("input.tr-quantite") ?? [])];
    const prochain = cases[cases.indexOf(e.currentTarget) + 1];
    if (prochain) { prochain.focus(); prochain.select(); }
  };

  const champ = (l: Ligne, i: number) => {
    const v = quantites[l.variante_id] ?? "";
    const excede = QUANTITE.test(v) && Number(v) > l.stock;
    return (
      <input id={`${id}-${i}`} name={`q:${l.variante_id}`} className="tr-quantite" inputMode="numeric" pattern="[0-9]*" title={quantiteIllisible(v) ? MOT_ENTIER : undefined} autoComplete="off"
             aria-label={`À transférer : ${l.nom}${l.libelle ? ` ${l.libelle}` : ""} (${l.stock} dans ${de.nom})`} aria-invalid={excede || quantiteIllisible(v) || undefined}
             placeholder="0" value={v} onChange={(e) => pose(l, e.target.value)} onKeyDown={suivant} />
    );
  };

  return (
    <form method="post" action={action} className="carte ss-form inv-form tr-form">
      <input type="hidden" name="de" value={de.id} />
      <div className="inv-scan tr-outils">
        <label className="tr-cherche">
          <span className="sr-only">Chercher un article dans {de.nom}</span>
          <Icone nom="recherche" taille={15} />
          <input type="search" value={filtre} onChange={(e) => { setFiltre(e.target.value); setMontre(PAS_DE_LISTE); setScannee(null); }} placeholder="Chercher : nom, référence ou code-barres" autoComplete="off"
                 onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        </label>
        <ScanCode onCode={scanne} continu libelle="Scanner les pièces" />
        {lu ? <p className="rc-lu" role="status">{lu}</p> : null}
      </div>
      {visibles.length === 0 ? (
        <p className="discret tr-rien">Rien ne correspond à « {filtre.trim()} » dans « {de.nom} ».</p>
      ) : (
        <ol className="ss-liste">
          {visibles.map((g) => {
            const t = g.lignes[0];
            const total = g.lignes.reduce((n, l) => n + l.stock, 0);
            const tout = g.lignes.every((l) => (quantites[l.variante_id] ?? "") === String(l.stock));
            return (
              <li key={t.variante_id} className="inv-groupe">
                <div className="inv-groupe-tete tr-tete">
                  <span className="ss-vignette" aria-hidden="true">{t.photo ? <Image src={urlFichier(t.photo)} alt="" width={44} height={44} /> : null}</span>
                  <span className="ss-produit">
                    <a href={`${fiches}/${t.produit_id}`} target="_blank" rel="noopener"><span className="ss-nom">{t.nom}</span></a>
                    <span className="discret tabular-nums">{total} pièce{total > 1 ? "s" : ""} dans « {de.nom} »</span>
                  </span>
                  <button type="button" className="btn btn-second btn-petit" aria-pressed={tout}
                          onClick={() => setQuantites((q) => ({ ...q, ...Object.fromEntries(g.lignes.map((l) => [l.variante_id, tout ? "" : String(l.stock)])) }))}>
                    {tout ? "Rien" : "Tout"}
                  </button>
                </div>
                <ul className="inv-cases" role="list">
                  {g.lignes.map((l, k) => {
                    const v = quantites[l.variante_id] ?? "";
                    const reste = QUANTITE.test(v) ? l.stock - Number(v) : null;
                    return (
                      <li key={l.variante_id} className="inv-ligne inv-case tr-case" title={l.sku ?? undefined}>
                        <b className="ss-decl inv-taille">{l.libelle ?? "Unique"}</b>
                        <span className="inv-attendu tabular-nums"><span className="discret">ici</span> <b>{l.stock}</b></span>
                        <span className="inv-compte">
                          {champ(l, g.debut + k)}
                          <span className="inv-ecart tabular-nums" data-sens={reste === null || Number(v) === 0 ? undefined : reste < 0 ? "moins" : "nul"} aria-live="polite">
                            {reste === null || Number(v) === 0 ? "" : reste < 0 ? `${l.stock} max` : `reste ${reste}`}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
      <Suite reste={trouves.length - (visibles.length - (enTete && !trouves.includes(enTete) ? 1 : 0))} quoi={["article", "articles"]} onSuite={() => setMontre((n) => n + PAS_DE_LISTE)} />
      {/* Saisi puis caché par la recherche, ou plus bas dans la liste : ça part quand même. */}
      {saisies.filter((l) => !montrees.has(l.variante_id)).map((l) => (
        <input key={l.variante_id} type="hidden" name={`q:${l.variante_id}`} value={quantites[l.variante_id]} />
      ))}
      <div className="champ tr-note">
        <label htmlFor={`${id}-note`}>Note <span className="facultatif">(facultatif)</span></label>
        <input id={`${id}-note`} name="note" maxLength={120} placeholder="Réassort du samedi, réserve d'hiver…" />
      </div>
      <div className="ss-bas tr-bas">
        <label className="champ tr-vers">
          <span>De « {de.nom} » vers</span>
          <Liste name="vers" defaultValue={vers}>
            {autres.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
          </Liste>
        </label>
        <p className="discret" aria-live="polite">
          {faux
            ? `${faux} case${faux > 1 ? "s" : ""} à corriger : un nombre entier de pièces.`
            : trop.length
            ? `${trop.length} quantité${trop.length > 1 ? "s dépassent" : " dépasse"} ce que « ${de.nom} » contient.`
            : saisies.length ? `${pieces} pièce${pieces > 1 ? "s" : ""} · ${saisies.length} version${saisies.length > 1 ? "s" : ""}` : "Tapez ce qui part ; une case vide ne bouge pas."}
        </p>
        <button type="submit" className="btn btn-primaire" disabled={!saisies.length || trop.length > 0 || faux > 0}>
          <Icone nom="echange" taille={15} /> {saisies.length && !trop.length ? `Transférer ${pieces} pièce${pieces > 1 ? "s" : ""}` : "Transférer"}
        </button>
      </div>
    </form>
  );
}
