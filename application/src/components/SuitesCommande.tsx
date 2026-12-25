"use client";

import { useId, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { previensEquipe } from "@/lib/prevenir-equipe";
import { resteDe, type ReglementConvenu } from "@/lib/reglement";
import { supabaseNavigateur } from "@/lib/supabase-navigateur";
import { documentsOuvrables, jourDit, momentDit, peutDirePasMoi, phraseChangement, phraseDemande, phraseEcartVersion, phraseEcheance, phraseFacture, vientDuSuivi, type DemandeDite, type FactureDite, type GenreDemande, type SuitesClient } from "@/lib/suites";

/* ============================================================================
   CE QUI SUIT LA COMMANDE — sous « Mes commandes » et au suivi sans compte :
   · ce que la boutique a changé, quand, et de combien le total a bougé ;
   · sa facture, où elle en est ; faite dans la boutique, elle s'ouvre d'ici ;
   · ce que le client a dit, et ce que la boutique lui a répondu ;
   · ce qu'il peut dire maintenant : « La boutique tarde : la relancer », « Je
     n'ai pas reçu ce colis », « Mon colis tarde », « Échanger une pièce », ou
     lui écrire.
     Chacun ouvre son petit formulaire, ici même (/commande/dire) ;
   · il change d'avis : « Finalement, je la garde » (clients N082) ; et, dans
     son compte, sous ce qu'on a demandé au suivi : « Ce n'est pas moi » ;
   · « Annuler ma commande », quand il le peut lui-même.
   ========================================================================== */

type LigneSuite = { id: string; produit_nom: string; variante_libelle: string | null; quantite: number };

/** Ce qui se lit : jamais un message promis, seulement ce qui est fait. `pasMoi` : dans son compte, ouvre son message commencé. */
export function LireSuites({ s, boutique, numero, telephone, surDemande, pasMoi, finie = false }: {
  s: SuitesClient; boutique: string; numero: string; telephone?: string; surDemande: () => void; pasMoi?: () => void; finie?: boolean;
}) {
  // Arrivée, ou annulée : où elle allait et à qui ne se redit plus ; les articles et le total, si.
  const changements = (s.changements ?? []).filter((c) => !finie || c.quoi === "articles");
  const demandes = s.demandes ?? [];
  // Déjà demandée au suivi : on ne lui redit pas qu'il peut la demander.
  const annulationDemandee = demandes.some((d) => d.genre === "a_annuler" && !d.traitee_le);
  if (!changements.length && !demandes.length && !s.facture && !s.appel_manque && !s.appel_prevu && !s.echeance_changee) return null;
  return (
    <div className="compte-suites">
      {changements.map((c, i) => <p key={`c${i}`} className="compte-suite" data-genre="changement">{phraseChangement(c)}</p>)}
      {s.echeance_changee ? <p className="compte-suite" data-genre="changement">{phraseEcheance(s.echeance_changee)}</p> : null}
      {s.facture ? <LireFacture f={s.facture} /> : null}
      {demandes.map((d, i) => (
        <div key={`d${i}`} className="compte-suite">
          <p className="legende">{phraseDemande(d, annulationDemandee ? null : s.annulable ? "ici" : s.annulable_des, s.compte !== false)}</p>
          {d.genre === "message" && d.message ? <p className="compte-mot">« {d.message} »</p> : null}
          {d.reponse ? <ReponseBoutique texte={d.reponse} le={d.traitee_le} boutique={boutique} titre={d.genre === "boutique" ? t.suites.demande.messageDe : undefined} />
            : d.repondue ? <p>{(d.genre === "boutique" ? t.suites.demande.ecrit : t.suites.demande.repondue)[s.reponse_ou ?? "boutique"]}</p> : null}
          {d.retirable && t.suites.demande.retirer[d.genre] ? <RetirerDemande d={d} numero={numero} telephone={telephone} surRetrait={surDemande} /> : null}
          {pasMoi && peutDirePasMoi(d, s) ? <p className="compte-dire"><button type="button" className="btn-lien" onClick={pasMoi}>{t.suites.demande.pasMoi.bouton}</button></p> : null}
        </div>
      ))}
      {s.appel_manque ? <p className="compte-suite" data-genre="changement">{t.suites.appelManque(momentDit(s.appel_manque))}</p> : null}
      {s.appel_prevu ? <p className="compte-suite" data-genre="changement">{t.suites.appelPrevu(jourDit(s.appel_prevu))}</p> : null}
    </div>
  );
}

type ReponseDire = { ok: boolean; raison?: string };
const envoieADire = (corps: object): Promise<ReponseDire> =>
  fetch("/commande/dire", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) })
    .then((y) => y.json() as Promise<ReponseDire>).catch(() => ({ ok: false, raison: "erreur" }));

