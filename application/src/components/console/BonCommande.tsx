"use client";

import { useState, type ReactNode } from "react";
import type { LigneACommander } from "@/lib/gestion/stock";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE BON DE COMMANDE FOURNISSEUR (écran Stock) — les pièces à commander,
   chacune avec la quantité proposée (45 jours de ventes), modifiable, et une
   case pour la garder ou non. Trois façons de l'envoyer, sans rien installer :
   le copier pour WhatsApp (la plupart des fournisseurs en Tunisie), le
   télécharger en CSV (Excel), l'imprimer. Rien n'est écrit en base ; « En
   faire un arrivage annoncé » ouvre l'annonce avec ces quantités (le
   fournisseur, les prix d'achat s'y ajoutent), et sa réception fait entrer
   le stock.
   ========================================================================== */

type Ligne = LigneACommander & { vignette: ReactNode; lien: string };

export function BonCommande({ boutique, lignes, arrivage }: {
  boutique: string; lignes: Ligne[];
  /** L'adresse de « Annoncer un arrivage » : le bon envoyé devient l'arrivage attendu, quantités reprises. */
  arrivage?: string;
}) {
  const [qte, setQte] = useState<Record<string, number>>(() => Object.fromEntries(lignes.map((l) => [l.variante_id, l.suggere])));
  const [gardees, setGardees] = useState<Set<string>>(() => new Set(lignes.filter((l) => !l.sans_vente).map((l) => l.variante_id)));
  // Une rupture qui ne se vend pas part décochée : à vous de voir s'il faut en racheter.
  const [copie, setCopie] = useState(false);
  // Un bon par fournisseur (celui du dernier arrivage de la pièce), sinon par marque : on choisit à qui l'on écrit.
  const origineDe = (l: Ligne) => l.fournisseur ?? l.marque ?? "";
  const origines = [...new Set(lignes.map(origineDe).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const parFournisseur = lignes.some((l) => l.fournisseur);
  const sansOrigine = lignes.filter((l) => !origineDe(l)).length;
  const [origine, setOrigine] = useState<string | null>(null);
  const montrees = origine === null ? lignes : lignes.filter((l) => origineDe(l) === origine);
  const choisies = montrees.filter((l) => gardees.has(l.variante_id) && (qte[l.variante_id] ?? 0) > 0);
  const pieces = choisies.reduce((s, l) => s + (qte[l.variante_id] ?? 0), 0);
  const date = dateFr({ day: "numeric", month: "long", year: "numeric" }).format(new Date());
  const nomDe = (l: Ligne) => `${l.nom}${l.libelle ? ` · ${l.libelle}` : ""}`;

  function texte() {
    return [`Bon de commande — ${boutique}${origine ? ` — ${origine}` : ""} — ${date}`, "", ...choisies.map((l) => `• ${qte[l.variante_id]} × ${nomDe(l)}${l.sku ? ` (réf. ${l.sku})` : ""}`), "", `Total : ${pieces} pièce${pieces > 1 ? "s" : ""}`].join("\n");
  }
  async function copier() {
    try {
      await navigator.clipboard.writeText(texte());
      setCopie(true);
      window.setTimeout(() => setCopie(false), 2500);
    } catch { /* presse-papiers refusé : le bon reste à imprimer ou à télécharger */ }
  }
  function csv() {
    const echappe = (x: string) => `"${x.replace(/"/g, '""')}"`;
    const corps = ["Référence;Produit;Quantité;Stock actuel;Vendus (60 j au plus)", ...choisies.map((l) => [l.sku ?? "", nomDe(l), qte[l.variante_id], l.stock, l.vendus].map((x) => echappe(String(x))).join(";"))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + corps], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `bon-de-commande-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function imprimer() {
    const echappe = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Bon de commande</title><style>body{font:14px/1.5 system-ui,sans-serif;margin:2rem;color:#111}h1{font-size:1.25rem;margin:0}p{color:#555;margin:.25rem 0 1.5rem}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.5rem;border-bottom:1px solid #ddd}td.n,th.n{text-align:right}tfoot td{font-weight:700;border:0}</style>
<h1>Bon de commande — ${echappe(boutique)}</h1><p>${origine ? `${echappe(origine)} · ` : ""}${date}</p>
<table><thead><tr><th>Référence</th><th>Produit</th><th class="n">Quantité</th></tr></thead><tbody>${choisies.map((l) => `<tr><td>${echappe(l.sku ?? "")}</td><td>${echappe(nomDe(l))}</td><td class="n">${qte[l.variante_id]}</td></tr>`).join("")}</tbody><tfoot><tr><td></td><td>Total</td><td class="n">${pieces}</td></tr></tfoot></table>
<script>print()</script></html>`;
    const w = window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
    if (!w) window.alert("La fenêtre d'impression a été bloquée : autorisez les fenêtres pour cette page.");
  }

  return (
    <div className="bcf">
      {origines.length > 1 || (origines.length === 1 && sansOrigine > 0) ? (
        <div className="bcf-origines" role="group" aria-label={parFournisseur ? "Un bon par fournisseur" : "Un bon par marque"}>
          <span className="discret">{parFournisseur ? "Un bon par fournisseur :" : "Un bon par marque :"}</span>
          <button type="button" className="es-etat" aria-pressed={origine === null} aria-current={origine === null ? "true" : undefined} onClick={() => setOrigine(null)}>
            Tout <span className="tabular-nums bcf-origine-n">{lignes.length}</span>
          </button>
          {origines.map((o) => (
            <button key={o} type="button" className="es-etat" aria-pressed={origine === o} aria-current={origine === o ? "true" : undefined} onClick={() => setOrigine(o)}>
              {o} <span className="tabular-nums bcf-origine-n">{lignes.filter((l) => origineDe(l) === o).length}</span>
            </button>
          ))}
        </div>
      ) : null}
      <ul className="st-liste" role="list">
        {montrees.map((l) => {
          const garde = gardees.has(l.variante_id);
          return (
            <li key={l.variante_id} className="st-ligne bcf-ligne" data-ecarte={garde ? undefined : ""}>
              <input type="checkbox" checked={garde} aria-label={`Commander ${nomDe(l)}`}
                     onChange={() => setGardees((g) => { const n = new Set(g); if (n.has(l.variante_id)) n.delete(l.variante_id); else n.add(l.variante_id); return n; })} />
              <span className="ss-vignette" aria-hidden="true">{l.vignette}</span>
              <span className="ss-produit">
                <a href={l.lien}><span className="ss-nom">{l.nom}</span>{l.libelle ? <b className="ss-decl">{l.libelle}</b> : null}</a>
                <span className="discret">{[l.sku, l.rayon, origine === null ? origineDe(l) : null].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="bcf-rythme">
                <b className="tabular-nums" data-urgent={l.stock === 0 || (l.couverture_jours ?? 99) < 7 ? "" : undefined}>
                  {l.stock === 0 ? "En rupture" : `${l.stock} en stock`}
                </b>
                <span className="discret tabular-nums">
                  {l.vendus} vendu{l.vendus > 1 ? "s" : ""} en {l.jours ?? 60} j{l.couverture_jours !== null && l.stock > 0 ? ` · ≈ ${l.couverture_jours} j` : ""}
                  {l.attendent ? ` · ${l.attendent} client${l.attendent > 1 ? "s" : ""} attend${l.attendent > 1 ? "ent" : ""}` : ""}
                  {l.attendu ? ` · ${l.attendu} déjà commandée${l.attendu > 1 ? "s" : ""}` : ""}
                  {l.sans_vente ? " · à vous de voir" : ""}
                </span>
                {l.raison ? (
                  <span className="discret bcf-raison">
                    {l.raison === "ventes" ? "proposé : 45 jours de ventes"
                      : l.raison === "attente" ? "proposé : servir ceux qui attendent"
                        : `proposé : repasser au-dessus du seuil (${l.seuil})`}
                  </span>
                ) : null}
              </span>
              <label className="bcf-qte">
                <span className="sr-only">Quantité à commander : {nomDe(l)}</span>
                <input type="number" min={0} max={9999} inputMode="numeric" value={qte[l.variante_id] ?? 0} disabled={!garde}
                       onChange={(e) => setQte((q) => ({ ...q, [l.variante_id]: Math.max(0, Math.min(9999, Number(e.target.value) || 0)) }))} />
              </label>
            </li>
          );
        })}
      </ul>
      <div className="bcf-bas">
        <p className="discret" aria-live="polite">{origine ? `${origine} : ` : ""}{choisies.length} référence{choisies.length > 1 ? "s" : ""} · {pieces} pièce{pieces > 1 ? "s" : ""}</p>
        <div className="bcf-gestes">
          <button type="button" className="btn btn-second btn-petit" onClick={csv} disabled={!choisies.length}>Télécharger (Excel)</button>
          <button type="button" className="btn btn-second btn-petit" onClick={imprimer} disabled={!choisies.length} title="Dans la fenêtre qui s'ouvre : imprimer, ou « Enregistrer en PDF » pour l'envoyer au fournisseur">Imprimer ou PDF</button>
          {arrivage && choisies.length ? (
            <a className="btn btn-second btn-petit"
               href={`${arrivage}?${new URLSearchParams({ l: choisies.map((l) => `${l.variante_id}:${qte[l.variante_id]}`).join(",") })}`}>
              En faire un arrivage annoncé
            </a>
          ) : null}
          <button type="button" className="btn btn-primaire btn-petit" onClick={() => void copier()} disabled={!choisies.length}>
            {copie ? "Copié : collez-le dans WhatsApp" : "Copier le bon pour WhatsApp"}
          </button>
        </div>
      </div>
    </div>
  );
}
