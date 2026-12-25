import { Icone } from "@/components/console/Icone";
import { AvoirADonner, type AQui } from "@/components/console/AvoirADonner";
import { CompteRendu } from "@/components/console/CompteRendu";
import { Confirmation } from "@/components/console/Confirmation";
import { MontantRendu } from "@/components/console/MontantRendu";
import { formateMontant, valeurRendue, type LigneRendue } from "@/lib/prix";
import { Liste } from "@/components/console/Liste";
import { RAISONS_RETOUR } from "@/lib/gestion/retours";
import { dateFr } from "@/lib/dates";
import { jourTunis } from "@/lib/console/libelles";
import { choixDeRendre, deduitDe, direRendu, libelleRendre, modesDeRendre, parAvoirDe, plafondRendu, sortiDe, toutEnAvoir, type PeutRendre } from "@/lib/gestion/rendre";
import type { Reprise } from "@/lib/gestion/reprise";

/* ============================================================================
   LE RETOUR D'UN CLIENT — sur une commande livrée : les pièces qui reviennent,
   pourquoi, et si elles sont remises en vente. Remise en vente : le stock
   remonte, au journal, lié à la commande. Abîmée : on le note, le stock ne
   bouge pas. Et ce qui est rendu au client (espèces, virement, avoir) :
   déduit du livré partout — tableau de bord, marges, fiche du client (revue
   de Luna n° 2, P1). Contre une autre pièce : c'est un échange
   (EchangeClient.tsx), qui demande laquelle.
   Un formulaire ordinaire (il marche sans JavaScript) : q_<ligne> la quantité
   qui revient, v_<ligne> coché si elle est remise en vente.
   ========================================================================== */

export type RetoursCommande = {
  possible: boolean;
  total_millimes: number;
  rembourse_millimes: number;
  /** Ce que valent ses articles pour le client : l'argent, plus les pièces rendues contre eux (un échange). */
  valeur_millimes: number;
  /** Ce qu'on peut encore lui rendre ici, ses échanges comptés (…_rendre_apres_un_echange) ; absent d'une base d'avant. */
  plafond_millimes?: number;
  /** La part de la commande que le client a réglée avec un avoir : elle vaut de l'argent. */
  par_avoir_millimes?: number;
  /** Il règle plus tard, ou la vente d'origine : ce qu'on peut lui rendre (lib/gestion/rendre.ts). */
  rendre?: PeutRendre | null;
  lignes: { ligne_id: string; nom: string; libelle: string | null; sku: string | null; quantite: number; prix_unitaire_millimes: number; valeur_millimes: number; retournees: number; en_catalogue: boolean }[];
  retours: { nom: string; libelle: string | null; quantite: number; remis_en_stock: boolean; raison: string; note: string | null; le: string; auteur: string | null;
    /** Rendue contre une autre pièce : la commande d'échange qui porte celle-ci (Echanges.tsx la raconte). */
    echange?: string }[];
  /** Les caisses d'où peuvent sortir des espèces (null : la boutique ne vend pas au magasin), et celle d'office : un lieu, « oui » (la seule), ou aucune. */
  caisses?: { id: string | null; nom: string | null }[] | null;
  caisse_d_office?: string | null;
  remboursements: { montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number; mode: string; le: string; auteur: string | null; echange?: string;
    /** Des espèces : sorties d'une caisse (…_caisse_du_magasin), et laquelle quand il y en a plusieurs. */
    de_la_caisse?: boolean; caisse?: string | null;
    /** Le jour où elles en sont sorties, si ce n'est pas celui du remboursement (…_tiroir_du_magasin). */
    sortie_le?: string | null;
    /** Le code donné au client pour un avoir (…_restes_relecture) : à taper au moment de commander, ou à dire à la boutique (…_avoir_au_comptoir). */
    avoir?: { code: string; fin: string | null; solde_millimes: number } | null }[];
};

/** Ce qui est rendu au client avec le retour. */
const REMBOURSER = {
  especes: "Remboursé en espèces",
  carte: "Remboursé sur sa carte",
  virement: "Remboursé par virement",
  avoir: "Un avoir : un code à donner au client, valable un an, en une ou plusieurs commandes",
};

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const HEURE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/** Le jour d'un moment, à Tunis, pour un champ date. */
const JOUR_CHAMP = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
const jourDe = (le: string) => JOUR_CHAMP.format(new Date(le));

