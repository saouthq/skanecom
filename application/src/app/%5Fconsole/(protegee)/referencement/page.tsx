import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { VERDICTS_VITESSE } from "@/components/console/VitessePages";
import { clientService } from "@/lib/console/service";
import { exigeAdmin } from "@/lib/console/session";
import { quand } from "@/lib/gestion/libelles";
import { etatCompte } from "@/lib/search-console";
import {
  bilanReferencement, domaineDe, liaisonSearchConsole, manquesDits, rangees, referencable, vitesseTelephone, type BoutiqueReferencement,
} from "@/lib/console/referencement";
import { dateFr } from "@/lib/dates";
import { typographie } from "@/lib/typographie";

export const metadata: Metadata = { title: "Référencement" };

/* ============================================================================
   LE RÉFÉRENCEMENT DE TOUTES LES BOUTIQUES (migration …_search_console) —
   ce que Google voit de chacune, d'un coup d'œil, pour le prouver au
   commerçant : son domaine, si Google peut la référencer (jamais une
   démonstration), la validation Google et Bing, le flux produits, Search
   Console (et les 28 jours de son dernier relevé), les fiches complètes, la
   vitesse sur téléphone. Rien d'inventé : un chiffre de Google vient d'un
   relevé, sinon un tiret. Lecture seule ; le support lit comme le super-
   administrateur.
   ========================================================================== */

const NOMBRE = new Intl.NumberFormat("fr-FR");
const TONS = { vert: "ui-etat-vert", ambre: "ui-etat-ambre", rouge: "ui-etat-rouge", neutre: "" } as const;
const JOUR = dateFr({ day: "numeric", month: "short", timeZone: "UTC" });

function Oui({ oui, titre }: { oui: boolean; titre: string }) {
  return oui
    ? <span className="rf-oui" title={titre}><Icone nom="succes" taille={15} /><span className="sr-only">{titre} : oui</span></span>
    : <span className="rf-non discret" title={titre}>—<span className="sr-only">{titre} : non</span></span>;
}

