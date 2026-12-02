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
   ========================================================================== */

type Ligne = {
  variante_id: string; nom: string; libelle: string | null; sku: string | null; stock: number;
  /** Promis à des commandes en cours : encore sur l'étagère. */
  reserve?: number; hors_vente?: boolean;
  vignette: ReactNode; lien: string;
};
/** Ce qu'on doit trouver sur l'étagère. */
const attendu = (l: Ligne) => l.stock + (l.reserve ?? 0);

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
        {lignes.map((l, i) => {
          const v = comptes[l.variante_id] ?? "";
          const ecart = /^\d+$/.test(v) ? Number(v) - attendu(l) : null;
          return (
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
              <span className="inv-compte">
                <input id={`${id}-${i}`} name={`v_${l.variante_id}`} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
                       aria-label={`Compté : ${l.nom}${l.libelle ? ` ${l.libelle}` : ""}`} placeholder="compté" value={v}
                       onChange={(e) => setComptes((c) => ({ ...c, [l.variante_id]: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
                       onKeyDown={(e) => suivant(e, i)} />
                <span className="inv-ecart tabular-nums" data-sens={ecart === null ? undefined : ecart > 0 ? "plus" : ecart < 0 ? "moins" : "nul"} aria-live="polite">
                  {ecart === null ? "" : ecart === 0 ? "✓" : `${ecart > 0 ? "+" : "−"}${Math.abs(ecart)}`}
                </span>
              </span>
            </li>
          );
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
