"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formateMontant, formatePrix } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { compteDuVersement, ditFraisProposes, joursDepuis, lisBordereau, refusDuVersement, ditSansEncaisser, type ColisARecevoir, type FraisProposes } from "@/lib/gestion/encaissements";
import { enNombre } from "@/lib/gestion/mots";
import { moisFini } from "@/lib/gestion/livree-le";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   UN VERSEMENT D'UN LIVREUR — rapprocher son bordereau des colis livrés.

   On part de rien : aucun colis coché, aucun montant. C'est le contrôle :
   le commerçant coche ce que couvre le bordereau, tape ce qu'il a reçu, et
   l'écart se lit (« −15,000 TND » si le livreur a retenu des frais ou
   oublié un colis). Ce qu'il garde par colis se dit une fois : le versement
   suivant le propose déjà, et l'écart ne montre plus que l'argent qui manque
   (bêta, Slim S013). Proposer « tout, le compte est bon » le faisait valider
   sans rien vérifier.

   Pour aller vite avec beaucoup de colis :
     · les colis rangés par semaine de livraison, chacune avec son total et
       sa case (un livreur reverse d'ordinaire « la semaine passée ») ;
     · « Livrés jusqu'au … » : tout ce qui est livré jusqu'à cette date ;
     · « Coller les numéros du bordereau » : en une fois ;
     · la saisie et « Enregistrer » restent au bas de l'écran pendant qu'on
       descend la liste.

   Ce qu'il a porté sans rien encaisser (déjà payé, compte pro, échange,
   refusé) se coche à part, pour 0, s'il en compte la course ; et ce qui n'est
   pas « par colis » va dans « Autres frais », avec sa raison (alpha, Nadia
   N109, Mourad N096 : il fallait écrire 5,500 au lieu de 5,000). Le prix
   proposé compte aussi ceux qu'on ne cochait pas encore (N115).

   Un formulaire HTML ordinaire (la base recalcule tout). Envoyé en place
   (Retours.tsx), le versement enregistré remet le formulaire à zéro.
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "short", timeZone: "Africa/Tunis" });
const JOUR_LONG = dateFr({ day: "numeric", month: "long", timeZone: "UTC" });
const ISO = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });

