import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { BarresJours } from "@/components/console/BarresJours";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { DIRECTION } from "@/lib/gestion/tableau";
import { quand } from "@/lib/gestion/libelles";
import { delta } from "@/lib/gestion/tableau";
import { etatCompte } from "@/lib/search-console";
import { deuxPeriodes, evolutionPosition, verdictIndexation, type JourLu } from "@/lib/search-console-chiffres";
import { dateFr } from "@/lib/dates";

export const metadata: Metadata = { title: "Votre boutique dans Google" };

/* ============================================================================
   VOTRE BOUTIQUE DANS GOOGLE (migration …_search_console) — ce que Google
   montre de la boutique, relevé chaque jour par SkanEcom dans Google Search
   Console, tel quel : les apparitions et les clics des 28 derniers jours
   complets et leur évolution, la position (sur le nom de la boutique aussi),
   les principales recherches, les pages, l'indexation d'un échantillon, le
   plan du site. Sans relevé : la marche à suivre, avec l'adresse du compte de
   SkanEcom à ajouter en lecture à la propriété. Rien d'inventé : un chiffre
   que Google n'a pas donné ne s'écrit pas. Toute l'équipe lit.
   ========================================================================== */

type Ligne = { cle: string; clics: number; apparitions: number; ctr: number | null; position: number | null };
type DonneesGoogle = {
  nom: string; hote: string | null; demonstration: boolean; statut: string; eligible: boolean;
  propriete_forcee: string | null; rapport_mensuel: boolean;
  etat: {
    etat: "reliee" | "introuvable" | "erreur"; propriete: string | null; permission: string | null; detail: string | null;
    essai_le: string | null; releve_le: string | null; du: string | null; au: string | null; historique_depuis: string | null;
  } | null;
  jours: (JourLu & { ctr: number | null })[];
  recherches: Ligne[];
  pages: Ligne[];
  plans: { adresse: string; soumis_le: string | null; lu_le: string | null; en_attente: boolean; index_de_plans: boolean;
    erreurs: number; avertissements: number; soumises: number | null }[];
  inspections: { adresse: string; genre: "accueil" | "fiche"; nom: string | null; verdict: string | null; couverture: string | null;
    indexation: string | null; robots: string | null; exploration: string | null; explore_le: string | null; inspecte_le: string }[];
  dernier_rapport: { mois: string; envoye_le: string; destinataires: number } | null;
};