/** D'où sortent les espèces rendues : une caisse du magasin, ou le livreur, une poche, ailleurs (alpha, Mourad N073). */
function ListeCaisses({ caisses, choisie, id }: { caisses: { id: string | null; nom: string | null }[]; choisie: string; id: string }) {
  return (
    <Liste id={id} name="caisse" defaultValue={choisie}>
      {caisses.map((c) => <option key={c.id ?? "oui"} value={c.id ?? "oui"}>{c.nom ? `La caisse de ${c.nom}` : "La caisse du magasin"}</option>)}
      <option value="">Le livreur, ou ailleurs</option>
    </Liste>
  );
}

/** Le dernier retour, s'il s'annule encore (24 heures, rien d'engagé après ; migration …_annuler_retour). */
export type RetourAnnulable = {
  possible: boolean; raison?: string | null; id?: string; jusqu_a?: string;
  pieces?: number; remises?: number; rendu_millimes?: number; deduit_millimes?: number; mode?: string;
};

/** Enregistré par erreur : l'annuler, ou dire pourquoi on ne peut plus. */
function AnnulerRetour({ action, a }: { action: string; a: RetourAnnulable }) {
  if (!a.id || (!a.possible && (!a.raison || a.raison.startsWith("Plus de 24 heures")))) return null;
  if (!a.possible) return <p className="aide bo-retour-annuler">Le dernier retour ne s&apos;annule plus : {a.raison ? `${a.raison.charAt(0).toLowerCase()}${a.raison.slice(1)}` : null}</p>;
  const pieces = a.pieces ?? 0;
  const remises = a.remises ?? 0;
  const deduit = a.deduit_millimes ?? 0;
  const rendu = (a.rendu_millimes ?? 0) - deduit;
  return (
    <div className="bo-retour-annuler">
      <p className="aide">Enregistré par erreur ? Le dernier retour s&apos;annule jusqu&apos;à {a.jusqu_a ? HEURE.format(new Date(a.jusqu_a)) : "demain"}.</p>
      <Confirmation
        id="annuler-retour"
        declencheur={<><Icone nom="defaire" taille={14} /> Annuler ce retour</>}
        classeDeclencheur="btn btn-second btn-petit"
        titre="Annuler le dernier retour ?"
        texte={<>
          {pieces} pièce{pieces > 1 ? "s" : ""} ne compte{pieces > 1 ? "nt" : ""} plus comme revenue{pieces > 1 ? "s" : ""}
          {remises ? <>, {remises > 1 ? `les ${remises} remises en vente ressortent` : "celle remise en vente ressort"} du stock</> : null}
          {deduit ? <> ; les {formateMontant(deduit)} TND déduits, il les doit de nouveau</> : null}
          {rendu ? <> ; les {formateMontant(rendu)} TND rendus reviennent dans le livré</> : null}.
          {" "}Un avoir SkanFact pas encore parti s&apos;efface avec lui. L&apos;historique de la commande le garde.
          {rendu ? <> Si l&apos;argent a vraiment été donné au client, il ne revient pas tout seul : seul votre registre est corrigé.</> : null}
        </>}
        action={action}
        champs={{ action: "annuler-retour", retour_id: a.id }}
        bouton="Oui, annuler le retour"
      />
    </div>
  );
}

