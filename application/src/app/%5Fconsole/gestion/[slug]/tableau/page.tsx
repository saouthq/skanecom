import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Compteur } from "@/components/console/Compteur";
import { Icone } from "@/components/console/Icone";
import { ObjectifMois } from "@/components/console/ObjectifMois";
import { AxeJours, BulleJour, bordDe } from "@/components/console/JourParJour";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_FIXER, type Objectif } from "@/lib/gestion/objectif";
import { formateMontant } from "@/lib/prix";
import { colisAnnules } from "@/lib/gestion/annuler-partie";
import { calculConfirmation, colisRefuses, sansLieu, delta, ditLivrees, duree, pourcent, ventilation, type ChiffresPeriode, type Synthese, type Tableau } from "@/lib/gestion/tableau";
import { COMPTES, REGLER } from "@/lib/gestion/roles";
import { PucesLieux } from "@/components/console/PucesLieux";
import { lieuDemande } from "@/lib/gestion/lieux";
import { canal as canalDe } from "@/lib/gestion/saisie";
import { etatAchats } from "@/lib/gestion/achats";
import { dateFr } from "@/lib/dates";

export const metadata: Metadata = { title: "Tableau de bord" };

/* ============================================================================
   LE TABLEAU DE BORD (B12) — « combien on a vendu, combien de colis sont
   revenus » : sur 7, 30 ou 90 jours, comparés à la période précédente.
   En tête, l'objectif du mois (…_objectif_mois.sql) ; puis quatre chiffres
   (encaissé, commandes, confirmation, refus) ; puis
   le jour par jour, les refus (d'où ils viennent, où ils se concentrent),
   et ce qui se vend. Chaque chiffre renvoie aux commandes qu'il compte.

   Pour la direction : propriétaire, administrateur, lecture. La base
   revérifie le rôle (…_tableau_de_bord.sql).
   ========================================================================== */

const PERIODES = [7, 30, 90] as const;
/** D'où vient un refus, en un mot (les jauges sont étroites). */
const ORIGINES: Record<string, string> = { client: "Le client", livreur: "Le livreur", injoignable: "Injoignable", autre: "Autre raison" };
const JOUR = dateFr({ day: "numeric", month: "short", timeZone: "UTC" });
const JOUR_ENTIER = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const JOUR_LONG = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const jourLu = (j: Tableau["par_jour"][number]) =>
  `${JOUR_LONG.format(new Date(j.jour))} : ${j.recues} reçue${j.recues > 1 ? "s" : ""}${j.recues ? `, ${j.livrees} livrée${j.livrees > 1 ? "s" : ""}` : ""}`;

function Evolution({ maintenant, avant, inverse = false, points = false }: { maintenant: number | null | undefined; avant: number | null | undefined; inverse?: boolean; points?: boolean }) {
  const d = delta(maintenant, avant, points);
  // Rien à comparer (une boutique neuve) : on ne le dit pas quatre fois.
  if (!d) return null;
  const bon = d.sens === 0 ? null : (d.sens > 0) !== inverse;
  return (
    <span className={`tb-evolution ${bon === null ? "tb-neutre" : bon ? "tb-bon" : "tb-mauvais"}`}>
      {d.sens > 0 ? "▲" : d.sens < 0 ? "▼" : "="} {d.texte} <span className="discret">vs période précédente</span>
    </span>
  );
}

