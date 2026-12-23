"use client";

import { useId, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { jourDit, phraseChangement, phraseDemande, phraseFacture, type GenreDemande, type SuitesClient } from "@/lib/suites";

/* ============================================================================
   CE QUI SUIT LA COMMANDE — sous « Mes commandes » et au suivi sans compte :
   · ce que la boutique a changé, quand, et de combien le total a bougé ;
   · la facture au nom d'une société, où elle en est ;
   · ce que le client a dit, et ce que la boutique lui a répondu ;
   · ce qu'il peut dire maintenant : « Je n'ai pas reçu ce colis », « Mon
     colis tarde », « Échanger une pièce ». Chacun ouvre son petit formulaire,
     ici même (/commande/dire).
   ========================================================================== */

type LigneSuite = { id: string; produit_nom: string; variante_libelle: string | null; quantite: number };

/** Ce qui se lit : jamais un message promis, seulement ce qui est fait. */
export function LireSuites({ s, boutique }: { s: SuitesClient; boutique: string }) {
  const changements = s.changements ?? [];
  const demandes = s.demandes ?? [];
  if (!changements.length && !demandes.length && !s.facture) return null;
  return (
    <div className="compte-suites">
      {changements.map((c, i) => <p key={`c${i}`} className="compte-suite" data-genre="changement">{phraseChangement(c)}</p>)}
      {s.facture ? <p className="compte-suite legende">{phraseFacture(s.facture)}</p> : null}
      {demandes.map((d, i) => (
        <div key={`d${i}`} className="compte-suite">
          <p className="legende">{phraseDemande(d)}</p>
          {d.reponse ? <ReponseBoutique texte={d.reponse} le={d.traitee_le} boutique={boutique} /> : null}
        </div>
      ))}
    </div>
  );
}

export function ReponseBoutique({ texte, le, boutique }: { texte: string; le?: string | null; boutique: string }) {
  return (
    <blockquote className="compte-reponse">
      <p className="compte-reponse-qui">{t.suites.demande.reponse(boutique)}{le ? ` · ${jourDit(le)}` : ""}</p>
      {texte.split("\n").filter(Boolean).map((l, i) => <p key={i}>{l}</p>)}
    </blockquote>
  );
}

export function DireALaBoutique({ numero, telephone, lignes, s, surDemande }: {
  numero: string; telephone?: string; lignes: LigneSuite[]; s: SuitesClient; surDemande: () => void;
}) {
  const [ouvert, setOuvert] = useState<GenreDemande | null>(null);
  const [mot, setMot] = useState("");
  const versions = s.echange_possible?.versions ?? {};
  const echangeables = lignes.filter((l) => l.id in versions);
  const [ligne, setLigne] = useState("");
  const [voulue, setVoulue] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const id = useId();
  const bouton = useRef<HTMLButtonElement>(null);
  const x = t.suites.dire;
  const peut = s.peut_dire ?? [];
  if (peut.length === 0) return null;

  async function dire(genre: GenreDemande) {
    if (envoi) return;
    setEnvoi(true);
    setRefus(null);
    const choisie = ligne || (echangeables.length === 1 ? echangeables[0].id : "");
    const r = await fetch("/commande/dire", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ numero, ...(telephone ? { telephone } : {}), genre, message: mot, ...(genre === "echange" ? { ligne_id: choisie, variante_id: voulue === "autre" ? null : voulue || null } : {}) }),
    }).then((y) => y.json() as Promise<{ ok: boolean; raison?: string }>).catch(() => ({ ok: false, raison: "erreur" }));
    setEnvoi(false);
    if (!r.ok) { setRefus(x.refus[r.raison ?? "erreur"] ?? x.refus.erreur); return; }
    setOuvert(null);
    setMot("");
    surDemande();
  }

  if (!ouvert) {
    return (
      <p className="compte-dire">
        {peut.map((g) => (
          <button key={g} ref={bouton} type="button" className="btn-lien" onClick={() => { setOuvert(g); setRefus(null); }}>
            {x[g].bouton}{g === "echange" && s.echange_possible ? <span className="legende"> · {x.echange.jusquau(jourDit(s.echange_possible.jusqu_a))}</span> : null}
          </button>
        ))}
      </p>
    );
  }
  const f = x[ouvert];
  const choisie = echangeables.find((l) => l.id === ligne) ?? (echangeables.length === 1 ? echangeables[0] : undefined);
  const choix = choisie ? versions[choisie.id] ?? [] : [];
  const libre = ouvert === "echange" && choisie !== undefined && (choix.length === 0 || voulue === "autre");
  return (
    <form className="compte-dire-formulaire" aria-labelledby={`${id}-titre`} onSubmit={(e) => { e.preventDefault(); void dire(ouvert); }}>
      <p id={`${id}-titre`} className="compte-dire-titre">{f.titre}</p>
      <p>{f.texte}</p>
      {ouvert === "echange" ? (
        <>
          {echangeables.length > 1 ? (
            <div className="champ">
              <label htmlFor={`${id}-piece`}>{x.echange.quelle}</label>
              <select id={`${id}-piece`} value={ligne} required onChange={(e) => { setLigne(e.target.value); setVoulue(""); }} autoFocus>
                <option value="" disabled>…</option>
                {echangeables.map((l) => <option key={l.id} value={l.id}>{l.produit_nom}{l.variante_libelle ? ` · ${l.variante_libelle}` : ""}</option>)}
              </select>
            </div>
          ) : <p className="legende">{echangeables[0]?.produit_nom}{echangeables[0]?.variante_libelle ? ` · ${echangeables[0].variante_libelle}` : ""}</p>}
          {choisie && choix.length ? (
            <div className="champ">
              <label htmlFor={`${id}-contre`}>{x.echange.contre}</label>
              <select id={`${id}-contre`} value={voulue} required onChange={(e) => setVoulue(e.target.value)}>
                <option value="" disabled>…</option>
                {choix.map((v) => <option key={v.id} value={v.id}>{v.libelle}</option>)}
                <option value="autre">{x.echange.autre}</option>
              </select>
            </div>
          ) : choisie ? <p className="legende">{x.echange.aucune}</p> : null}
        </>
      ) : null}
      <div className="champ">
        <label htmlFor={`${id}-mot`}>{f.mot} {libre ? null : <span className="legende">{x.facultatif}</span>}</label>
        <textarea id={`${id}-mot`} rows={2} maxLength={500} value={mot} required={libre} placeholder={f.exemple} onChange={(e) => setMot(e.target.value)} autoFocus={ouvert !== "echange"} />
      </div>
      {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
      <div className="compte-supprimer-actions">
        <button type="submit" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined}>{envoi ? x.enCours : f.envoyer}</button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(null); setRefus(null); }}>{x.annuler}</button>
      </div>
    </form>
  );
}
