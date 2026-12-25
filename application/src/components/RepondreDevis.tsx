"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Prix } from "./Prix";
import { chiffresLatins } from "@/lib/chiffres";
import { gouvernoratDeVille, telephoneLisible, type Magasin } from "@/lib/commande";
import type { GouvernoratListe } from "@/lib/gouvernorats";
import { aLaLivraison, direReglement, jourLong, type Reglement } from "@/lib/reglement";
import { useControleRobot } from "@/lib/turnstile-navigateur";
import { t } from "@/lib/i18n";
import VilleAilleurs, { useVilleAilleurs } from "@/components/VilleAilleurs";

/* ============================================================================
   RÉPONDRE À UN DEVIS, SANS COMPTE — sous la feuille du devis : accepter (son
   nom, son numéro, où livrer ou le retrait, les conditions de vente), ou
   refuser, en disant pourquoi s'il veut. Les prix sont ceux du devis ; il ne
   manque parfois que les frais du gouvernorat, demandés à la base.

   Accepté : la page de fin d'une commande. Des pièces sont à recevoir : il le
   lit avant de dire oui, et sa commande part quand tout est là.
   ========================================================================== */

type Etat = "lecture" | "accepter" | "refuser" | "envoi" | "refuse";

export function BoutonImprimerVitrine({ libelle }: { libelle: string }) {
  return <button type="button" className="btn btn-second" onClick={() => window.print()}>{libelle}</button>;
}