export default async function TableauDeBord({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ jours?: string; du?: string; au?: string; lieu?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  if (!COMPTES.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=tableau`);
  const jours = PERIODES.find((p) => String(p) === recherche.jours) ?? 30;
  // Un seul magasin, ou toute la boutique (…_voir_par_magasin).
  const ici = lieuDemande(recherche.lieu);
  const sb = await clientSession();
  const [{ data, error }, { data: dob, error: eob }] = await Promise.all([
    sb.rpc("gestion_tableau_de_bord", { p_boutique_id: boutique.boutique_id, p_jours: jours, p_lieu: ici }),
    sb.rpc("gestion_objectif", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error || eob) throw new Error(`Tableau de bord illisible : ${(error ?? eob)?.message}`);
  const t = data as Tableau;
  // Une période précise (« du 1er au 15 ») : ses chiffres, en bas de page, sans toucher au reste.
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const du = DATE.test(recherche.du ?? "") ? recherche.du! : "";
  const au = DATE.test(recherche.au ?? "") ? recherche.au! : "";
  const { data: lusPeriode, error: refusPeriode } = du && au
    ? await sb.rpc("gestion_chiffres_periode", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au, p_lieu: ici })
    : { data: null, error: null };
  const periode = lusPeriode as ChiffresPeriode | null;
  const achats = await etatAchats(sb, boutique.boutique_id);
  const objectif = dob as Objectif;
  const c: Partial<Synthese> = t.courante;
  const p: Partial<Synthese> = t.precedente;
  const max = Math.max(1, ...t.par_jour.map((j) => j.recues));
  const refusTotal = t.refus_origines.reduce((n, r) => n + r.refus, 0);
  // Les canaux ne disent quelque chose que si tout ne vient pas de la vitrine.
  const canaux = (t.canaux ?? []).filter((c) => c.commandes > 0);
  const canauxTotal = canaux.reduce((n, c) => n + c.commandes, 0);
  const montrerCanaux = canaux.some((c) => c.canal !== "vitrine");
  // Livré sur la période, au jour de la remise : une commande d'avant y compte (bêta, Slim S029).
  const remis = t.remis.courante;
  const vide = !c.recues && !remis.nombre;
  const enRoute = (c.en_cours ?? 0) - (c.a_confirmer ?? 0);
  const carteObjectif = ici ? null : <ObjectifMois o={objectif} slug={slug} peutFixer={PEUT_FIXER.includes(boutique.role)} />;

  return (
    <>
      <EnTetePage
        titre="Tableau de bord"
        description={`Du ${JOUR.format(new Date(t.du))} au ${JOUR.format(new Date(t.au))} : ce qui a été livré ces jours-là, et ce que sont devenues les commandes passées.`}
        actions={<>
          {achats.lisible ? <Link className="btn btn-second" href={`/gestion/${slug}/marges`}><Icone nom="tendance" taille={16} /> Marges</Link> : null}
          <nav className="segments tb-periodes" aria-label="Période">
            {PERIODES.map((n) => (
              <Link key={n} href={`/gestion/${slug}/tableau?jours=${n}${ici ? `&lieu=${ici}` : ""}`} aria-current={n === jours ? "page" : undefined}>
                {n} jours
              </Link>
            ))}
          </nav>
          {/* L'export sur la période affichée aussi, pas seulement « Une période précise » (revue de Luna, C4). */}
          {REGLER.includes(boutique.role) ? (
            <a className="btn btn-second" href={`/gestion/${slug}/export/commandes?${new URLSearchParams({ du: String(t.du).slice(0, 10), au: String(t.au).slice(0, 10) })}`} download
               title={`Les commandes des ${jours} derniers jours, dans un tableur`}>
              <Icone nom="fichier" taille={16} /> Exporter
            </a>
          ) : null}
        </>}
      />

      {recherche.ok ? <p className="message message-succes mb-4" role="status">{recherche.ok}</p> : null}
      {recherche.erreur ? <p className="message message-erreur mb-4" role="alert">{recherche.erreur}</p> : null}
      <PucesLieux lieux={t.lieux} ici={ici} lien={(l) => `/gestion/${slug}/tableau?jours=${jours}${l ? `&lieu=${l}` : ""}`} />
      {/* L'objectif du mois : il ne dépend pas de la période choisie ; il est celui de toute la boutique. Fixé, on s'y
          mesure d'abord ; sinon son formulaire attend plus bas : il prenait la place des chiffres. */}
      {carteObjectif && objectif.objectif !== null ? <div className="mb-6">{carteObjectif}</div> : null}

      {vide ? (
        <div className="vide bo-vide">
          <span className="vide-icone"><Icone nom="graphique" taille={20} /></span>
          <strong>Pas encore de commande sur la période</strong>
          <p>Les chiffres s&apos;affichent dès la première commande. Essayez une période plus longue.</p>
        </div>
      ) : (
        <div className="pile">
          {/* ---------------- Les quatre chiffres ---------------- */}
          <section className="tb-chiffres tb-quatre" aria-label="Les chiffres de la période">
            <article className="carte tb-chiffre tb-chiffre-fort">
              {/* Livré, pas « encaissé » : le livreur a l'argent d'un colis livré tant qu'il ne l'a pas reversé
                  (revue de Luna n° 2, P2). Dessous, ce qui en est vraiment arrivé. */}
              <p className="tb-libelle">Livré</p>
              <p className="tb-valeur"><Compteur valeur={remis.montant_millimes} format="montant" /> <span>TND</span></p>
              <p className="tb-detail">{ditLivrees(remis.nombre, remis.echanges)} sur la période</p>
              {ventilation(t.argent).length > 1 || t.argent?.a_regler_millimes || t.argent?.a_porter_millimes ? (
                <ul className="tb-ventilation" role="list" aria-label="Ce qu'est devenu le livré">
                  {ventilation(t.argent).map(([l, m]) => <li key={l}><span>{l}</span><b className="tabular-nums">{formateMontant(m)}</b></li>)}
                </ul>
              ) : null}
              {/* Les livreurs versent plus tard, parfois pour des colis d'avant : les deux écrans ne se recoupent pas (alpha, Nadia N115). */}
              {!ici && ventilation(t.argent).some(([l]) => l === "Frais des livreurs" || l.startsWith("Retenu")) ? (
                <p className="tb-detail">Pour ces livraisons seulement. <Link href={`/gestion/${slug}/encaissements`}>Encaissements</Link> compte les versements au jour où ils arrivent.</p>
              ) : null}
              <Evolution maintenant={remis.montant_millimes} avant={t.remis.precedente.montant_millimes} />
              {ici ? null : <p className="tb-detail"><Link href={`/gestion/${slug}/encaissements/mois`}>Le mois en argent</Link></p>}
            </article>
            <article className="carte tb-chiffre">
              <p className="tb-libelle">Commandes reçues</p>
              <p className="tb-valeur"><Compteur valeur={c.recues ?? 0} /></p>
              <p className="tb-detail tb-detail-lignes">
                {/* Une chose par ligne : à la file, un point restait seul au bout (« en route · »). */}
                <span>{c.a_confirmer ? <Link href={`/gestion/${slug}?etape=a_confirmer`}>{c.a_confirmer} à confirmer</Link> : "aucune à confirmer"}</span>
                {enRoute > 0 ? <span>{enRoute} en préparation ou en route</span> : null}
                {/* Sur les commandes reçues (non annulées), pas sur les livrées :
                    rangé ici, il ne se lit pas comme l'encaissé divisé par les livrées. */}
                {c.panier_moyen_millimes ? <span>panier moyen {formateMontant(c.panier_moyen_millimes)} TND</span> : null}
              </p>
              <Evolution maintenant={c.recues} avant={p.recues} />
            </article>
            <article className="carte tb-chiffre">
              <p className="tb-libelle">Taux de confirmation</p>
              <p className="tb-valeur">{c.taux_confirmation != null ? <Compteur valeur={c.taux_confirmation} format="pourcent" /> : pourcent(null)}</p>
              <p className="tb-detail tb-detail-lignes">
                {calculConfirmation({ recues: c.recues ?? 0, confirmees: c.confirmees ?? 0, a_confirmer: c.a_confirmer ?? 0, confirmees_d_emblee: c.confirmees_d_emblee }).map((x) => <span key={x}>{x}</span>)}
                {c.confirmation_minutes != null ? <span>la moitié en moins de {duree(c.confirmation_minutes)}</span> : null}
              </p>
              <Evolution maintenant={c.taux_confirmation} avant={p.taux_confirmation} points />
            </article>
            <article className="carte tb-chiffre">
              <p className="tb-libelle">Refus à la livraison</p>
              <p className="tb-valeur">{c.taux_refus != null ? <Compteur valeur={c.taux_refus} format="pourcent" /> : pourcent(null)}</p>
              <p className="tb-detail tb-detail-lignes">
                {c.refusees ? <><span>{colisRefuses(c.refusees, c.colis_perdus)}</span><span>{formateMontant(c.perdu_millimes ?? 0)} TND non encaissés</span></> : <span>aucun colis refusé</span>}
                {/* La console, elle, part des colis terminés dans la période : dire sur quoi porte le chiffre (console N103). */}
                {c.taux_refus != null ? <span>parmi les commandes reçues dans la période</span> : null}
              </p>
              <Evolution maintenant={c.taux_refus} avant={p.taux_refus} inverse points />
            </article>
          </section>

          {/* ---------------- Les magasins côte à côte (deux lieux au moins) ---------------- */}
          {t.par_lieu?.length ? (
            <section className="carte" aria-labelledby="tb-lieux">
              <div className="carte-tete">
                <div>
                  <h2 id="tb-lieux" className="carte-titre-icone"><Icone nom="lieu" /> Par lieu</h2>
                  <p>D&apos;où partent les commandes de la période, ce qu&apos;on vient y retirer, ce qui s&apos;y vend au comptoir.</p>
                </div>
              </div>
              <table className="tb-table tb-lieux">
                <caption className="sr-only">Les commandes par lieu</caption>
                <thead>
                  <tr><th scope="col">Lieu</th><th scope="col">Commandes</th><th scope="col">Retraits</th><th scope="col">Comptoir</th><th scope="col">Livré (TND)</th></tr>
                </thead>
                <tbody>
                  {t.par_lieu.map((l) => (
                    <tr key={l.id}>
                      <th scope="row"><Link href={`/gestion/${slug}/tableau?jours=${jours}&lieu=${l.id}`} className="lien">{l.nom}</Link></th>
                      <td>{l.recues}</td>
                      <td>{l.retraits}</td>
                      <td>{l.comptoir}</td>
                      <td>{formateMontant(l.encaisse_millimes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {sansLieu(c.recues, t.par_lieu) ? (
                <p className="aide">{sansLieu(c.recues, t.par_lieu)} commande{sansLieu(c.recues, t.par_lieu) > 1 ? "s" : ""} d&apos;avant vos lieux : comptée{sansLieu(c.recues, t.par_lieu) > 1 ? "s" : ""} dans toute la boutique, dans aucun lieu.</p>
              ) : null}
            </section>
          ) : null}

          {/* ---------------- Jour par jour ---------------- */}
          <section className="carte" aria-labelledby="tb-jours">
            <div className="carte-tete">
              <div>
                <h2 id="tb-jours" className="carte-titre-icone"><Icone nom="graphique" /> Jour par jour</h2>
                <p>Les commandes reçues chaque jour ; en plein, celles qui ont été livrées.</p>
              </div>
              <p className="tb-legende" aria-hidden="true">
                <span><i className="tb-pastille tb-pastille-recues" /> Reçues</span>
                <span><i className="tb-pastille tb-pastille-livrees" /> Livrées</span>
              </p>
            </div>
            {/* L'échelle : le plus haut jour, sa moitié quand elle tombe juste, zéro. */}
            <div className="tb-graphe">
            <span className="tb-echelle" aria-hidden="true">
              <span>{max}</span>
              {max % 2 === 0 && max > 2 ? <span>{max / 2}</span> : <span />}
              <span>0</span>
            </span>
            <ol className="tb-barres" data-jours={jours} data-milieu={max % 2 === 0 && max > 2 ? "" : undefined} aria-label="Commandes par jour">
              {t.par_jour.map((j, i) => (
                <li key={j.jour} tabIndex={0} style={{ "--i": i } as React.CSSProperties} data-bord={bordDe(i, jours)} aria-label={jourLu(j)}>
                  <span className="tb-barre" style={{ blockSize: `${(j.recues / max) * 100}%` }}>
                    <span className="tb-barre-livrees" style={{ blockSize: j.recues ? `${(j.livrees / j.recues) * 100}%` : 0 }} />
                  </span>
                  <BulleJour texte={jourLu(j)} />
                </li>
              ))}
            </ol>
            </div>
            <AxeJours jours={t.par_jour.map((j) => j.jour)} />
          </section>

          <div className="grille-2 tb-grille">
            {/* ---------------- Les refus ---------------- */}
            <section className="carte" aria-labelledby="tb-refus">
              <div className="carte-tete">
                <div>
                  <h2 id="tb-refus" className="carte-titre-icone"><Icone nom="refus" /> Les refus</h2>
                  <p>D&apos;où ils viennent, et où ils se concentrent : les gouvernorats où les colis reviennent le plus.</p>
                </div>
              </div>
              {refusTotal === 0 ? (
                <p className="discret tb-rien">Aucun colis refusé sur la période.</p>
              ) : (
                <ul className="tb-origines" role="list">
                  {t.refus_origines.map((r) => (
                    <li key={r.origine}>
                      <span className="tb-origine-nom">{ORIGINES[r.origine] ?? r.origine}</span>
                      <span className="tb-jauge" aria-hidden="true"><span style={{ inlineSize: `${(r.refus / refusTotal) * 100}%` }} /></span>
                      <span className="tb-origine-n">{r.refus}</span>
                    </li>
                  ))}
                </ul>
              )}
              {t.gouvernorats.length ? (
                <table className="tb-table">
                  <caption className="sr-only">Refus par gouvernorat</caption>
                  <thead>
                    <tr><th scope="col">Gouvernorat</th><th scope="col">Arrivés</th><th scope="col">Refusés</th><th scope="col">Taux</th></tr>
                  </thead>
                  <tbody>
                    {t.gouvernorats.map((g) => (
                      <tr key={g.code}>
                        <th scope="row">{g.nom}</th>
                        <td>{g.arrivees}</td>
                        <td>{g.refusees}</td>
                        <td><span className={`tb-taux ${g.taux_refus >= 0.25 ? "tb-taux-haut" : ""}`}>{pourcent(g.taux_refus)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </section>

            {/* ---------------- Ce qui se vend ---------------- */}
            <section className="carte" aria-labelledby="tb-produits">
              <div className="carte-tete">
                <div>
                  <h2 id="tb-produits" className="carte-titre-icone"><Icone nom="colis" /> Ce qui se vend</h2>
                  <p>Les articles livrés sur la période, par quantité, sans ceux que les clients ont rapportés.</p>
                </div>
              </div>
              {t.produits.length === 0 ? (
                <p className="discret tb-rien">{remis.nombre ? "Les articles livrés sur la période sont tous revenus." : "Aucune commande livrée sur la période."}</p>
              ) : (
                <ol className="tb-produits" role="list">
                  {t.produits.map((x, i) => (
                    <li key={x.produit}>
                      <span className="tb-rang">{i + 1}</span>
                      <span className="tb-produit-nom">{x.produit}</span>
                      <span className="tb-produit-q">{x.quantite} vendu{x.quantite > 1 ? "s" : ""}</span>
                      <span className="tb-produit-m">{formateMontant(x.montant_millimes)} TND</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          {/* ---------------- D'où viennent les commandes ---------------- */}
          {montrerCanaux ? (
            <section className="carte" aria-labelledby="tb-canaux">
              <div className="carte-tete">
                <div>
                  <h2 id="tb-canaux" className="carte-titre-icone"><Icone nom="message" /> D&apos;où viennent les commandes</h2>
                  <p>La vitrine, ou le canal des commandes saisies par l&apos;équipe ; et ce que chacun a livré, retours déduits.</p>
                </div>
              </div>
              <ul className="tb-canaux" role="list">
                {canaux.map((c) => {
                  const k = c.canal === "vitrine" ? { libelle: "La vitrine", icone: "ecran" as const } : canalDe(c.canal) ?? { libelle: c.canal, icone: "commandes" as const };
                  return (
                    <li key={c.canal}>
                      <span className="tb-canal-nom"><Icone nom={k.icone} taille={14} /> {k.libelle}</span>
                      <span className="tb-jauge tb-jauge-canal" aria-hidden="true"><span style={{ inlineSize: `${(c.commandes / canauxTotal) * 100}%` }} /></span>
                      <span className="tb-canal-n">{c.commandes} commande{c.commandes > 1 ? "s" : ""} <span className="discret">· {pourcent(c.commandes / canauxTotal)}</span></span>
                      <span className="tb-canal-m">{c.livrees > 0 ? `${formateMontant(c.encaisse_millimes)} TND` : <span className="discret">pas encore livrée{c.commandes > 1 ? "s" : ""}</span>}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}

      {carteObjectif && objectif.objectif === null ? <div className="tb-periode">{carteObjectif}</div> : null}

      {/* ---------------- Une période précise ---------------- */}
      <section className="carte tb-periode" id="periode" aria-labelledby="tb-periode">
        <div className="carte-tete">
          <div>
            <h2 id="tb-periode" className="carte-titre-icone"><Icone nom="calendrier" /> Une période précise</h2>
            <p>Ce qui a été livré entre deux dates, et ce que sont devenues les commandes passées : pour le comptable, pour un bilan de quinzaine.</p>
          </div>
        </div>
        <form method="get" action={`/gestion/${slug}/tableau#periode`} className="tb-periode-form">
          {jours !== 30 ? <input type="hidden" name="jours" value={jours} /> : null}
          {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
          <label className="champ"><span>Du</span><input type="date" name="du" required defaultValue={du} max={t.au} /></label>
          <label className="champ"><span>Au</span><input type="date" name="au" required defaultValue={au} max={t.au} /></label>
          <button type="submit" className="btn btn-second">Voir ces chiffres</button>
        </form>
        {refusPeriode ? <p className="message message-erreur" role="alert">{refusPeriode.hint === "periode" ? `${refusPeriode.message}.` : "Ces dates n'ont pas pu être lues."}</p> : null}
        {periode ? (
          <div className="tb-periode-resultat" role="status">
            <p className="tb-periode-titre">
              Du {JOUR_ENTIER.format(new Date(periode.du))} au {JOUR_ENTIER.format(new Date(periode.au))}
              <span className="discret"> · {periode.jours.toLocaleString("fr-FR")} jour{periode.jours > 1 ? "s" : ""}</span>
            </p>
            {periode.recues === 0 && periode.remis.nombre === 0 ? (
              <p className="discret">Aucune commande passée ni livrée sur cette période.</p>
            ) : (
              <>
                <dl className="tb-periode-chiffres">
                  <div><dt>Livré</dt><dd className="tabular-nums">{formateMontant(periode.remis.montant_millimes)} <span>TND</span></dd><dd className="discret">{ditLivrees(periode.remis.nombre, periode.remis.echanges)} ces jours-là</dd>{ventilation(periode.argent).length > 1 ? <dd className="discret">{ventilation(periode.argent).map(([l, m]) => `${l.toLowerCase()} ${formateMontant(m)}`).join(" · ")}</dd> : null}</div>
                  <div><dt>Commandes passées</dt><dd className="tabular-nums">{periode.recues.toLocaleString("fr-FR")}</dd><dd className="discret">panier moyen {formateMontant(periode.panier_moyen_millimes)} TND</dd></div>
                  <div><dt>Encore en cours</dt><dd className="tabular-nums">{periode.en_cours}</dd><dd className="discret">{periode.en_cours ? `${formateMontant(periode.en_cours_millimes)} TND à venir` : "tout est arrivé au bout"}</dd></div>
                  <div><dt>Refusées · annulées</dt><dd className="tabular-nums">{periode.refusees} · {periode.annulees}</dd><dd className="discret">{periode.refusees ? `${formateMontant(periode.perdu_millimes)} TND refusés à la livraison${periode.colis_perdus ? `, dont ${periode.colis_perdus} colis perdu${periode.colis_perdus > 1 ? "s" : ""}` : ""}` : "aucun refus"}{periode.annulees_parties ? ` · ${colisAnnules(periode.annulees_parties)}` : ""}</dd></div>
                </dl>
                {REGLER.includes(boutique.role) ? (
                  <a className="btn btn-second btn-petit" href={`/gestion/${slug}/export/commandes?${new URLSearchParams({ du: periode.du, au: periode.au })}`} download>
                    <Icone nom="fichier" taille={14} /> Exporter ces commandes (CSV)
                  </a>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </section>
    </>
  );
}