export default async function Referencement({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { user } = await exigeAdmin();
  const v0 = await searchParams;
  const { data, error } = await clientService().rpc("console_referencement", { p_acteur: user.id });
  if (error) throw new Error(`Référencement illisible : ${error.message}`);
  const boutiques = rangees(((data ?? { boutiques: [] }) as { boutiques: BoutiqueReferencement[] }).boutiques);
  const bilan = bilanReferencement(boutiques);
  const compte = etatCompte();
  const essai = process.env.NEXT_PUBLIC_SANS_INDEX === "1";
  const maintenant = new Date();

  return (
    <>
      <EnTetePage
        titre="Référencement"
        description="Ce que Google voit de chaque boutique : son domaine, sa validation, son flux, ses chiffres dans Search Console, ses fiches, sa vitesse. Pour le montrer au commerçant."
      />
      {v0.ok ? <p className="message message-succes" role="status">{v0.ok}</p> : null}
      {v0.erreur ? <p className="message message-erreur" role="alert">{v0.erreur}</p> : null}

      {compte.etat !== "pose" ? (
        <p className="message" role="status">
          <Icone nom="alerte" taille={15} />{" "}
          {compte.etat === "absent"
            ? <>Search Console n&apos;est pas branchée : le compte de service de Google manque (secret <code>GOOGLE_SEARCH_CONSOLE_COMPTE</code> du Worker). Rien n&apos;est relevé ; le reste de la page vaut sans lui.</>
            : <>Le compte de service de Google ne se lit pas (secret <code>GOOGLE_SEARCH_CONSOLE_COMPTE</code> : le JSON entier, tel que Google le donne). Rien n&apos;est relevé.</>}
        </p>
      ) : (
        <p className="aide rf-compte">
          <Icone nom="cle" taille={14} />{" "}
          <span>Le compte de SkanEcom chez Google : <code>{compte.email}</code>. Chaque commerçant l&apos;ajoute comme utilisateur (accès restreint) de sa propriété Search Console ; la boutique est relevée chaque jour.</span>
        </p>
      )}
      {essai ? <p className="message">Environnement d&apos;essai : aucune boutique n&apos;y est référencée (NEXT_PUBLIC_SANS_INDEX).</p> : null}

      <ul className="tbp-chiffres" role="list">
        <li className="carte">
          <span className="tbp-libelle">Référençables</span>
          <b className="tbp-valeur">{bilan.referencables}</b>
          <span className="tbp-evolution discret">ouvertes, pas une démonstration, avec une adresse</span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">Validées chez Google</span>
          <b className="tbp-valeur">{bilan.google} <small>sur {bilan.referencables}</small></b>
          <span className="tbp-evolution discret">le code de Search Console est posé</span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">Reliées à Search Console</span>
          <b className="tbp-valeur">{bilan.reliees} <small>sur {bilan.referencables}</small></b>
          <span className="tbp-evolution discret">relevées chaque jour par SkanEcom</span>
        </li>
        <li className="carte">
          <span className="tbp-libelle">Dans Google, 28 jours</span>
          <b className="tbp-valeur">{bilan.reliees ? NOMBRE.format(bilan.apparitions) : "—"}</b>
          <span className="tbp-evolution discret">{bilan.reliees ? `apparitions, ${NOMBRE.format(bilan.clics)} clic${bilan.clics > 1 ? "s" : ""} (boutiques reliées)` : "aucune boutique reliée"}</span>
        </li>
      </ul>

      {/* Valider est le geste du commerçant, chez Google : dire lequel, et où coller le code (alpha, console N115). */}
      {bilan.google < bilan.referencables ? (
        <p className="message mb-5" role="note">
          Pour valider une boutique, avec son propriétaire : sur <span className="whitespace-nowrap">search.google.com/search-console</span>, {typographie("il ajoute l'adresse de sa boutique (« Préfixe de l'URL »), choisit « Balise HTML », copie le code, et le colle chez lui dans Réglages, Référencement, « Code de validation Google ». C'est gratuit.")}
        </p>
      ) : null}

      <section className="carte carte-plate" aria-labelledby="t-boutiques-seo">
        <div className="carte-tete">
          <div>
            <h2 id="t-boutiques-seo" className="carte-titre-icone"><Icone nom="recherche" /> Toutes les boutiques</h2>
            <p>Les clientes ouvertes d&apos;abord, puis les autres, puis les démonstrations. Search Console : les 28 derniers jours complets du dernier relevé.</p>
          </div>
        </div>
        {boutiques.length === 0 ? <p className="discret carte-corps">Aucune boutique pour l&apos;instant.</p> : (
          <div className="defile">
            <table className="tableau rf-tableau">
              <thead>
                <tr>
                  <th scope="col">Boutique</th><th scope="col">Domaine</th><th scope="col">Référençable</th>
                  <th scope="col" className="text-center rf-etroit">Google</th><th scope="col" className="text-center rf-etroit">Bing</th><th scope="col" className="text-center rf-etroit">Flux</th>
                  <th scope="col">Search Console</th><th scope="col" className="text-end">Fiches complètes</th><th scope="col" title="Sur les téléphones des visiteurs, 28 jours">Vitesse</th>
                </tr>
              </thead>
              <tbody>
                {boutiques.map((b) => {
                  const d = domaineDe(b);
                  const r = referencable(b);
                  const sc = b.search_console;
                  const liaison = liaisonSearchConsole(b);
                  const v = vitesseTelephone(b);
                  const pourcent = b.fiches.total ? Math.round((b.fiches.pretes / b.fiches.total) * 100) : null;
                  return (
                    <tr key={b.id} data-boutique={b.slug}>
                      <th scope="row">
                        <Link href={`/boutiques/${b.slug}`}>{b.nom}</Link>
                        {b.demonstration ? <small className="discret">démonstration</small> : null}
                      </th>
                      <td>
                        {d.hote ? <span className="rf-hote">{d.hote}</span> : null}
                        <small className={d.vrai ? "rf-vrai" : "discret"}>{d.libelle}</small>
                      </td>
                      <td>{r.oui ? <span className="ui-etat ui-etat-point ui-etat-vert">Oui</span> : <span className="rf-ref"><span className="ui-etat ui-etat-point">Non</span><small className="discret">{r.raison}</small></span>}</td>
                      <td className="text-center rf-etroit"><Oui oui={b.google} titre="Validée chez Google" /></td>
                      <td className="text-center rf-etroit"><Oui oui={b.bing} titre="Validée chez Bing" /></td>
                      <td className="text-center rf-etroit"><Oui oui={b.flux} titre="Flux produits allumé" /></td>
                      <td>
                        {sc || b.eligible ? (
                          <span className="rf-sc">
                            <span className={`ui-etat ui-etat-point ${TONS[liaison.ton]}`}>{liaison.mot}</span>
                            {sc?.periode ? (
                              <span className="rf-sc-chiffres">
                                {NOMBRE.format(sc.periode.apparitions)} apparitions · {NOMBRE.format(sc.periode.clics)} clic{sc.periode.clics > 1 ? "s" : ""}
                                <small className="discret"> du {JOUR.format(new Date(sc.periode.du))} au {JOUR.format(new Date(sc.periode.au))}</small>
                              </span>
                            ) : null}
                            {compte.etat === "pose" && b.eligible && !essai ? (
                              <form action="/referencement/relever" method="post" className="rf-relever">
                                <input type="hidden" name="boutique_id" value={b.id} /><input type="hidden" name="nom" value={b.nom} />
                                <button type="submit" className="btn-lien" aria-label={`Relever ${b.nom} maintenant`}>Relever</button>
                              </form>
                            ) : null}
                            {sc?.releve_le ? <small className="discret">relevée {quand(sc.releve_le, maintenant)}</small> : null}
                            {sc && sc.etat !== "reliee" && sc.detail ? <small className="discret rf-detail" title={sc.detail}>{sc.detail}</small> : null}
                          </span>
                        ) : <span className="discret">—</span>}
                      </td>
                      <td className="text-end tabular-nums">
                        {pourcent === null ? <span className="discret">aucune en vente</span> : <>{b.fiches.pretes} / {b.fiches.total} <small className="discret">({pourcent} %)</small>{manquesDits(b.fiches).map((m) => <small key={m} className="discret rf-manque">{m}</small>)}</>}
                      </td>
                      <td>{v ? <span className={`ui-etat ui-etat-point ${VERDICTS_VITESSE[v].ton}`}>{VERDICTS_VITESSE[v].nom}</span> : <small className="discret">pas assez de visites</small>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="aide rf-methode">
        <Icone nom="bouclier" taille={14} />{" "}
        <span>
          Référençable : la règle des vitrines — jamais une démonstration ni l&apos;adresse de l&apos;aperçu. Google et Bing : le code de validation
          posé dans les Réglages de la boutique. Fiches complètes : photo, prix, description de quatre-vingts caractères au moins, marque, un nom à elle (« Vos fiches, vues par Google » dans son catalogue).
          Vitesse : la pire des trois mesures de Google, sur les téléphones des visiteurs, 28 jours (vingt pages vues au moins).
        </span>
      </p>
    </>
  );
}