/** « Finalement, je la garde » : ce qu'il avait demandé se retire, et la boutique le lit. Une confirmation d'abord. */
function RetirerDemande({ d, numero, telephone, surRetrait }: { d: DemandeDite; numero: string; telephone?: string; surRetrait: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const x = t.suites.demande.retirer[d.genre];
  // Dans son compte, ce qu'on a demandé au suivi n'est peut-être pas de lui.
  const libelle = !telephone && vientDuSuivi(d) ? x.pasMoi : x.bouton;
  async function retirer() {
    setEnvoi(true);
    setRefus(null);
    const r = await envoieADire({ numero, ...(telephone ? { telephone } : {}), genre: d.genre, retirer: true });
    setEnvoi(false);
    if (!r.ok) { setRefus(t.suites.dire.refus[r.raison ?? "erreur"] ?? t.suites.dire.refus.erreur); return; }
    surRetrait();
  }
  if (!ouvert) return <p className="compte-dire"><button type="button" className="btn-lien" onClick={() => setOuvert(true)}>{libelle}</button></p>;
  return (
    <div className="compte-annuler-ouvert" role="group" aria-label={libelle}>
      <p>{t.suites.demande.retirerTexte}</p>
      {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
      <div className="compte-supprimer-actions">
        <button type="button" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined} onClick={() => void retirer()}>{envoi ? t.suites.dire.enCours : x.confirme}</button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setRefus(null); }}>{t.suites.dire.annuler}</button>
      </div>
    </div>
  );
}

/** Où en est sa facture ; faite dans la boutique, elle et ses avoirs s'ouvrent. */
function LireFacture({ f }: { f: FactureDite }) {
  const x = t.suites.facture;
  const documents = f.documents ?? [];
  const liens = documentsOuvrables(f);
  return (
    <div className="compte-suite">
      <p className="legende">{phraseFacture(f)}{documents.length && !liens.length ? ` ${x.sansLien}` : ""}</p>
      {liens.length ? (
        <p className="compte-dire">
          {liens.map((d) => <a key={d.numero} className="btn-lien" href={`/facture/${d.jeton}`}>{x.ouvrir(d.genre, liens.length > 1 ? d.numero : null, d.annulee)}</a>)}
        </p>
      ) : null}
    </div>
  );
}

export function ReponseBoutique({ texte, le, boutique, titre = t.suites.demande.reponse }: { texte: string; le?: string | null; boutique: string; titre?: (boutique: string) => string }) {
  return (
    <blockquote className="compte-reponse">
      <p className="compte-reponse-qui">{titre(boutique)}{le ? ` · ${jourDit(le)}` : ""}</p>
      {texte.split("\n").filter(Boolean).map((l, i) => <p key={i}>{l}</p>)}
    </blockquote>
  );
}

/** Ce qui s'écrit d'ici ; le reste a son propre bouton. */
const DITS = ["relance", "non_recue", "retard", "plus_voulue", "message", "echange"] as const;
type GenreDit = (typeof DITS)[number];