export function RetourClient({ action, retours, peutRetourner, a, numero, annulable = null, erreur = null, demandees: souhaitees = null, reprise = null, aPorter = 0 }: { action: string; retours: RetoursCommande; peutRetourner: boolean;
  /** À qui envoyer l'avoir, et pour quelle commande. */
  a: AQui; numero: string;
  /** Ce que le client a demandé de rendre en se rétractant (ligne → pièces) : le formulaire s'ouvre rempli (bêta, Hajer H031). */
  demandees?: Record<string, number> | null;
  /** Le livreur est allé la reprendre (…_reprise) : les pièces, le motif et l'argent remis sont déjà connus. */
  reprise?: Reprise | null;
  /** L'écart d'un échange pas encore livré : le livreur le remettra au client (lib/gestion/echange.ts, enChemin). */
  aPorter?: number; annulable?: RetourAnnulable | null; erreur?: string | null }) {
  const restantes = retours.lignes.filter((l) => l.quantite - l.retournees > 0);
  const demandees = reprise ? Object.fromEntries(reprise.pieces.map((p) => [p.ligne_id, p.quantite])) : souhaitees;
  const resteARendre = retours.valeur_millimes - retours.rembourse_millimes;
  const revenues = retours.retours.filter((r) => !r.echange);
  const rendus = retours.remboursements.filter((r) => !r.echange && (r.montant_millimes > 0 || r.mode === "echange"));
  const caisses = retours.caisses ?? [];
  // La caisse se corrige sur les dernières espèces rendues, échange compris (gestion_sortie_caisse).
  const dernieres = retours.remboursements.filter((r) => r.mode === "especes" && r.montant_millimes > 0).sort((x, y) => y.le.localeCompare(x.le))[0];
  const peut = retours.rendre ?? null;
  const parAvoir = parAvoirDe(peut, retours.par_avoir_millimes ?? 0);
  const surMontant = Boolean(erreur && /montant|On ne rend|rendez|réglé|déduisez/i.test(erreur));
  const revient = (l: (typeof restantes)[number]) => Math.min(demandees?.[l.ligne_id] ?? (!demandees && restantes.length === 1 ? 1 : 0), l.quantite - l.retournees);
  // (la valeur d'une ligne est déjà ce qu'il a payé, sa part de la remise en moins)
  const rendue = (l: (typeof restantes)[number]): LigneRendue => ({ valeur: l.valeur_millimes, quantite: l.quantite, deja: l.retournees });
  const valeur = restantes.reduce((s, l) => s + valeurRendue(rendue(l), revient(l)), 0);
  // Un seul article qui revient : sa valeur est proposée, et ce qu'il doit encore s'en déduit (CompteRendu le dit).
  // Ce qu'on peut encore rendre ici : une pièce échangée a emporté sa valeur dans l'échange (…_rendre_apres_un_echange).
  const plafond = retours.plafond_millimes ?? resteARendre;
  const aRendre = Math.min(valeur, plafond);
  const propose = reprise?.a_rendre_millimes || (modesDeRendre(peut).length && aRendre > 0 ? aRendre : 0);
  const permis = choixDeRendre(peut, propose);
  const modes: [string, string][] = [...permis.map((m): [string, string] => [m, libelleRendre(peut, m, REMBOURSER)]), ["aucun", "Rien n'est rendu"]];
  const depart = (reprise?.a_rendre_millimes && permis.includes("especes") ? "especes" : modesDeRendre(peut, propose || null)[0]) ?? modes[0][0];
  const auPlus = Math.min(plafond, plafondRendu(peut) ?? Infinity);
  const deduits = retours.remboursements.reduce((s, r) => s + deduitDe(r), 0);
  const porte = Math.min(aPorter, retours.rembourse_millimes - deduits);
  const sortis = retours.rembourse_millimes - deduits - porte;
  const dits = [
    deduits > 0 ? `${formateMontant(deduits)} TND déduits de ce qu'il devait` : "",
    sortis > 0 ? `${formateMontant(sortis)} TND rendus au client` : "",
    porte > 0 ? `${formateMontant(porte)} TND à rendre par le livreur` : "",
  ].filter(Boolean);
  return (
    <div className="bo-retour-client">
      {revenues.length || rendus.length ? (
        <ul className="bo-retours" role="list" aria-label="Pièces revenues">
          {revenues.map((r, i) => (
            <li key={i}>
              <Icone nom="rendre" taille={14} />
              <span>
                <b>{r.quantite} × {r.nom}{r.libelle ? ` · ${r.libelle}` : ""}</b>{" "}
                {r.remis_en_stock ? "revenue, remise en vente" : "revenue, pas remise en vente"}
                <span className="discret">
                  {" · "}{RAISONS_RETOUR.find(([c]) => c === r.raison)?.[1] ?? r.raison}{r.note ? ` : ${r.note}` : ""}
                  {" · "}{JOUR.format(new Date(r.le))}{r.auteur ? `, ${r.auteur}` : ""}
                </span>
              </span>
            </li>
          ))}
          {rendus.map((r, i) => (
            <li key={`r${i}`} className="bo-rendu">
              <Icone nom="billet" taille={14} />
              <span>
                <b>{r.mode === "echange" ? "Échangé contre une autre pièce" : direRendu(r)}</b>
                {r.mode === "especes" && caisses.length ? <span className="discret">{r.de_la_caisse ? `, de la caisse${r.caisse ? ` de ${r.caisse}` : ""}${r.sortie_le ? ` le ${JOUR.format(new Date(`${r.sortie_le}T12:00:00`))}` : ""}` : ", pas de la caisse"}</span> : null}
                <span className="discret">{" · "}{JOUR.format(new Date(r.le))}{r.auteur ? `, ${r.auteur}` : ""}</span>
                {r === dernieres && caisses.length && peutRetourner ? (
                  <>{" "}<Confirmation
                    id="sortie-caisse" declencheur="Changer la caisse" classeDeclencheur="bo-lien-geste" titre="D'où sortent ces espèces ?"
                    texte={`${formateMontant(sortiDe(r))} TND rendus au client : la caisse choisie les compte en moins, le jour où vous les lui avez donnés.`}
                    action={action} champs={{ action: "sortie-caisse" }} bouton="Enregistrer" classeBouton="btn btn-primaire btn-petit"
                  >
                    <div className="champ"><label htmlFor="sortie-caisse-liste">Elles sortent de</label>
                      <ListeCaisses id="sortie-caisse-liste" caisses={caisses} choisie={r.de_la_caisse ? caisses.find((c) => c.nom === (r.caisse ?? null))?.id ?? "oui" : ""} /></div>
                    <div className="champ"><label htmlFor="sortie-caisse-le">Données au client le</label>
                      <input id="sortie-caisse-le" type="date" name="caisse_le" defaultValue={r.sortie_le ?? jourDe(r.le)} min={jourDe(r.le)} max={jourTunis()} aria-describedby="sortie-caisse-aide" />
                      <p className="aide" id="sortie-caisse-aide">Le jour où l&apos;argent a quitté la caisse, s&apos;il n&apos;est pas parti tout de suite. Votre TVA et vos marges ne changent pas.</p></div>
                  </Confirmation></>
                ) : null}
                {r.avoir ? <AvoirADonner avoir={r.avoir} montant={sortiDe(r)} a={a} commande={numero} /> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {annulable ? <AnnulerRetour action={action} a={annulable} /> : null}
      {retours.rembourse_millimes > 0 ? (
        <p className="aide bo-rendu-total">
          {dits.length > 1 ? `${dits.slice(0, -1).join(", ")} et ${dits.at(-1)}` : dits[0]} sur {formateMontant(retours.valeur_millimes)} : il reste {formateMontant(resteARendre)} TND dans vos chiffres (tableau de bord, marges, fiche du client).
        </p>
      ) : null}
      {peutRetourner && retours.possible && restantes.length ? (
        <details className="bo-pli bo-retour-pli" id="retour" open={erreur ? true : undefined}>
          <summary className="btn btn-second"><Icone nom="rendre" taille={15} /> Le client rapporte {retours.retours.length ? "une autre pièce" : "une pièce"} : la rembourser</summary>
          <form action={action} method="post" className="bo-retour-form">
            <input type="hidden" name="action" value="retour-client" />
            {/* Une erreur sur le montant se lit sous le montant (alpha, nadia N080 : elle était en haut, loin du champ). */}
            {erreur && !surMontant ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
            <p className="aide">Indiquez ce qui revient, puis ce que vous rendez au client. Contre une autre pièce, choisissez plutôt « Échanger une pièce ». Une pièce remise en vente retourne au stock ; une pièce abîmée est notée sans y revenir. Ce que vous rendez sort de vos chiffres (tableau de bord, marges, fiche du client).</p>
            {reprise ? <p className="aide"><b>Rempli d&apos;après la reprise du livreur</b> : corrigez si autre chose est revenu{reprise.a_rendre_millimes ? ", ou s'il n'a pas remis l'argent" : ""}.</p>
              : demandees ? <p className="aide"><b>Rempli d&apos;après sa rétractation</b> : corrigez si autre chose est revenu.</p> : null}
            <ul className="bo-retour-lignes" role="list">
              {restantes.map((l) => {
                const max = l.quantite - l.retournees;
                return (
                  <li key={l.ligne_id}>
                    <span className="bo-retour-nom">
                      <b>{l.nom}{l.libelle ? ` · ${l.libelle}` : ""}</b>
                      <span className="discret">{l.sku ? `${l.sku} · ` : ""}{max} livrée{max > 1 ? "s" : ""}{l.retournees ? `, ${l.retournees} déjà revenue${l.retournees > 1 ? "s" : ""}` : ""}</span>
                    </span>
                    <label className="bo-retour-qte">
                      <span>Revient</span>
                      {/* Une seule pièce possible : elle est déjà comptée, il reste à dire pourquoi. */}
                      <input name={`q_${l.ligne_id}`} type="number" inputMode="numeric" min={0} max={max} defaultValue={revient(l)} aria-label={`Pièces qui reviennent : ${l.nom}`} />
                    </label>
                    <label className="bo-retour-vente" title={l.en_catalogue ? undefined : "Sa fiche a été supprimée : la pièce ne peut plus être remise en vente"}>
                      <input type="checkbox" name={`v_${l.ligne_id}`} defaultChecked={l.en_catalogue} disabled={!l.en_catalogue} /> remettre en vente
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="bo-retour-bas">
              <label className="champ">
                <span>Pourquoi</span>
                <Liste name="raison" defaultValue={reprise?.raison ?? (demandees ? "avis" : "")} required title="Dites pourquoi la pièce revient.">
                  <option value="" disabled>Choisir un motif…</option>
                  {RAISONS_RETOUR.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
                </Liste>
              </label>
              <label className="champ">
                <span>Rendu au client</span>
                <Liste name="mode_remboursement" defaultValue={depart}>
                  {modes.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
                </Liste>
              </label>
              <label className="champ bo-retour-montant">
                <span>Montant rendu <span className="facultatif">(TND)</span></span>
                <MontantRendu name="montant_rendu" lignes={Object.fromEntries(restantes.map((l) => [l.ligne_id, rendue(l)]))} plafond={plafond} fige={Boolean(reprise?.a_rendre_millimes)} inputMode="decimal" autoComplete="off" maxLength={14} aria-invalid={surMontant ? true : undefined} autoFocus={surMontant ? true : undefined}
                       defaultValue={propose ? formateMontant(propose) : ""}
                       placeholder={`au plus ${formateMontant(auPlus)}`} aria-describedby={surMontant ? "bo-retour-montant-erreur bo-retour-montant-aide" : "bo-retour-montant-aide"} />
                {surMontant ? <span id="bo-retour-montant-erreur" className="champ-erreur" role="alert">{erreur}</span> : null}
                <span id="bo-retour-montant-aide" className="aide">{toutEnAvoir(peut) ? "Il l'a réglée avec un avoir : il redevient un avoir." : ""}{parAvoir > 0 && permis.includes("especes") && !toutEnAvoir(peut) ? ` Il en a réglé ${formateMontant(parAvoir)} TND avec un avoir : rendez plutôt cette part en avoir.` : ""} Laissé de côté quand rien n&apos;est rendu.</span>
              </label>
              <CompteRendu rendre={peut} ici={numero} montant="montant_rendu" mode="mode_remboursement" depart={{ montant: propose, mode: depart }} />
              {caisses.length && permis.includes("especes") ? (
                <div className="champ bo-retour-caisse">
                  <label htmlFor="retour-caisse">Les espèces sortent de</label>
                  <ListeCaisses id="retour-caisse" caisses={caisses} choisie={retours.caisse_d_office && caisses.some((c) => (c.id ?? "oui") === retours.caisse_d_office) ? retours.caisse_d_office : ""} />
                </div>
              ) : null}
              <label className="champ bo-retour-note">
                <span>Note <span className="facultatif">(facultatif)</span></span>
                <input name="note_retour" maxLength={300} placeholder="Talon décollé, deux jours après…" />
              </label>
              <button type="submit" className="btn btn-primaire">Enregistrer le retour</button>
            </div>
          </form>
        </details>
      ) : null}
    </div>
  );
}
