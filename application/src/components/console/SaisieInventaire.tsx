"use client";

import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ScanCode, type Lecture } from "./ScanCode";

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
   ========================================================================== */

type Ligne = {
  variante_id: string; nom: string; libelle: string | null; sku: string | null; stock: number;
  /** Promis à des commandes en cours : encore sur l'étagère. */
  reserve?: number; hors_vente?: boolean;
  vignette: ReactNode; lien: string;
};
/** Ce qu'on doit trouver sur l'étagère. */
const attendu = (l: Ligne) => l.stock + (l.reserve ?? 0);
/** Les lignes d'un même article, à la suite ; `debut` : le rang de la première dans la liste entière. */
type Groupe = { debut: number; lignes: Ligne[] };
const enCases = (g: Groupe) => g.lignes.length >= 4 && g.lignes.every((l) => l.libelle && l.libelle.length <= 14);

export function SaisieInventaire({ action, lignes, codes = {} }: {
  action: string; lignes: Ligne[];
  /** Les codes-barres ({ variante_id: code }) : chaque pièce scannée compte un de plus. */
  codes?: Record<string, string>;
}) {
  const id = useId();
  const [comptes, setComptes] = useState<Record<string, string>>({});
  const [lu, setLu] = useState<string | null>(null);
  const parCode = useMemo(() => {
    const m = new Map<string, number>();
    lignes.forEach((l, i) => { if (l.sku) m.set(l.sku.toUpperCase(), i); });
    lignes.forEach((l, i) => { const c = codes[l.variante_id]; if (c) m.set(c.toUpperCase(), i); });
    return m;
  }, [lignes, codes]);
  // Compter en scannant : chaque pièce passée sous la caméra (ou la douchette) ajoute un.
  const scanne = (code: string): Lecture => {
    const i = parCode.get(code.toUpperCase());
    if (i === undefined) { const texte = `« ${code} » : pas dans ce rayon.`; setLu(texte); return { ok: false, texte }; }
    const l = lignes[i];
    const n = (/^\d+$/.test(comptes[l.variante_id] ?? "") ? Number(comptes[l.variante_id]) : 0) + 1;
    setComptes((c) => ({ ...c, [l.variante_id]: String(n) }));
    const texte = `${l.nom}${l.libelle ? ` · ${l.libelle}` : ""} : ${n} compté${n > 1 ? "s" : ""}`;
    setLu(texte);
    window.setTimeout(() => document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
    return { ok: true, texte };
  };
  const groupes = useMemo(() => {
    const g: Groupe[] = [];
    lignes.forEach((l, i) => {
      const dernier = g[g.length - 1];
      if (dernier && dernier.lignes[0].lien === l.lien) dernier.lignes.push(l);
      else g.push({ debut: i, lignes: [l] });
    });
    return g;
  }, [lignes]);
  const saisis = lignes.filter((l) => /^\d+$/.test(comptes[l.variante_id] ?? ""));
  const ecarts = saisis.filter((l) => Number(comptes[l.variante_id]) !== attendu(l));
  const solde = ecarts.reduce((s, l) => s + Number(comptes[l.variante_id]) - attendu(l), 0);
  const suivant = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== "Enter") return;
    const prochain = document.getElementById(`${id}-${i + 1}`) as HTMLInputElement | null;
    if (prochain) { e.preventDefault(); prochain.focus(); prochain.select(); }
  };
  return (
    <form method="post" action={action} className="carte ss-form inv-form">
      <input type="hidden" name="action" value="inventaire" />
      <div className="inv-scan">
        <ScanCode onCode={scanne} continu libelle="Compter en scannant" />
        {lu ? <p className="rc-lu" role="status">{lu}</p> : null}
      </div>
      <ol className="ss-liste">
        {groupes.map((g) => {
          const champ = (l: Ligne, i: number) => (
            <input id={`${id}-${i}`} name={`v_${l.variante_id}`} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
                   aria-label={`Compté : ${l.nom}${l.libelle ? ` ${l.libelle}` : ""}`} placeholder="compté" value={comptes[l.variante_id] ?? ""}
                   onChange={(e) => setComptes((c) => ({ ...c, [l.variante_id]: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                   onKeyDown={(e) => suivant(e, i)} />
          );
          const badge = (l: Ligne) => {
            const v = comptes[l.variante_id] ?? "";
            const ecart = /^\d+$/.test(v) ? Number(v) - attendu(l) : null;
            return (
              <span className="inv-ecart tabular-nums" data-sens={ecart === null ? undefined : ecart > 0 ? "plus" : ecart < 0 ? "moins" : "nul"} aria-live="polite">
                {ecart === null ? "" : ecart === 0 ? "✓" : `${ecart > 0 ? "+" : "−"}${Math.abs(ecart)}`}
              </span>
            );
          };
          if (enCases(g)) {
            const t = g.lignes[0];
            const total = g.lignes.reduce((n, l) => n + attendu(l), 0);
            return (
              <li key={t.variante_id} className="inv-groupe">
                <div className="inv-groupe-tete">
                  <span className="ss-vignette" aria-hidden="true">{t.vignette}</span>
                  <span className="ss-produit">
                    <a href={t.lien} target="_blank" rel="noopener"><span className="ss-nom">{t.nom}</span></a>
                    <span className="discret tabular-nums">{g.lignes.length} déclinaisons · {total} pièce{total > 1 ? "s" : ""} sur l&apos;étagère</span>
                  </span>
                </div>
                <ul className="inv-cases" role="list">
                  {g.lignes.map((l, k) => (
                    <li key={l.variante_id} className="inv-ligne inv-case" data-hors-vente={l.hors_vente ? "" : undefined} title={[l.sku, l.hors_vente ? "hors vente" : null].filter(Boolean).join(" · ") || undefined}>
                      <b className="ss-decl inv-taille">{l.libelle}</b>
                      <span className="inv-attendu tabular-nums">
                        <span className="discret">sur l&apos;étagère</span> <b>{attendu(l)}</b>
                        {l.reserve ? <span className="discret inv-reserve">dont {l.reserve} promise{l.reserve > 1 ? "s" : ""}</span> : null}
                      </span>
                      <span className="inv-compte">{champ(l, g.debut + k)}{badge(l)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          }
          return g.lignes.map((l, k) => (
            <li key={l.variante_id} className="ss-ligne inv-ligne">
              <span className="ss-vignette" aria-hidden="true">{l.vignette}</span>
              <span className="ss-produit">
                <a href={l.lien} target="_blank" rel="noopener"><span className="ss-nom">{l.nom}</span>{l.libelle ? <b className="ss-decl">{l.libelle}</b> : null}</a>
                <span className="discret">{[l.sku, l.hors_vente ? "hors vente" : null].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="inv-attendu tabular-nums">
                <span className="discret">sur l&apos;étagère</span> <b>{attendu(l)}</b>
                {l.reserve ? <span className="discret inv-reserve">dont {l.reserve} promise{l.reserve > 1 ? "s" : ""}</span> : null}
              </span>
              <span className="inv-compte">{champ(l, g.debut + k)}{badge(l)}</span>
            </li>
          ));
        })}
      </ol>
      <div className="ss-bas">
        <div className="champ inv-note">
          <label htmlFor={`${id}-note`} className="sr-only">Note de l&apos;inventaire</label>
          <input id={`${id}-note`} name="note" maxLength={120} placeholder="Note (facultatif) : inventaire de fin de mois…" />
        </div>
        <p className="discret" aria-live="polite">
          {saisis.length ? `${saisis.length} compté${saisis.length > 1 ? "s" : ""} · ${ecarts.length} écart${ecarts.length > 1 ? "s" : ""}${ecarts.length ? ` (${solde > 0 ? "+" : solde < 0 ? "−" : ""}${Math.abs(solde)} pièce${Math.abs(solde) > 1 ? "s" : ""})` : ""}` : "Tapez ce que vous comptez ; une case vide n'est pas comptée."}
        </p>
        <button type="submit" className="btn btn-primaire" disabled={!saisis.length}>
          {ecarts.length ? `Corriger ${ecarts.length} écart${ecarts.length > 1 ? "s" : ""}` : saisis.length ? "Confirmer le stock" : "Enregistrer l'inventaire"}
        </button>
      </div>
    </form>
  );
}