export function DireALaBoutique({ numero, telephone, lignes, s, surDemande, amorce = null }: {
  numero: string; telephone?: string; lignes: LigneSuite[]; s: SuitesClient & { reglement?: ReglementConvenu | null; total_millimes?: number; mode_livraison?: string }; surDemande: () => void;
  /** Le message ouvert d'avance, déjà commencé (« il me faut une facture… ») ; à remonter par sa clé. */
  amorce?: string | null;
}) {
  const [ouvert, setOuvert] = useState<GenreDit | null>(amorce ? "message" : null);
  const [mot, setMot] = useState(amorce ?? "");
  const versions = s.echange_possible?.versions ?? {};
  const echangeables = lignes.filter((l) => l.id in versions);
  const [ligne, setLigne] = useState("");
  const [voulue, setVoulue] = useState("");
  const [combien, setCombien] = useState(0);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const id = useId();
  const bouton = useRef<HTMLButtonElement>(null);
  const mots = t.suites.dire;
  const x = s.mode_livraison === "retrait" ? { ...mots, non_recue: { ...mots.non_recue, ...mots.non_retiree } } : mots;
  const peut = (s.peut_dire ?? []).filter((g): g is GenreDit => (DITS as readonly string[]).includes(g));
  if (peut.length === 0) return null;

  async function dire(genre: GenreDemande) {
    if (envoi) return;
    setEnvoi(true);
    setRefus(null);
    const choisie = ligne || (echangeables.length === 1 ? echangeables[0].id : "");
    const r = await envoieADire({ numero, ...(telephone ? { telephone } : {}), genre, message: mot,
      ...(genre === "echange" ? { ligne_id: choisie, variante_id: voulue === "autre" ? null : voulue || null, quantite: combien || 1 } : {}) });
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
  // Deux housses achetées : une, ou les deux ? (bêta, Hajer H024). Rien de proposé d'office : il répond.
  // Il règle sa commande plus tard : l'écart suit, rien ne se paie à la remise de la pièce.
  const resteDu = s.reglement ? resteDe(s.reglement, s.total_millimes ?? 0) : null;
  const reste = choisie ? s.echange_possible?.restes?.[choisie.id] ?? choisie.quantite ?? 1 : 1;
  const ecart = phraseEcartVersion(choix.find((v) => v.id === voulue)?.ecart_millimes, combien || 1, resteDu);
  // À écrire : un message, ou l'échange contre autre chose que ce qui est en stock.
  const libre = ouvert === "message" || (ouvert === "echange" && choisie !== undefined && (choix.length === 0 || voulue === "autre"));
  return (
    <form className="compte-dire-formulaire" aria-labelledby={`${id}-titre`} onSubmit={(e) => { e.preventDefault(); void dire(ouvert); }}>
      <p id={`${id}-titre`} className="compte-dire-titre">{f.titre}</p>
      <p>{(s.reponse_ou ? x.auSuivi[ouvert]?.[s.reponse_ou] : undefined) ?? f.texte}{ouvert === "relance" && s.annulable_apres_relance && !s.annulable ? ` ${x.relance.ensuite}` : ""}</p>
      {ouvert === "echange" ? (
        <>
          {echangeables.length > 1 ? (
            <div className="champ">
              <label htmlFor={`${id}-piece`}>{x.echange.quelle}</label>
              <select id={`${id}-piece`} value={ligne} required onChange={(e) => { setLigne(e.target.value); setVoulue(""); setCombien(0); }} autoFocus>
                <option value="" disabled>…</option>
                {echangeables.map((l) => <option key={l.id} value={l.id}>{l.produit_nom}{l.variante_libelle ? ` · ${l.variante_libelle}` : ""}</option>)}
              </select>
            </div>
          ) : <p className="legende">{echangeables[0]?.produit_nom}{echangeables[0]?.variante_libelle ? ` · ${echangeables[0].variante_libelle}` : ""}</p>}
          {reste > 1 ? (
            <div className="champ">
              <label htmlFor={`${id}-combien`}>{x.echange.combien} <span className="legende">{x.echange.combienSur(reste)}</span></label>
              <select id={`${id}-combien`} value={combien || ""} required onChange={(e) => setCombien(Number(e.target.value))}>
                <option value="" disabled>…</option>
                {Array.from({ length: Math.min(reste, 50) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </select>
            </div>
          ) : null}
          {choisie && choix.length ? (
            <div className="champ">
              <label htmlFor={`${id}-contre`}>{x.echange.contre}</label>
              <select id={`${id}-contre`} value={voulue} required onChange={(e) => setVoulue(e.target.value)}>
                <option value="" disabled>…</option>
                {choix.map((v) => <option key={v.id} value={v.id}>{v.libelle}</option>)}
                <option value="autre">{x.echange.autre}</option>
              </select>
              {ecart ? <p className="legende" role="status">{ecart}</p> : null}
            </div>
          ) : choisie ? <p className="legende">{x.echange.aucune}</p> : null}
        </>
      ) : null}
      <div className="champ">
        <label htmlFor={`${id}-mot`}>{f.mot} {libre ? null : <span className="legende">{x.facultatif}</span>}</label>
        <textarea id={`${id}-mot`} rows={amorce ? 4 : ouvert === "message" ? 3 : 2} maxLength={500} value={mot} required={libre} placeholder={f.exemple} onChange={(e) => setMot(e.target.value)} autoFocus={ouvert !== "echange"} />
      </div>
      {telephone ? <p className="legende">{x.sansCompte}</p> : null}
      {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
      <div className="compte-supprimer-actions">
        <button type="submit" className="btn btn-primaire" disabled={envoi} aria-busy={envoi || undefined}>{envoi ? x.enCours : f.envoyer}</button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(null); setRefus(null); }}>{x.annuler}</button>
      </div>
    </form>
  );
}

/** « Annuler ma commande » : tant qu'elle n'est pas confirmée, si la boutique l'a permis (réglage
 *  commande.annulation_client) ou si elle laisse sa relance un jour sans réponse. Une confirmation d'abord,
 *  puis la commande se relit : le stock revient, le journal le trace. `telephone` : au suivi, sans compte,
 *  c'est une demande que la boutique applique après avoir rappelé (/commande/annuler) ; sinon, la session
 *  (public.annuler_ma_commande). */
export function AnnulerMaCommande({ boutiqueId, numero, telephone, surAnnulation }: { boutiqueId?: string; numero: string; telephone?: string; surAnnulation: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const x = telephone ? { ...t.compte.annuler, ...t.compte.annuler.demander } : t.compte.annuler;
  async function annuler() {
    setEnvoi(true);
    setRefus(null);
    const r: { ok?: boolean; raison?: string } | null = telephone
      ? await fetch("/commande/annuler", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ numero, telephone }) })
          .then((y) => y.json() as Promise<{ ok: boolean; raison?: string }>).catch(() => null)
      : ((await supabaseNavigateur().rpc("annuler_ma_commande", { p_boutique_id: boutiqueId, p_numero: numero })).data as { ok?: boolean; raison?: string } | null);
    setEnvoi(false);
    if (!r?.ok) {
      setRefus(x.refus[r?.raison ?? "erreur"] ?? x.refus.erreur);
      return;
    }
    if (!telephone) previensEquipe();
    surAnnulation();
  }
  if (!ouvert) {
    return (
      <p className="compte-annuler legende">
        <button type="button" className="btn-lien" onClick={() => setOuvert(true)}>{x.ouvrir}</button>
      </p>
    );
  }
  return (
    <div className="compte-annuler compte-annuler-ouvert" role="group" aria-label={x.ouvrir}>
      <p>{x.texte}</p>
      {refus ? <p className="tunnel-alerte" role="alert">{refus}</p> : null}
      <div className="compte-supprimer-actions">
        <button type="button" className="btn btn-second compte-supprimer-oui" disabled={envoi} aria-busy={envoi || undefined} onClick={() => void annuler()}>
          {envoi ? x.enCours : x.confirmer}
        </button>
        <button type="button" className="btn btn-second" disabled={envoi} onClick={() => { setOuvert(false); setRefus(null); }}>{x.garder}</button>
      </div>
    </div>
  );
}