export function RepondreDevis({ jeton, aVenir, total, frais, fraisPrevus, reglement, nom, telephone, gouvernorats, retrait, magasins, retractationJours }: {
  jeton: string;
  aVenir: { date_prevue: string | null } | null;
  /** Les articles, aux prix du devis (sans la livraison). */
  total: number;
  /** Fixés par la boutique dans ce devis. */
  frais: number | null;
  /** Le tarif unique de la boutique, en attendant le gouvernorat ; null quand il en dépend. */
  fraisPrevus: number | null;
  reglement: Reglement | null;
  nom: string;
  telephone: string;
  gouvernorats: GouvernoratListe[];
  retrait: Magasin | null;
  magasins: Magasin[];
  retractationJours: number;
}) {
  const id = useId();
  const x = t.lienDevis;
  const tc = t.commande;
  const [etat, setEtat] = useState<Etat>("lecture");
  const [champs, setChamps] = useState({ nom, telephone: telephone ? telephoneLisible(telephone) : "", ligne1: "", ligne2: "", ville: "", gouvernorat: "", code_postal: "" });
  const [mode, setMode] = useState<"domicile" | "retrait">("domicile");
  const [magasin, setMagasin] = useState(magasins.length === 1 ? magasins[0].id ?? "" : "");
  const [accepte, setAccepte] = useState(false);
  const [motif, setMotif] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [zone, setZone] = useState<{ gouvernorat: string; frais: number | null } | null>(null);
  // Une clé par ouverture : deux touches sur « Accepter » ne font qu'une commande.
  const cle = useRef("");
  const titre = useRef<HTMLHeadingElement>(null);
  const { zone: zoneRobot, jeton: jetonRobot } = useControleRobot(etat === "accepter");
  const base = `/devis/${jeton}`;
  const enRetrait = mode === "retrait";
  const fraisDus = enRetrait ? 0 : frais ?? (zone && zone.gouvernorat === champs.gouvernorat ? zone.frais : fraisPrevus);

  useEffect(() => { titre.current?.focus({ preventScroll: true }); titre.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [etat]);
  useEffect(() => {
    if (frais !== null || enRetrait || !champs.gouvernorat || etat !== "accepter") return;
    const arret = new AbortController();
    const gouvernorat = champs.gouvernorat;
    fetch(`${base}/chiffrer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ gouvernorat, mode }), signal: arret.signal })
      .then((r) => r.json() as Promise<{ ok: boolean; frais_livraison_millimes?: number | null; message?: string }>)
      .then((r) => { if (r.ok) { setZone({ gouvernorat, frais: r.frais_livraison_millimes ?? null }); setErreur(null); } else setErreur(r.message ?? x.erreur); })
      .catch(() => { if (!arret.signal.aborted) setErreur(x.erreur); });
    return () => arret.abort();
  }, [frais, enRetrait, champs.gouvernorat, etat, base, mode, x.erreur]);

  const change = (c: keyof typeof champs) => (e: { target: { value: string } }) => setChamps({ ...champs, [c]: e.target.value });
  /** `perdue` : aucune réponse lisible, la demande est peut-être arrivée. */
  const envoie = async (chemin: string, corps: object): Promise<{ ok: boolean; payer?: string; message?: string; perdue?: true }> => {
    try {
      const r = await fetch(`${base}/${chemin}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
      return ((await r.json().catch(() => null)) as { ok: boolean; message?: string } | null) ?? { ok: false, message: x.erreur, perdue: true };
    } catch {
      return { ok: false, message: x.erreur, perdue: true };
    }
  };

  const villeDemandee = useVilleAilleurs(champs.ville, champs.gouvernorat, gouvernorats);
  const refAccepter = useRef<HTMLButtonElement>(null);
  async function accepter(e: React.FormEvent) {
    e.preventDefault();
    if (!enRetrait && villeDemandee.arrete()) return;
    if (!accepte) { setErreur(tc.conditionsManquantes); return; }
    if (enRetrait && magasins.length > 1 && !magasin) { setErreur(tc.choisirMagasin); return; }
    setErreur(null);
    cle.current ||= crypto.randomUUID();
    const turnstile = await jetonRobot();
    setEtat("envoi");
    const r = await envoie("accepter", {
      cle: cle.current, total: total + (fraisDus ?? 0), turnstile,
      contact: { nom: champs.nom.trim(), telephone: chiffresLatins(champs.telephone), accepte_conditions: true },
      livraison: enRetrait ? { mode: "retrait", ...(magasin ? { magasin } : {}) }
        : { mode: "domicile", ligne1: champs.ligne1.trim(), ligne2: champs.ligne2.trim() || null, ville: champs.ville.trim(), gouvernorat: champs.gouvernorat, code_postal: champs.code_postal.trim() || null },
    });
    // Réponse perdue : la même clé au renvoi, elle retrouve la commande si elle était passée (même si la boutique ferme entre-temps).
    if (!r.ok) { if (!r.perdue) cle.current = ""; setErreur(r.message ?? x.erreur); setEtat("accepter"); return; }
    window.location.assign(r.payer ?? "/commande/merci");
  }
  async function refuser(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEtat("envoi");
    const r = await envoie("refuser", { motif });
    if (!r.ok) { setErreur(r.message ?? x.erreur); setEtat("refuser"); return; }
    setEtat("refuse");
  }

  if (etat === "refuse") {
    return (
      <section className="dl-reponse dl-merci fd-ecran" role="status">
        <h2 ref={titre} tabIndex={-1}>{x.refuseTitre}</h2>
        <p>{x.refuseTexte}</p>
      </section>
    );
  }
  if (etat === "lecture") {
    return (
      <>
        {aVenir ? <p className="legende dl-a-venir fd-ecran">{x.aVenir(aVenir.date_prevue ? jourLong(aVenir.date_prevue) : null)}</p> : null}
        <section className="dl-reponse dl-choix fd-ecran" aria-label={x.accepter}>
          <button type="button" className="btn btn-primaire" onClick={() => setEtat("accepter")}>{x.accepter}</button>
          <button type="button" className="btn btn-second" onClick={() => setEtat("refuser")}>{x.refuser}</button>
        </section>
      </>
    );
  }
  if (etat === "refuser") {
    return (
      <form className="dl-reponse fd-ecran" onSubmit={refuser}>
        <h2 ref={titre} tabIndex={-1}>{x.refuserTitre}</h2>
        <div className="champ">
          <label htmlFor={`${id}-motif`}>{x.motif} <span className="facultatif">({tc.facultatif})</span></label>
          <textarea id={`${id}-motif`} rows={3} maxLength={300} value={motif} placeholder={x.motifExemple} onChange={(e) => setMotif(e.target.value)} />
        </div>
        <p className="legende">{x.refuserAide}</p>
        {erreur ? <p className="champ-erreur" role="alert">{erreur}</p> : null}
        <div className="dl-gestes">
          <button className="btn btn-primaire">{x.confirmerRefus}</button>
          <button type="button" className="btn-lien" onClick={() => { setErreur(null); setEtat("lecture"); }}>{x.changeAvis}</button>
        </div>
      </form>
    );
  }
  return (
    <form className="dl-reponse fd-ecran" onSubmit={accepter} aria-busy={etat === "envoi" || undefined}>
      <h2 ref={titre} tabIndex={-1}>{x.accepterTitre}</h2>
      <p className="legende">{x.accepterTexte}</p>
      <div className="dl-grille">
        <div className="champ">
          <label htmlFor={`${id}-nom`}>{x.nom}</label>
          <input id={`${id}-nom`} autoComplete="name" required minLength={2} maxLength={80} value={champs.nom} onChange={change("nom")} />
        </div>
        <div className="champ">
          <label htmlFor={`${id}-tel`}>{tc.telephone}</label>
          <input id={`${id}-tel`} type="tel" inputMode="tel" autoComplete="tel" required value={champs.telephone} onChange={change("telephone")} />
        </div>
      </div>
      {retrait ? (
        <div className="tunnel-choix" role="radiogroup" aria-label={tc.modeLivraison}>
          <label className="tunnel-mode">
            <input type="radio" name={`${id}-mode`} checked={!enRetrait} onChange={() => setMode("domicile")} />
            <span className="tunnel-mode-corps"><strong>{tc.modeDomicile}</strong></span>
          </label>
          <label className="tunnel-mode">
            <input type="radio" name={`${id}-mode`} checked={enRetrait} onChange={() => setMode("retrait")} />
            <span className="tunnel-mode-corps">
              <strong>{magasins.length > 1 ? tc.modeRetrait : tc.modeRetraitA(retrait.ville)}</strong>
              <span className="legende">{magasins.length > 1 ? null : `${retrait.adresse}. `}<span className="tunnel-gratuit">{tc.gratuit}</span></span>
            </span>
          </label>
        </div>
      ) : null}
      {enRetrait && magasins.length > 1 ? (
        <div className="tunnel-choix" role="radiogroup" aria-label={tc.retraitOu}>
          {magasins.map((m) => (
            <label key={m.id} className="tunnel-mode">
              <input type="radio" name={`${id}-magasin`} checked={magasin === m.id} onChange={() => setMagasin(m.id ?? "")} />
              <span className="tunnel-mode-corps"><strong>{m.nom}</strong><span className="legende">{m.adresse}, {m.ville}{m.horaires ? ` · ${m.horaires}` : ""}</span></span>
            </label>
          ))}
        </div>
      ) : null}
      {enRetrait ? null : (
        <div className="dl-grille">
          <div className="champ dl-large">
            <label htmlFor={`${id}-l1`}>{tc.adresse}</label>
            <input id={`${id}-l1`} autoComplete="address-line1" required maxLength={200} value={champs.ligne1} onChange={change("ligne1")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-ville`}>{tc.ville}</label>
            <input id={`${id}-ville`} autoComplete="address-level2" required maxLength={80} value={champs.ville}
                   onChange={(e) => { const g = champs.gouvernorat ? null : gouvernoratDeVille(e.target.value, gouvernorats); setChamps({ ...champs, ville: e.target.value, ...(g ? { gouvernorat: g } : {}) }); }} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-gouv`}>{tc.gouvernorat}</label>
            <select id={`${id}-gouv`} required value={champs.gouvernorat} onChange={change("gouvernorat")}>
              <option value="">{tc.choisirGouvernorat}</option>
              {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom}</option>)}
            </select>
            <VilleAilleurs ville={champs.ville} gouvernorat={champs.gouvernorat} gouvernorats={gouvernorats}
              onChoisir={(code) => setChamps({ ...champs, gouvernorat: code })} question={villeDemandee} onGarder={() => refAccepter.current?.focus()} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-l2`}>{tc.complement} <span className="facultatif">({tc.facultatif})</span></label>
            <input id={`${id}-l2`} autoComplete="address-line2" maxLength={200} value={champs.ligne2} onChange={change("ligne2")} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-cp`}>{tc.codePostal} <span className="facultatif">({tc.facultatif})</span></label>
            <input id={`${id}-cp`} inputMode="numeric" autoComplete="postal-code" pattern="\d{4}" maxLength={4} value={champs.code_postal} onChange={change("code_postal")} />
          </div>
        </div>
      )}
      <dl className="devis-totaux">
        <div><dt>{x.frais}</dt><dd>{fraisDus === null ? <span className="legende">{x.fraisChoisir}</span> : fraisDus === 0 ? x.offerte : <Prix millimes={fraisDus} />}</dd></div>
        <div className="devis-total"><dt>{x.total}</dt><dd><Prix millimes={total + (fraisDus ?? 0)} fort /></dd></div>
      </dl>
      {aVenir ? <p className="legende">{x.aVenir(aVenir.date_prevue ? jourLong(aVenir.date_prevue) : null)}</p> : null}
      {reglement && !aLaLivraison(reglement) ? <p className="legende">{x.regleComment(direReglement(reglement))}</p> : null}
      <div className="tunnel-conditions" data-invalide={erreur === tc.conditionsManquantes ? "" : undefined}>
        <label>
          <input type="checkbox" checked={accepte} onChange={(e) => { setAccepte(e.target.checked); if (erreur === tc.conditionsManquantes) setErreur(null); }} aria-describedby={`${id}-retractation`} />
          <span>{tc.conditionsAccepte}</span>
        </label>
        <p className="legende tunnel-conditions-liens">
          {tc.conditionsLire} <a href="/conditions-de-vente" target="_blank" rel="noopener">{tc.conditionsLien}</a>
          <span aria-hidden="true"> · </span>
          <a href="/confidentialite" target="_blank" rel="noopener">{tc.confidentialiteLien}</a>
        </p>
        <p id={`${id}-retractation`} className="legende">{tc.retractation(retractationJours)}</p>
      </div>
      {erreur ? <p className="champ-erreur" role="alert">{erreur}</p> : null}
      <div ref={zoneRobot} className="controle-robot" />
      <div className="dl-gestes">
        <button ref={refAccepter} className="btn btn-primaire" disabled={etat === "envoi"}>{etat === "envoi" ? x.envoi : x.valider}</button>
        <button type="button" className="btn-lien" onClick={() => { setErreur(null); setEtat("lecture"); }}>{x.changeAvis}</button>
      </div>
    </form>
  );
}