/** Le lundi de la semaine d'une date (AAAA-MM-JJ, à l'heure de Tunis). */
function lundi(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(`${ISO.format(new Date(iso))}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function FormVersement({
  action,
  transporteur,
  commandes,
  sansEncaisser = [],
  fraisColis = null,
  proposes = null,
  aujourdhui,
  maintenant,
}: {
  action: string;
  transporteur: string | null;
  commandes: ColisARecevoir[];
  /** Portés sans rien à encaisser, dans aucun versement. */
  sansEncaisser?: ColisARecevoir[];
  /** Ce qu'il garde par colis, dit à son dernier versement. */
  fraisColis?: number | null;
  /** … et d'où vient ce prix. */
  proposes?: FraisProposes | null;
  /** AAAA-MM-JJ, à l'heure de Tunis : la date proposée, et la plus tardive. */
  aujourdhui: string;
  /** L'heure du rendu serveur (ms) : les « il y a N j » ne bougent pas à l'hydratation. */
  maintenant: number;
}) {
  const id = useId();
  const [coches, setCoches] = useState<Set<string>>(() => new Set());
  const [saisi, setSaisi] = useState("");
  const [garde, setGarde] = useState(fraisColis === null ? "" : formateMontant(fraisColis));
  const [autres, setAutres] = useState<string | null>(null);
  const [le, setLe] = useState(aujourdhui);
  const [jusquAu, setJusquAu] = useState("");
  const [coller, setColler] = useState<string | null>(null);
  const [collage, setCollage] = useState<ReturnType<typeof lisBordereau> | null>(null);
  // Ce qui a été lu, et surtout ce qui ne l'a pas été : au téléphone, la barre du versement, qui paraît au même moment, le couvrait.
  const refCollage = useRef<HTMLDivElement>(null);
  useEffect(() => { refCollage.current?.scrollIntoView({ block: "nearest" }); }, [collage]);

  // Les semaines, la plus ancienne d'abord (l'ordre de la liste).
  const semaines = useMemo(() => {
    const m = new Map<string, ColisARecevoir[]>();
    for (const c of commandes) {
      const k = lundi(c.livree_le);
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()].map(([debut, colis]) => ({ debut, colis, total: colis.reduce((s, c) => s + c.total_millimes, 0) }));
  }, [commandes]);

  const attendu = commandes.filter((c) => coches.has(c.numero)).reduce((s, c) => s + c.total_millimes, 0);
  const recu = saisi.trim() ? millimes(saisi) : null;
  const lisible = recu !== null && !Number.isNaN(recu);
  const n = coches.size;
  const parColis = garde.trim() ? millimes(garde) : null;
  const gardeLisible = parColis === null || !Number.isNaN(parColis);
  const enPlus = autres?.trim() ? millimes(autres) : null;
  const enPlusLisible = enPlus === null || !Number.isNaN(enPlus);
  const { frais, aRendre, ecart } = compteDuVersement(attendu, n, gardeLisible ? parColis : null, lisible ? recu : null, enPlusLisible ? enPlus ?? 0 : 0);
  // Il a rendu au client plus qu'il n'a touché (un échange), ou ses frais dépassent ce qu'il a encaissé : c'est la boutique qui
  // lui doit, la base refuse ce versement seul.
  const jeLuiDois = n > 0 && aRendre < 0;
  // Un bouton gris dit pourquoi : « abc », « −5 » (alpha, Nadia N115).
  const refus = refusDuVersement({ garde, autres: autres ?? "", recu: saisi });
  const provenance = ditFraisProposes(proposes, formateMontant);
  const tous = commandes.every((c) => coches.has(c.numero));
  const fini = moisFini(le, aujourdhui);

  const aRevoir = Boolean(collage && (collage.inconnus.length || collage.ambigus.length || collage.perdus.length));

  const poser = (numeros: string[], oui: boolean) =>
    setCoches((avant) => {
      const apres = new Set(avant);
      for (const x of numeros) {
        if (oui) apres.add(x);
        else apres.delete(x);
      }
      return apres;
    });

  function jusqua(date: string) {
    setJusquAu(date);
    setCollage(null);
    if (!date) return;
    setCoches(new Set(commandes.filter((c) => c.livree_le && ISO.format(new Date(c.livree_le)) <= date).map((c) => c.numero)));
  }

  function colle(texte: string) {
    const lu = lisBordereau(texte, [...commandes, ...sansEncaisser].map((c) => c.numero));
    setCoches(new Set(lu.trouves));
    setCollage(lu);
    setColler(null);
  }

  return (
    <form method="post" action={action} className="ec-form" data-actif={n > 0 ? "" : undefined}
          onReset={() => { setCoches(new Set()); setSaisi(""); setAutres(null); setLe(aujourdhui); setJusquAu(""); setCollage(null); }}>
      <input type="hidden" name="transporteur" value={transporteur ?? ""} />

      <div className="ec-outils" role="group" aria-label="Choisir les colis du versement">
        <label className="ec-tout">
          <input
            type="checkbox"
            checked={tous}
            ref={(el) => { if (el) el.indeterminate = !tous && commandes.some((c) => coches.has(c.numero)); }}
            onChange={() => poser(commandes.map((c) => c.numero), !tous)}
          />
          Tout cocher
        </label>
        <label className="ec-jusqua">
          <span>Livrés jusqu&apos;au</span>
          <input type="date" value={jusquAu} max={aujourdhui} onChange={(e) => jusqua(e.target.value)} />
        </label>
        <button type="button" className="btn btn-second btn-petit" aria-expanded={coller !== null}
                onClick={() => setColler(coller === null ? "" : null)}>
          Coller les numéros du bordereau
        </button>
      </div>
      {coller !== null ? (
        <div className="ec-coller">
          <label htmlFor={`${id}-coller`}>Les numéros du bordereau, tels quels, entiers ou courts (« 36 ») : les noms, les téléphones et les montants sont laissés de côté.</label>
          <textarea id={`${id}-coller`} rows={3} value={coller} onChange={(e) => setColler(e.target.value)}
                    placeholder={`${commandes[0]?.numero ?? "DWT-2026-00128"}, ${commandes[1]?.numero ?? "DWT-2026-00130"}…`} autoFocus />
          <div className="ec-coller-gestes">
            <button type="button" className="btn btn-primaire btn-petit" onClick={() => colle(coller)} disabled={!coller.trim()}>Cocher ces colis</button>
            <button type="button" className="btn btn-second btn-petit" onClick={() => setColler(null)}>Fermer</button>
          </div>
        </div>
      ) : null}
      {collage ? (
        <div className={`message ${collage.trouves.length && !aRevoir ? "message-succes" : "message-attention"} ec-collage`} role="status" ref={refCollage}>
          <div>
            <p>
              {collage.trouves.length === 0 && !aRevoir ? "Aucun numéro de commande lu dans ce texte." : `${enNombre(collage.trouves.length)} colis coché${collage.trouves.length > 1 ? "s" : ""}.`}
              {collage.courts.length ? ` ${collage.courts.map(([lu, n]) => `« ${lu} » est ${n}`).join(", ")}.` : ""}
            </p>
            {collage.inconnus.length ? <p>Pas dans la liste de ce livreur : {collage.inconnus.join(", ")} (déjà rapproché, ou d&apos;un autre livreur).</p> : null}
            {collage.ambigus.length ? <p>Plusieurs colis de la liste finissent par {collage.ambigus.join(", ")} : cochez le bon vous-même.</p> : null}
            {collage.perdus.length ? (
              <p>
                Pas compris, à cocher vous-même : {collage.perdus.slice(0, 3).map((l) => `« ${l.length > 60 ? `${l.slice(0, 60)}…` : l} »`).join(", ")}
                {collage.perdus.length > 3 ? `, et ${enNombre(collage.perdus.length - 3)} autre${collage.perdus.length > 4 ? "s" : ""} ligne${collage.perdus.length > 4 ? "s" : ""}` : ""}.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {semaines.map((s) => {
        const numeros = s.colis.map((c) => c.numero);
        const nCoches = numeros.filter((x) => coches.has(x)).length;
        // Ce que la boutique doit au livreur (un échange rendu) n'est pas un reversement en retard (alpha, Nadia N111).
        const ancien = s.total > 0 && joursDepuis(s.colis[0]?.livree_le ?? null, maintenant) >= 14;
        const nom = `Semaine du ${JOUR_LONG.format(new Date(`${s.debut}T12:00:00Z`))}`;
        return (
          <section key={s.debut} className="ec-semaine" aria-label={nom}>
            <label className="ec-semaine-tete" data-ancien={ancien ? "" : undefined}>
              <input type="checkbox" checked={nCoches === numeros.length}
                     ref={(el) => { if (el) el.indeterminate = nCoches > 0 && nCoches < numeros.length; }}
                     onChange={() => poser(numeros, nCoches !== numeros.length)} />
              <span className="ec-semaine-nom">
                <b>{nom}</b>
                <span className="discret">{s.colis.length} colis{ancien ? " · reversement en retard" : ""}</span>
              </span>
              <span className="ec-semaine-total tabular-nums">{formateMontant(s.total)} <span className="discret">TND</span></span>
            </label>
            <ul className="ec-colis">
              {s.colis.map((c) => {
                const j = joursDepuis(c.livree_le, maintenant);
                return (
                  <li key={c.numero}>
                    <label className="ec-colis-ligne" data-coche={coches.has(c.numero) ? "" : undefined}>
                      <input type="checkbox" name="numeros" value={c.numero} checked={coches.has(c.numero)} onChange={() => poser([c.numero], !coches.has(c.numero))} />
                      <span className="ec-colis-qui">
                        <b className="tabular-nums">{c.numero}</b>
                        <span>{c.client}{c.ville ? ` · ${c.ville}` : ""}</span>
                        {c.rendu_millimes ? <span className="ec-colis-entier">Échange : {formatePrix(c.rendu_millimes)} rendus au client</span> : null}
                      </span>
                      <span className="ec-colis-quand" data-ancien={j >= 14 && c.total_millimes > 0 ? "" : undefined}>
                        {c.livree_le ? `livré le ${JOUR.format(new Date(c.livree_le))}` : "livré"}
                        {j >= 1 ? <span className="discret"> · il y a {j} j</span> : null}
                      </span>
                      <span className="ec-colis-montant tabular-nums">{formateMontant(c.total_millimes)} <span className="discret">TND</span></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {sansEncaisser.length ? (
        <section className="ec-semaine ec-sans-rien" aria-label="Portés sans rien à encaisser">
          <label className="ec-semaine-tete">
            <input type="checkbox" checked={sansEncaisser.every((c) => coches.has(c.numero))}
                   ref={(el) => { if (el) el.indeterminate = sansEncaisser.some((c) => coches.has(c.numero)) && !sansEncaisser.every((c) => coches.has(c.numero)); }}
                   onChange={() => poser(sansEncaisser.map((c) => c.numero), !sansEncaisser.every((c) => coches.has(c.numero)))} />
            <span className="ec-semaine-nom">
              <b>Portés sans rien à encaisser</b>
              <span className="discret">{sansEncaisser.length} colis · cochez ceux dont il vous compte la course</span>
            </span>
            <span className="ec-semaine-total tabular-nums">{formateMontant(0)} <span className="discret">TND</span></span>
          </label>
          <ul className="ec-colis">
            {sansEncaisser.map((c) => (
              <li key={c.numero}>
                <label className="ec-colis-ligne" data-coche={coches.has(c.numero) ? "" : undefined}>
                  <input type="checkbox" name="numeros" value={c.numero} checked={coches.has(c.numero)} onChange={() => poser([c.numero], !coches.has(c.numero))} />
                  <span className="ec-colis-qui">
                    <b className="tabular-nums">{c.numero}</b>
                    <span>{c.client}{c.ville ? ` · ${c.ville}` : ""}</span>
                  </span>
                  <span className="ec-colis-quand">{ditSansEncaisser(c)}{c.livree_le ? <span className="discret"> · {JOUR.format(new Date(c.livree_le))}</span> : null}</span>
                  <span className="ec-colis-montant tabular-nums">{formateMontant(0)} <span className="discret">TND</span></span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="ec-bas">
        <div className="ec-saisie">
          <div className="champ">
            <label htmlFor={`${id}-garde`}>Il garde, par colis <span className="facultatif">TND</span></label>
            <input id={`${id}-garde`} className="tabular-nums" name="frais_colis" inputMode="decimal" autoComplete="off" placeholder="ses frais : 7,000"
                   value={garde} onChange={(e) => setGarde(e.target.value)} aria-invalid={gardeLisible ? undefined : true} aria-describedby={`${id}-bilan`} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-recu`}>Montant reçu <span className="facultatif">TND</span></label>
            <input id={`${id}-recu`} className="tabular-nums" name="recu" inputMode="decimal" autoComplete="off" required
                   placeholder={jeLuiDois ? "rien à recevoir" : attendu ? `à rendre : ${formateMontant(aRendre)}` : "cochez d'abord les colis"}
                   value={saisi} onChange={(e) => setSaisi(e.target.value)} aria-invalid={recu === null || lisible ? undefined : true} aria-describedby={`${id}-bilan`} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-le`}>Reçu le</label>
            <input id={`${id}-le`} type="date" name="recu_le" value={le} onChange={(e) => setLe(e.target.value)} max={aujourdhui} required />
          </div>
          <div className="champ ec-reference">
            <label htmlFor={`${id}-ref`}>Référence <span className="facultatif">(facultatif)</span></label>
            <input id={`${id}-ref`} name="reference" maxLength={80} placeholder="N° du virement, du bordereau…" />
          </div>
          {provenance && proposes ? (
            <p className="aide ec-provenance">
              {provenance}{" "}
              {garde === formateMontant(proposes.dit) ? <button type="button" className="btn-lien" onClick={() => setGarde(formateMontant(proposes.par_colis))}>Mettre {formateMontant(proposes.par_colis)}</button>
                : <button type="button" className="btn-lien" onClick={() => setGarde(formateMontant(proposes.dit))}>Remettre {formateMontant(proposes.dit)}</button>}
            </p>
          ) : null}
          {autres === null ? (
            <button type="button" className="btn btn-fantome btn-petit ec-autres" onClick={() => setAutres("")}>Il garde autre chose : retour d&apos;un colis refusé…</button>
          ) : (
            <>
              <div className="champ">
                <label htmlFor={`${id}-autres`}>Autres frais <span className="facultatif">TND</span></label>
                <input id={`${id}-autres`} className="tabular-nums" name="autres_frais" inputMode="decimal" autoComplete="off" placeholder="8,000" autoFocus
                       value={autres} onChange={(e) => setAutres(e.target.value)} aria-invalid={enPlusLisible ? undefined : true} aria-describedby={`${id}-bilan`} />
              </div>
              <div className="champ ec-raison">
                <label htmlFor={`${id}-raison`}>Pour quoi</label>
                <input id={`${id}-raison`} name="autres_raison" maxLength={120} required={Boolean(enPlus)} placeholder="retour d'un colis refusé" />
              </div>
            </>
          )}
        </div>
        <div className="ec-pied">
          <p id={`${id}-bilan`} className="ec-bilan" aria-live="polite">
            {refus ? <span className="ec-refus">{refus}</span> : jeLuiDois ? (
              <span className="ec-du">{attendu >= 0
                ? <>Ses frais dépassent ce qu&apos;il a encaissé : vous lui devez <b className="tabular-nums">{formateMontant(-aRendre)} TND</b></>
                : <>Vous lui devez <b className="tabular-nums">{formateMontant(-attendu)} TND</b>{frais ? <>, <b className="tabular-nums">{formateMontant(-aRendre)} TND</b> avec ses frais</> : null}</>} : cochez {n > 1 ? "ces colis" : "ce colis"} avec ses prochains, la somme s&apos;en déduit.</span>
            ) : (<>
            <span>{n} colis · attendu <b className="tabular-nums">{formateMontant(attendu)}</b></span>
            {frais ? <span>ses frais <b className="tabular-nums">−{formateMontant(frais)}</b> · à rendre <b className="tabular-nums">{formateMontant(aRendre)}</b></span> : null}
            <span>Reçu <b className="tabular-nums">{lisible ? formateMontant(recu) : "—"}</b></span>
            <span className="ec-ecart" data-sens={n === 0 || ecart === null ? "attente" : ecart === 0 ? "nul" : ecart < 0 ? "moins" : "plus"}>
              {n === 0 ? "Cochez les colis du bordereau" : ecart === null ? "Tapez le montant reçu" : ecart === 0 ? "Le compte est bon" : ecart < 0 && (parColis !== null || enPlus) ? `Il manque ${formateMontant(-ecart)} TND` : `Écart ${ecart > 0 ? "+" : ""}${formateMontant(ecart)} TND`}
            </span>
            </>)}
            {fini && n > 0 ? <span className="jl-mois">{fini.replace(/^./, (x) => x.toUpperCase())} est fini : les frais de ce versement y compteront, et son bilan change.</span> : null}
          </p>
          <button type="submit" className="btn btn-primaire" disabled={n === 0 || jeLuiDois || !lisible || !gardeLisible || !enPlusLisible}>
            Enregistrer le versement{n > 0 ? ` (${n} colis)` : ""}
          </button>
        </div>
      </div>
    </form>
  );
}