const NOMBRE = new Intl.NumberFormat("fr-FR");
const UNE_DECIMALE = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const TAUX = new Intl.NumberFormat("fr-FR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "UTC" });
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const date = (jour: string) => new Date(`${jour.slice(0, 10)}T00:00:00Z`);
const TONS = { vert: "ui-etat-vert", ambre: "ui-etat-ambre", rouge: "ui-etat-rouge", neutre: "" } as const;
const PREMIERES = 10;

function Evolution({ e }: { e: { sens: -1 | 0 | 1; texte: string } | null }) {
  if (!e) return <span className="tb-evolution tb-neutre">pas de période d&apos;avant relevée</span>;
  return (
    <span className={`tb-evolution ${e.sens === 0 ? "tb-neutre" : e.sens > 0 ? "tb-bon" : "tb-mauvais"}`}>
      {e.sens > 0 ? "▲" : e.sens < 0 ? "▼" : "="} {e.texte} <span className="discret">vs les 28 jours d&apos;avant</span>
    </span>
  );
}

/** « https://maymar.tn/produit/valise » → « /produit/valise » : la page, sans l'adresse de la boutique. */
const chemin = (adresse: string) => adresse.replace(/^[a-z]+:\/\/[^/]+/i, "") || "/";

function TableLignes({ lignes, genre }: { lignes: Ligne[]; genre: "recherche" | "page" }) {
  const corps = (liste: Ligne[], depart: number) => liste.map((l, i) => (
    <tr key={l.cle}>
      <td className="tb-rang">{depart + i + 1}</td>
      <th scope="row" className="gg-cle">{genre === "page" ? <span title={l.cle}>{chemin(l.cle)}</span> : l.cle}</th>
      <td className="tabular-nums text-end">{NOMBRE.format(l.clics)}</td>
      <td className="tabular-nums text-end">{NOMBRE.format(l.apparitions)}</td>
      <td className="tabular-nums text-end">{l.position === null ? "—" : UNE_DECIMALE.format(l.position)}</td>
    </tr>
  ));
  const tete = (
    <thead>
      <tr><th scope="col"><span className="sr-only">Rang</span></th><th scope="col">{genre === "page" ? "Page" : "Recherche"}</th>
        <th scope="col" className="text-end">Clics</th><th scope="col" className="text-end">Apparitions</th><th scope="col" className="text-end">Position</th></tr>
    </thead>
  );
  return (
    <>
      <div className="gg-defile"><table className="gg-table">{tete}<tbody>{corps(lignes.slice(0, PREMIERES), 0)}</tbody></table></div>
      {lignes.length > PREMIERES ? (
        <details className="gg-suite">
          <summary className="btn btn-fantome btn-petit">Les {lignes.length - PREMIERES} suivante{lignes.length - PREMIERES > 1 ? "s" : ""}</summary>
          <div className="gg-defile"><table className="gg-table">{tete}<tbody>{corps(lignes.slice(PREMIERES), PREMIERES)}</tbody></table></div>
        </details>
      ) : null}
    </>
  );
}

export default async function PageGoogle({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_search_console", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Les chiffres de Google ne se lisent pas : ${error.message}`);
  const g = data as DonneesGoogle;
  const compte = etatCompte();
  const essai = process.env.NEXT_PUBLIC_SANS_INDEX === "1";
  const maintenant = new Date();
  const e = g.etat;
  const releve = e?.releve_le && e.au ? deuxPeriodes(g.jours, e.au, e.historique_depuis) : null;
  const reglages = `/gestion/${slug}/reglages/referencement`;

  // Le relevé du jour, sans attendre : la direction, quand le compte de SkanEcom est posé et que Google peut lire la boutique.
  const peutRelever = compte.etat === "pose" && g.eligible && !essai && DIRECTION.includes(boutique.role);
  const relever = (libelle: string, classe = "btn btn-second") => (
    <form action={`/gestion/${slug}/google/relever`} method="post"><button type="submit" className={classe}><Icone nom="refaire" taille={15} /> {libelle}</button></form>
  );
  const retour = v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null;

  const enTete = (
    <>
    <EnTetePage
      avant={<Link href={reglages}><Icone nom="retour" taille={14} /> Référencement</Link>}
      titre="Votre boutique dans Google"
      description={`Ce que Google montre de ${g.nom} : combien de fois elle apparaît dans ses résultats, combien de personnes cliquent, sur quelles recherches. Relevé chaque jour dans Google Search Console, tel quel.`}
      actions={peutRelever && releve ? relever("Relever maintenant") : undefined}
    />
    {retour}
    </>
  );

  // Google ne la référence pas : rien à relever, et on dit pourquoi.
  if (!g.eligible || essai) {
    const pourquoi = g.demonstration ? "Une boutique de démonstration n'est jamais référencée : Google ne la montre pas, il n'y a rien à relever."
      : essai ? "Cet environnement d'essai n'est pas référencé par Google : il n'y a rien à relever."
      : g.statut !== "active" ? "La boutique n'est pas ouverte : Google la lira quand elle le sera, et ses chiffres viendront ici."
      : "La boutique n'a pas encore d'adresse à elle : Google la lira quand son domaine sera branché.";
    return (
      <>
        {enTete}
        <div className="vide bo-vide"><span className="vide-icone"><Icone nom="recherche" taille={20} /></span><strong>Rien à relever pour l&apos;instant</strong><p>{pourquoi}</p></div>
      </>
    );
  }

  const marche = compte.email ? (
    <section className="carte" aria-labelledby="gg-marche">
      <div className="carte-tete">
        <div>
          <h2 id="gg-marche" className="carte-titre-icone"><Icone nom="cle" /> Ouvrir vos chiffres à SkanEcom</h2>
          <p>Une fois, avec le compte Google de la boutique : deux minutes. SkanEcom ne peut que lire ; il ne change rien chez Google.</p>
        </div>
      </div>
      <ol className="rg-seo-gestes carte-corps">
        <li>
          <b>Ouvrez Google Search Console</b>
          <span>Avec le compte Google qui a validé la boutique{g.hote ? <> (<code>{g.hote}</code>)</> : null}. Pas encore de propriété ? C&apos;est le premier des quatre gestes de <Link href={reglages}>Réglages → Référencement</Link>.</span>
          <a className="rg-seo-lien" href="https://search.google.com/search-console/users" target="_blank" rel="noopener noreferrer">Ouvrir Search Console <Icone nom="externe" taille={13} /></a>
        </li>
        <li>
          <b>Paramètres → Utilisateurs et autorisations → Ajouter un utilisateur</b>
          <span>Adresse : <code className="gg-compte">{compte.email}</code> ; autorisation : <b>Restreint</b> (lecture seule).</span>
          <BoutonCopier texte={compte.email} libelle="Copier l'adresse" classe="btn btn-second btn-petit gg-copier" />
        </li>
        <li>
          <b>Vérifiez tout de suite</b>
          <span>SkanEcom cherche votre propriété et lit ses chiffres ; ensuite, il les relève seul chaque jour{g.propriete_forcee ? <>, depuis la propriété réglée <code>{g.propriete_forcee}</code></> : <> (la propriété se trouve seule : le domaine, ou l&apos;adresse de la boutique ; une autre se règle dans <Link href={`${reglages}#t-referencement`}>Réglages → Référencement</Link>)</>}.</span>
          {peutRelever ? relever("C'est fait : vérifier", "btn btn-primaire btn-petit") : null}
        </li>
      </ol>
    </section>
  ) : null;

  // (le relevé qu'on vient de demander le dit déjà, juste au-dessus)
  const essaiRate = !v.erreur && e && e.etat !== "reliee" && e.detail ? (
    <p className="message" role="status">
      <Icone nom="alerte" taille={15} /> Dernier essai {e.essai_le ? quand(e.essai_le, maintenant) : ""} : {e.detail}
      {releve ? " Les chiffres ci-dessous sont ceux du dernier relevé." : ""}
    </p>
  ) : null;

  // Pas encore de relevé : la marche à suivre (ou, sans compte de SkanEcom, ce qui manque).
  if (!releve) {
    return (
      <>
        {enTete}
        {compte.etat !== "pose" ? (
          <div className="vide bo-vide"><span className="vide-icone"><Icone nom="horloge" taille={20} /></span><strong>Le suivi de Google s&apos;ouvre bientôt</strong>
            <p>SkanEcom n&apos;a pas encore branché son accès à Google Search Console. Rien à faire de votre côté pour l&apos;instant : cet écran dira comment ouvrir vos chiffres dès que ce sera fait.</p></div>
        ) : (
          <div className="pile">
            {essaiRate}
            {marche}
          </div>
        )}
      </>
    );
  }

  const { courante: c, precedente: p, parJour } = releve;
  const ctr = c.ctr;
  const nomVu = c.nom_apparitions !== null && c.nom_apparitions > 0 && c.nom_position !== null;
  const dansGoogle = g.inspections.filter((i) => i.verdict === "PASS").length;

  return (
    <>
      {enTete}
      <div className="pile">
        {essaiRate}
        {/* L'accès a été retiré : les chiffres d'avant restent, et la marche à suivre pour le rouvrir. */}
        {e?.etat === "introuvable" ? marche : null}
        <p className="aide gg-releve">
          <Icone nom="refaire" taille={14} />{" "}
          <span>
            Du {JOUR.format(date(c.du))} au {JOUR.format(date(c.au))}, les 28 derniers jours que Google a fini de compter (il compte avec deux ou trois jours de retard).
            Relevé {quand(e!.releve_le!, maintenant)} dans la propriété <code>{e!.propriete}</code>.
          </span>
        </p>

        {/* ---------------- Les chiffres ---------------- */}
        <section className="tb-chiffres" aria-label="Les chiffres des 28 derniers jours">
          <article className="carte tb-chiffre tb-chiffre-fort">
            <p className="tb-libelle">Apparitions dans Google</p>
            <p className="tb-valeur">{NOMBRE.format(c.apparitions)}</p>
            <p className="tb-detail">la boutique montrée dans un résultat</p>
            <Evolution e={p ? delta(c.apparitions, p.apparitions) : null} />
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Clics vers la boutique</p>
            <p className="tb-valeur">{NOMBRE.format(c.clics)}</p>
            <p className="tb-detail">{ctr === null ? "aucune apparition" : `${TAUX.format(ctr)} des apparitions`}</p>
            <Evolution e={p ? delta(c.clics, p.clics) : null} />
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Position moyenne</p>
            <p className="tb-valeur">{c.position === null ? "—" : UNE_DECIMALE.format(c.position)}</p>
            <p className="tb-detail">1 = en tête des résultats</p>
            <Evolution e={p ? evolutionPosition(c.position, p.position) : null} />
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Sur votre nom</p>
            <p className="tb-valeur">{nomVu ? UNE_DECIMALE.format(c.nom_position!) : "—"}</p>
            <p className="tb-detail">{nomVu
              ? `position sur les recherches « ${g.nom.toLowerCase()} » : ${NOMBRE.format(c.nom_apparitions!)} apparition${c.nom_apparitions! > 1 ? "s" : ""}, ${NOMBRE.format(c.nom_clics ?? 0)} clic${(c.nom_clics ?? 0) > 1 ? "s" : ""}`
              : `personne n'a encore cherché « ${g.nom.toLowerCase()} » sur Google`}</p>
            {nomVu ? <Evolution e={p ? evolutionPosition(c.nom_position, p.nom_position) : null} /> : null}
          </article>
        </section>

        {/* ---------------- Jour par jour : deux graphiques, une mesure chacun ---------------- */}
        <section className="carte" aria-labelledby="gg-jours">
          <div className="carte-tete">
            <div>
              <h2 id="gg-jours" className="carte-titre-icone"><Icone nom="graphique" /> Jour par jour</h2>
              <p>Les apparitions et les clics de chaque jour. Survolez une colonne pour son chiffre ; le détail est dans le tableau.</p>
            </div>
          </div>
          <div className="gg-graphes carte-corps">
            <BarresJours id="gg-g-apparitions" titre="Apparitions" total={`${NOMBRE.format(c.apparitions)} en 28 jours`} unite={["apparition", "apparitions"]}
              jours={parJour.map((j) => ({ jour: j.jour, valeur: j.apparitions, connu: j.connu }))} />
            <BarresJours id="gg-g-clics" titre="Clics" total={`${NOMBRE.format(c.clics)} en 28 jours`} unite={["clic", "clics"]}
              jours={parJour.map((j) => ({ jour: j.jour, valeur: j.clics, connu: j.connu }))} />
          </div>
          <details className="gg-suite carte-corps">
            <summary className="btn btn-fantome btn-petit">Le tableau jour par jour</summary>
            <div className="gg-defile">
              <table className="gg-table">
                <thead><tr><th scope="col">Jour</th><th scope="col" className="text-end">Apparitions</th><th scope="col" className="text-end">Clics</th><th scope="col" className="text-end">Position</th></tr></thead>
                <tbody>
                  {parJour.map((j) => {
                    const lu = g.jours.find((x) => x.jour === j.jour);
                    return (
                      <tr key={j.jour}>
                        <th scope="row">{JOUR.format(date(j.jour))}</th>
                        <td className="tabular-nums text-end">{j.connu ? NOMBRE.format(j.apparitions) : "—"}</td>
                        <td className="tabular-nums text-end">{j.connu ? NOMBRE.format(j.clics) : "—"}</td>
                        <td className="tabular-nums text-end">{lu?.position == null ? "—" : UNE_DECIMALE.format(lu.position)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        {/* ---------------- Les recherches, les pages ---------------- */}
        <div className="grille-2 tb-grille">
          <section className="carte" aria-labelledby="gg-recherches">
            <div className="carte-tete">
              <div>
                <h2 id="gg-recherches" className="carte-titre-icone"><Icone nom="recherche" /> Ce que les gens ont cherché</h2>
                <p>Les recherches où la boutique est apparue, les plus cliquées d&apos;abord. Google tait les recherches trop rares.</p>
              </div>
            </div>
            {g.recherches.length ? <TableLignes lignes={g.recherches} genre="recherche" /> : <p className="discret tb-rien">Aucune recherche relevée sur ces 28 jours.</p>}
          </section>
          <section className="carte" aria-labelledby="gg-pages">
            <div className="carte-tete">
              <div>
                <h2 id="gg-pages" className="carte-titre-icone"><Icone nom="apercu" /> Les pages montrées</h2>
                <p>Les pages de la boutique que Google a montrées, les plus cliquées d&apos;abord.</p>
              </div>
            </div>
            {g.pages.length ? <TableLignes lignes={g.pages} genre="page" /> : <p className="discret tb-rien">Aucune page relevée sur ces 28 jours.</p>}
          </section>
        </div>

        {/* ---------------- L'indexation, le plan du site ---------------- */}
        <div className="grille-2 tb-grille">
          <section className="carte" aria-labelledby="gg-index">
            <div className="carte-tete">
              <div>
                <h2 id="gg-index" className="carte-titre-icone"><Icone nom="succes" /> Dans l&apos;index de Google</h2>
                <p>{g.inspections.length ? `L'accueil et les fiches les plus récentes, vérifiés un par un chez Google : ${dansGoogle} sur ${g.inspections.length} dans ses résultats.` : "L'accueil et les fiches les plus récentes, vérifiés un par un chez Google."}</p>
              </div>
            </div>
            {g.inspections.length ? (
              <ul className="gg-pages" role="list">
                {g.inspections.map((i) => {
                  const v = verdictIndexation(i.verdict);
                  return (
                    <li key={i.adresse}>
                      <span className="gg-page-tete">
                        <b>{i.genre === "accueil" ? "L'accueil" : i.nom ?? chemin(i.adresse)}</b>
                        <span className={`ui-etat ui-etat-point ${TONS[v.ton]}`}>{v.mot}</span>
                      </span>
                      <span className="aide">
                        {[i.couverture, i.explore_le ? `lue par Google ${quand(i.explore_le, maintenant)}` : "jamais lue par Google",
                          i.robots === "DISALLOWED" ? "interdite par robots.txt" : null].filter(Boolean).join(" · ")}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="discret tb-rien">Pas encore vérifié.</p>}
          </section>
          <section className="carte" aria-labelledby="gg-plan">
            <div className="carte-tete">
              <div>
                <h2 id="gg-plan" className="carte-titre-icone"><Icone nom="fichier" /> Le plan du site</h2>
                <p>La liste des pages que la vitrine donne à Google, et ce qu&apos;il en a fait.</p>
              </div>
            </div>
            {g.plans.length ? (
              <ul className="gg-pages" role="list">
                {g.plans.map((pl) => (
                  <li key={pl.adresse}>
                    <span className="gg-page-tete">
                      <b className="gg-cle">{chemin(pl.adresse)}</b>
                      {pl.erreurs ? <span className="ui-etat ui-etat-point ui-etat-rouge">{pl.erreurs} erreur{pl.erreurs > 1 ? "s" : ""}</span>
                        : pl.en_attente ? <span className="ui-etat ui-etat-point ui-etat-ambre">En attente</span>
                        : <span className="ui-etat ui-etat-point ui-etat-vert">Lu par Google</span>}
                    </span>
                    <span className="aide">
                      {[pl.soumises !== null ? `${NOMBRE.format(pl.soumises)} page${pl.soumises > 1 ? "s" : ""} données` : null,
                        pl.soumis_le ? `envoyé ${quand(pl.soumis_le, maintenant)}` : null,
                        pl.lu_le ? `lu ${quand(pl.lu_le, maintenant)}` : "pas encore lu",
                        pl.avertissements ? `${pl.avertissements} avertissement${pl.avertissements > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="discret tb-rien">Aucun plan du site donné à Google : le premier geste de <Link href={reglages}>Réglages → Référencement</Link> (Sitemaps).</p>
            )}
          </section>
        </div>

        <p className="aide vi-methode">
          <Icone nom="bouclier" taille={14} />{" "}
          <span>
            Ces chiffres viennent de Google Search Console, tels quels. Une apparition : la boutique montrée dans les résultats d&apos;une recherche, même sans clic ;
            la position : sa place moyenne dans ces résultats. Le rapport mensuel par e-mail est {g.rapport_mensuel ? "allumé" : "éteint"} (<Link href={`${reglages}#t-referencement`}>Réglages → Référencement</Link>)
            {g.dernier_rapport ? `, le dernier envoyé ${quand(g.dernier_rapport.envoye_le, maintenant)} (${MOIS.format(date(g.dernier_rapport.mois))})` : ""}.
          </span>
        </p>
      </div>
    </>
  );
}
