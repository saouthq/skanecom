import Link from "next/link";
import { ChoixFichier } from "@/components/console/ChoixFichier";
import { EnvoiAuChangement } from "@/components/console/EnvoiAuChangement";
import { Icone } from "@/components/console/Icone";
import { Liste } from "@/components/console/Liste";
import { AttenteImport } from "./AttenteImport";
import { formatePrix } from "@/lib/prix";
import { libelleTva } from "@/lib/tva";
import { dateJournal } from "@/lib/console/libelles";
import { phrasePrixChanges } from "@/lib/console/prix-casses";
import { LIBELLES_STATUT } from "@/lib/gestion/libelles";
import { LIMITE_LIGNES, type LigneImport } from "@/lib/console/import";
import { caracteristiqueDe, GROUPES_CHAMPS, libelleCible, manques, rapproche, type Colonne } from "@/lib/console/import-colonnes";
import { changementsDits, choixDeClair, colonneDouteuse, enVitrineDit, groupesAlertes, phraseBilan, phraseCommandesAuPrix, poidsLisible, resumeChangements, type AnnulationImport, type ArticleChange, type CommandeAuPrix, type ImportListe, type ImportLu, type LigneDite } from "@/lib/console/import-ecran";

/* ============================================================================
   L'IMPORT D'UN FICHIER, ÉTAPE PAR ÉTAPE — le même écran au backoffice du
   commerçant (Catalogue → « Importer un fichier ») et à la console :
     1. le fichier ; 2. vos colonnes ; 3. vérifier ; 4. c'est importé.
   Tout est rendu par le serveur : des formulaires ordinaires, qui marchent sans
   script. Rien ne s'écrit au catalogue avant le bouton « Importer ».
   (data-rechargement : chaque étape arrive en haut de sa page, pas au milieu.)
   ========================================================================== */

/** Un motif de la base, avec ses espaces insécables : « une virgule oubliée ? » ne se coupe pas avant son signe.
 *  (La base dit « déclinaison » ; à l'écran, on dit « version ».) */
const motif = (m: string) => m.replace(/déclinaison/g, "version").replace(/ ([?!;:»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
const n = (x: number) => x.toLocaleString("fr-FR");
const s = (x: number, un: string, plusieurs = `${un}s`) => `${n(x)} ${x > 1 ? plusieurs : un}`;

const ETAPES = ["Le fichier", "Vos colonnes", "Vérifier", "Importé"] as const;

export function EtapesImport({ etape }: { etape: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="imp-etapes" aria-label="Les étapes de l'import">
      {ETAPES.map((nom, i) => (
        <li key={nom} data-etat={i + 1 < etape || etape === 4 ? "fait" : i + 1 === etape ? "ici" : undefined} aria-current={i + 1 === etape ? "step" : undefined}>
          <span className="imp-etape-numero" aria-hidden="true">{i + 1 < etape || etape === 4 ? <Icone nom="coche" taille={12} /> : i + 1}</span>
          <span>{nom}</span>
        </li>
      ))}
    </ol>
  );
}

/* ---------------------------------------------------------------- 1 */

const ETATS: Record<ImportListe["statut"], { texte: string; classe: string }> = {
  colonnes: { texte: "À finir", classe: "ui-etat-ambre" },
  pret: { texte: "À finir", classe: "ui-etat-ambre" },
  applique: { texte: "Importé", classe: "ui-etat-vert" },
  annule: { texte: "Annulé", classe: "" },
};

export function DeposerImport({ base, erreur, ok, derniers = [], rayons = [] }: { base: string; erreur?: string; ok?: string; derniers?: ImportListe[]; rayons?: string[] }) {
  return (
    <div className="pile">
      <EtapesImport etape={1} />
      {ok ? <p className="message message-succes" role="status">{ok}</p> : null}
      <form action={`${base}/deposer`} method="post" encType="multipart/form-data" className="carte formulaire">
        {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        <div className="champ">
          <label htmlFor="fichier">Le fichier de vos articles</label>
          <ChoixFichier id="fichier" name="fichier" required aideId="fichier-aide" accept=".xlsx,.csv,.txt,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain" />
          <p className="aide" id="fichier-aide">
            Excel (.xlsx) ou CSV, tel que votre caisse ou votre fournisseur le sort. {n(LIMITE_LIGNES)} lignes et 5 Mo au plus ; seule la première feuille est lue.
          </p>
        </div>
        <div className="imp-pied">
          <button type="submit" className="btn btn-primaire">Continuer</button>
          <span className="aide">Rien ne change encore : vous choisissez vos colonnes, puis vous vérifiez.</span>
        </div>
      </form>

      {derniers.length ? (
        <section className="carte" aria-labelledby="t-derniers">
          <h2 id="t-derniers">Les derniers imports</h2>
          <ul className="imp-derniers" role="list">
            {derniers.map((i) => (
              <li key={i.id}>
                <Link href={`${base}/${i.id}`}>
                  <span className="imp-dernier-nom"><Icone nom="fichier" taille={16} /> <b>{i.fichier}</b></span>
                  <span className="discret">
                    {dateJournal(i.annule_le ?? i.applique_le ?? i.created_at)}
                    {i.origine === "console" ? " · par SkanEcom" : i.acteur ? ` · ${i.acteur}` : ""}
                    {i.bonnes !== null && i.statut !== "colonnes" ? ` · ${s(i.bonnes, "ligne")}${i.refusees ? `, ${s(i.refusees, "refusée")}` : ""}` : ""}
                    {i.prix?.changes ? ` · ${phrasePrixChanges(i.prix)}` : ""}
                    {i.commandes ? <b className="imp-dernier-alerte"> · {s(i.commandes, "commande passée", "commandes passées")} à ces prix</b> : null}
                  </span>
                  <span className={`ui-etat ${ETATS[i.statut].classe}`}>{ETATS[i.statut].texte}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="carte" aria-labelledby="t-format">
        <div className="carte-tete">
          <div>
            <h2 id="t-format">Ce que le fichier doit contenir</h2>
            <p>Une ligne par article. Les colonnes s&apos;appellent comme vous voulez, dans l&apos;ordre que vous voulez.</p>
          </div>
          <a className="btn btn-second" href={`${base}/modele.csv`} download><Icone nom="telecharger" /> Un modèle</a>
        </div>
        <ul className="imp-format">
          <li><b>Pour créer des articles</b> : le nom et le prix de vente. Votre cahier recopié suffit (article, taille, couleur, prix, quantité, rayon) ; nous donnons une référence à chacun.</li>
          <li><b>Un article en plusieurs tailles ou couleurs</b> : une ligne pour chacune, le même nom sur chaque ligne, et une colonne pour la taille ou la couleur.</li>
          <li><b>Pour mettre à jour</b> : la référence, ou le nom avec sa taille et sa couleur, et une seule colonne suffisent (les prix, le stock, le poids). Une cellule vide ne remplace rien.</li>
          <li><b>Pour aller plus loin</b> : code-barres ou ISBN, marque ou éditeur, description, TVA, prix d&apos;achat HT, prix pro, prix barré, poids, et ce que vous voulez dire de l&apos;article (auteur, matière…).</li>
          <li><b>Le rayon</b> : « Outillage &gt; Perceuses » pour un sous-rayon.{rayons.length ? <> Déjà dans la boutique, à reprendre tels quels : {rayons.join(", ")}.</> : null}</li>
          <li><b>Le code-barres</b> : dans Excel, mettez sa colonne en « Texte », sinon il est arrondi.</li>
        </ul>
        <p className="aide mt-3">Un import n&apos;efface jamais un article. Il s&apos;annule pendant 30 jours, pour tout ce qui n&apos;a pas bougé depuis.</p>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- 2 */

function ChoixColonne({ c, imp }: { c: Colonne; imp: ImportLu }) {
  const { lieux, attributs } = imp.contexte;
  const seules = ["stock_a_vendre", "adresse"].filter((x) => c.cible === x);
  // La caractéristique que cette colonne ajouterait, si la boutique ne l'a pas déjà.
  const sienne = c.nouvelle ?? caracteristiqueDe(c.nom, c.exemples);
  const nouvelle = sienne.cle && !attributs.some((a) => a.cle === sienne.cle) ? sienne : null;
  return (
    <Liste name={`c.${c.index}`} id={`c-${c.index}`} className="entree" defaultValue={c.cible} aria-describedby={c.note ? `c-${c.index}-note` : undefined}>
      <option value="ignorer">Ignorer cette colonne</option>
      {seules.map((x) => <option key={x} value={x}>{libelleCible(x, imp.contexte)}</option>)}
      {GROUPES_CHAMPS.map((g) => (
        <optgroup key={g.titre} label={g.titre}>
          {g.champs.map((x) => <option key={x.cible} value={x.cible}>{x.libelle}</option>)}
        </optgroup>
      ))}
      {lieux.length ? (
        <optgroup label="Le stock d'un lieu">
          {lieux.map((l) => <option key={l.id} value={`lieu:${l.id}`}>Stock : {l.nom}</option>)}
        </optgroup>
      ) : null}
      {attributs.length || nouvelle ? (
        <optgroup label="La fiche technique">
          {nouvelle ? <option value="car+">Nouvelle : {nouvelle.label}{nouvelle.unite ? ` (${nouvelle.unite})` : ""}</option> : null}
          {attributs.map((a) => <option key={a.cle} value={`car:${a.cle}`}>{a.label}{a.unite ? ` (${a.unite})` : ""}</option>)}
        </optgroup>
      ) : null}
    </Liste>
  );
}

export function ColonnesImport({ imp, base, entete: voulue, choix, erreur }: { imp: ImportLu; base: string; entete?: string; choix?: string; erreur?: string }) {
  const max = Math.min(30, imp.tete.length);
  const lue = Number.parseInt(voulue ?? "", 10);
  const entete = Number.isInteger(lue) && lue >= -1 && lue < max ? lue : imp.entete;
  // Ce qui a déjà été choisi (retour en arrière, choix refusé), sinon ce que les noms laissent comprendre.
  const cibles = choixDeClair(choix);
  const colonnes = rapproche(imp.tete, entete, imp.contexte).map((c, i) => {
    const avant = cibles[i] ?? (imp.statut === "pret" && entete === imp.entete ? imp.colonnes.find((x) => x.index === c.index)?.cible : undefined);
    return avant && avant !== c.cible ? { ...c, cible: avant, note: undefined } : c;
  });
  const inconnues = colonnes.filter((c) => !c.reconnue && c.cible === "ignorer").length;
  const page = `${base}/${imp.id}`;
  const titreLigne = (l: string[]) => l.filter((x) => x?.trim()).slice(0, 4).join(", ").slice(0, 60) || "(vide)";
  return (
    <div className="pile">
      <EtapesImport etape={2} />
      {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
      <form action={`${page}/verifier`} method="post" data-rechargement className="carte formulaire">
        <input type="hidden" name="entete" value={entete} />
        <div>
          <h2>Que contient chaque colonne ?</h2>
          <p className="aide mt-1">
            {inconnues === 0
              ? "Toutes vos colonnes sont reconnues. Relisez, corrigez si besoin."
              : `${s(inconnues, "colonne n'est pas reconnue et sera ignorée", "colonnes ne sont pas reconnues et seront ignorées")}, sauf si vous dites ce qu'elle${inconnues > 1 ? "s contiennent" : " contient"}.`}
          </p>
        </div>
        <ul className="imp-colonnes" role="list">
          <li className="imp-colonnes-tete" aria-hidden="true"><span>Dans votre fichier</span><span>Trois exemples</span><span>Au catalogue</span></li>
          {colonnes.map((c) => (
            <li key={c.index} data-ignoree={c.cible === "ignorer" ? "" : undefined}>
              <label htmlFor={`c-${c.index}`} className="imp-colonne-nom">{c.nom}</label>
              <span className="imp-exemples">{c.exemples.length ? c.exemples.map((x) => <span key={x}>{x}</span>) : <i>toujours vide</i>}</span>
              <span className="imp-colonne-choix">
                <ChoixColonne c={c} imp={imp} />
                {c.note ? <span className="aide" id={`c-${c.index}-note`}>{c.note}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        {manques(colonnes).map((phrase) => <p key={phrase} className="message">{phrase}</p>)}
        <div className="imp-pied">
          <button type="submit" className="btn btn-primaire">Vérifier les lignes</button>
          <span className="aide">Rien ne change encore au catalogue.</span>
        </div>
        <AttenteImport texte={`Vérification de ${s(imp.nb_lignes, "ligne")}…`} lignes={imp.nb_lignes} parSeconde={2000} />
      </form>

      <form method="get" action={page} className="imp-entete">
        <input type="hidden" name="etape" value="colonnes" />
        <label htmlFor="entete">Les noms de colonnes sont à la ligne</label>
        <Liste id="entete" name="entete" className="entree" defaultValue={String(entete)} data-envoi-auto>
          {imp.tete.slice(0, max).map((l, i) => (l.some((x) => x?.trim()) ? <option key={i} value={i}>{i + 1} : {titreLigne(l)}</option> : null))}
          <option value="-1">Aucune : le fichier n&apos;a pas de noms de colonnes</option>
        </Liste>
        <noscript><button type="submit" className="btn btn-second">Relire</button></noscript>
        <EnvoiAuChangement />
      </form>
    </div>
  );
}

/* ---------------------------------------------------------------- 3 */

function Chiffre({ valeur, libelle, ton }: { valeur: number; libelle: string; ton?: "bon" | "attention" | "refus" }) {
  return (
    <div className="imp-chiffre" data-ton={valeur > 0 ? ton : undefined}>
      <b>{n(valeur)}</b>
      <span>{libelle}</span>
    </div>
  );
}

function Lignes({ lignes, total }: { lignes: LigneDite[]; total: number }) {
  return (
    <>
      <ul className="imp-lignes" role="list">
        {lignes.map((l, i) => (
          <li key={`${l.ligne}-${i}`}>
            <span className="imp-ligne-numero">Ligne {l.ligne}</span>
            <span className="imp-ligne-article"><b>{l.produit || "Sans nom"}</b>{l.reference ? <span className="discret"> {l.reference}</span> : null}</span>
            <span className="imp-ligne-motifs">{l.motifs.map((m) => <span key={m}>{motif(m)}</span>)}</span>
          </li>
        ))}
      </ul>
      {total > lignes.length ? <p className="aide mt-2">Et {n(total - lignes.length)} autres.</p> : null}
    </>
  );
}

function Refusees({ imp, page }: { imp: ImportLu; page: string }) {
  const nombre = imp.rapport.refusees;
  if (!nombre) return null;
  return (
    <section className="carte" aria-labelledby="t-refusees">
      <div className="carte-tete">
        <div>
          <h2 id="t-refusees">{s(nombre, "ligne refusée", "lignes refusées")}</h2>
          <p>Les autres passent sans {nombre > 1 ? "elles" : "elle"}. Téléchargez, corrigez, puis redéposez le fichier corrigé.</p>
        </div>
        {imp.lisible ? <a className="btn btn-second" href={`${page}/refusees`} download><Icone nom="telecharger" /> Télécharger {nombre > 1 ? `les ${n(nombre)} lignes` : "la ligne"}</a> : null}
      </div>
      <Lignes lignes={imp.rapport.refus} total={nombre} />
    </section>
  );
}

/** Ce qui change sur des articles déjà là : chaque valeur, avant puis après. Au-delà de huit, le reste s'ouvre. */
function Changes({ articles, total }: { articles: ArticleChange[]; total: number }) {
  const liste = (x: ArticleChange[]) => (
    <ul className="imp-lignes imp-changes" role="list">
      {x.map((a, i) => (
        <li key={`${a.reference}-${i}`}>
          <span className="imp-ligne-article"><b>{a.article}</b>{a.reference ? <span className="discret"> {a.reference}</span> : null}</span>
          <span className="imp-ligne-motifs">
            {changementsDits(a.valeurs).map((c) => (
              <span key={c.cle} data-fort={c.fort ? "" : undefined}>
                {c.libelle} : <span className="imp-avant">{c.avant}</span> <span aria-hidden="true">→</span><span className="sr-only"> devient </span> <b>{c.apres}</b>
                {c.ecart ? <span className="imp-ecart"> {c.ecart}</span> : null}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {liste(articles.slice(0, 8))}
      {articles.length > 8 ? (
        <div className="imp-sortes">
          <details>
            <summary>{articles.length < total ? `Les ${n(articles.length - 8)} suivants` : `Les ${n(articles.length - 8)} autres`}</summary>
            {liste(articles.slice(8))}
          </details>
        </div>
      ) : null}
      {total > articles.length ? <p className="aide mt-2">Et {n(total - articles.length)} de plus, qui changent moins.</p> : null}
    </>
  );
}

type ColonneApercu = { titre: string; valeur: (l: LigneImport) => string; nombre?: boolean; large?: boolean; serre?: boolean };

/** Les colonnes de l'aperçu : celles que le fichier remplit, dans l'ordre d'une fiche. */
function colonnesApercu(imp: ImportLu): ColonneApercu[] {
  const prix = (x: number | null) => (x === null ? "" : formatePrix(x));
  const lieux = imp.contexte.lieux;
  // Un code-barres laissé de côté ne se montre pas comme s'il allait entrer.
  const codeEcarte = new Set((imp.rapport.alertes ?? []).filter((l) => l.motifs.some((m) => /code-barres/i.test(m))).map((l) => l.ligne));
  const toutes: ColonneApercu[] = [
    { titre: "Référence", serre: true, valeur: (l) => l.reference },
    { titre: "Article", large: true, valeur: (l) => l.produit },
    ...imp.axes.map((a) => ({ titre: a.label, valeur: (l: LigneImport) => l.options[a.cle] ?? "" })),
    { titre: "Rayon", valeur: (l) => l.rayon.map((x) => x.nom).join(" › ") },
    { titre: "Marque", valeur: (l) => l.marque ?? "" },
    { titre: "Prix TTC", nombre: true, valeur: (l) => prix(l.prix_millimes) },
    { titre: "Prix HT", nombre: true, valeur: (l) => prix(l.prix_ht_millimes) },
    { titre: "Prix pro", nombre: true, valeur: (l) => prix(l.prix_pro_millimes) },
    { titre: "Achat HT", nombre: true, valeur: (l) => prix(l.prix_achat_millimes) },
    { titre: "TVA", nombre: true, valeur: (l) => (l.tva === null ? "" : libelleTva(l.tva)) },
    { titre: "Stock", nombre: true, valeur: (l) => (l.stock === null ? "" : n(l.stock)) },
    ...lieux.map((x) => ({ titre: `Stock ${x.nom}`, nombre: true, valeur: (l: LigneImport) => (l.stock_lieux[x.id] === undefined ? "" : n(l.stock_lieux[x.id])) })),
    { titre: "Poids", nombre: true, valeur: (l) => (l.poids_grammes === null ? "" : poidsLisible(l.poids_grammes)) },
    { titre: "Code-barres", valeur: (l) => (codeEcarte.has(l.ligne) ? "" : l.code_barres ?? "") },
    ...(imp.rapport.caracteristiques ?? []).map((c) => ({ titre: c.label, valeur: (l: LigneImport) => (l.caracteristiques[c.cle] ? `${l.caracteristiques[c.cle]}${c.unite ? ` ${c.unite}` : ""}` : "") })),
  ];
  return toutes.filter((c) => imp.apercu.some((l) => c.valeur(l) !== ""));
}

export function VerifierImport({ imp, base, console: dansLaConsole, erreur, ouverte }: { imp: ImportLu; base: string; console: boolean; erreur?: string; ouverte: boolean }) {
  const r = imp.rapport;
  const page = `${base}/${imp.id}`;
  const { lieux, achats, pros, tva_defaut } = imp.contexte;
  const apercu = colonnesApercu(imp);
  const arrivages = lieux.find((l) => l.recoit) ?? lieux[0];
  const fiches = r.variantes_modifiees > 0 && imp.colonnes.some((c) => ["produit", "rayon", "marque", "description"].includes(c.cible));
  const nouveautes = r.variantes_nouvelles - r.produits_nouveaux;
  const change = r.changements?.total ? r.changements : null;
  const faits = [
    r.produits_nouveaux ? <><b>{s(r.produits_nouveaux, "nouvel article", "nouveaux articles")}</b>{nouveautes > 0 ? `, ${s(r.variantes_nouvelles, "référence")} avec leurs versions` : ""}</> : r.variantes_nouvelles ? <b>{s(r.variantes_nouvelles, "nouvelle version", "nouvelles versions")}</b> : null,
    r.variantes_modifiees ? <><b>{s(r.variantes_modifiees, "référence déjà au catalogue", "références déjà au catalogue")}</b>, {change ? <>{r.variantes_modifiees > 1 ? "mises" : "mise"} à jour. {resumeChangements(change).join(" ; ")}{change.pareils ? ` ; ${s(change.pareils, "déjà à jour", "déjà à jour")}` : ""}</> : "déjà à jour : rien n'y change"}</> : null,
    r.references_donnees ? <><b>{s(r.references_donnees, "référence donnée", "références données")}</b> par nous, d&apos;après {imp.colonnes.some((c) => c.cible === "code_barres") ? "le code-barres, ou le nom quand il manque" : "le nom, la taille et la couleur"} : elles se changent sur les fiches</> : null,
    r.caracteristiques_nouvelles?.length ? <><b>{s(r.caracteristiques_nouvelles.length, "nouvelle caractéristique", "nouvelles caractéristiques")}</b> pour vos fiches : {r.caracteristiques_nouvelles.join(", ")}</> : null,
    r.avec_stock ? <><b>{s(r.pieces, "pièce")}</b> en stock, pour {formatePrix(r.valeur)} au prix de vente</> : null,
    // L'alerte ne sonne pas pour ce qui vient d'arriver (…_stock_bas_raisonnable) : le dire, sinon « stock bas » paraît faux.
    r.avec_stock && !imp.colonnes.some((c) => c.cible === "seuil") ? <>Votre alerte de stock bas s&apos;applique à tous. Un article qui arrive déjà avec si peu de pièces ne passera en « stock bas » qu&apos;à la prochaine pièce vendue</> : null,
    r.avec_achat ? <><b>{s(r.avec_achat, "prix d'achat", "prix d'achat")}</b>, que seuls le propriétaire et les administrateurs voient</> : null,
    r.avec_pro ? <><b>{s(r.avec_pro, "prix pro", "prix pro")}</b>{pros ? "" : ", gardés pour le jour où vous ouvrirez les comptes professionnels"}</> : null,
    r.avec_tva ? <><b>{s(r.avec_tva, "taux de TVA", "taux de TVA")}</b>{r.avec_tva >= r.bonnes ? "" : tva_defaut !== null ? ` ; les autres lignes suivent le taux habituel de la boutique, ${libelleTva(tva_defaut)}` : ` ; ${s(r.bonnes - r.avec_tva, "ligne n'en a pas", "lignes n'en ont pas")}`}</> : null,
    r.codes_barres ? <><b>{s(r.codes_barres, "code-barres", "codes-barres")}</b>, lus ensuite par la douchette et la caméra</> : null,
    r.avec_poids ? <><b>{s(r.avec_poids, "poids", "poids")}</b></> : null,
    r.fiches_techniques ? <><b>{s(r.fiches_techniques, "fiche technique", "fiches techniques")}</b> : {(r.caracteristiques ?? []).map((c) => c.label).join(", ")}</> : null,
  ].filter(Boolean);
  return (
    <div className="pile">
      <EtapesImport etape={3} />
      {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
      <div className="imp-chiffres">
        <Chiffre valeur={r.bonnes} libelle={r.bonnes > 1 ? "lignes à importer" : "ligne à importer"} ton="bon" />
        <Chiffre valeur={r.a_regarder} libelle="à regarder" ton="attention" />
        <Chiffre valeur={r.refusees} libelle={r.refusees > 1 ? "refusées" : "refusée"} ton="refus" />
      </div>

      {r.bonnes === 0 ? (
        <p className="message message-erreur" role="alert">
          Aucune ligne ne peut être importée. Une colonne est peut-être mal choisie : <Link href={`${page}?etape=colonnes`}>revoyez vos colonnes</Link>, ou corrigez le fichier.
        </p>
      ) : (
        <>
        {colonneDouteuse(r.changements) ? (
          <p className="message message-erreur" role="alert">
            {s(r.changements!.forts, "prix double, ou tombe de moitié", "prix doublent, ou tombent de moitié")}. La colonne du prix est peut-être mal choisie : <Link href={`${page}?etape=colonnes`}>revoyez vos colonnes</Link> avant d&apos;importer.
          </p>
        ) : null}
        <form action={`${page}/appliquer`} method="post" data-rechargement className="carte formulaire" aria-labelledby="t-importer">
          <h2 id="t-importer">{r.variantes_nouvelles ? "Ce qui va entrer au catalogue" : "Ce que le fichier met à jour"}</h2>
          <ul className="imp-faits">{faits.map((f, i) => <li key={i}>{f}</li>)}</ul>

          {r.variantes_nouvelles ? (
            <fieldset className="choix imp-choix">
              <legend>Les nouveaux articles</legend>
              <label className="choix-carte">
                <input type="radio" name="etat" value="brouillon" defaultChecked />
                <span><b>En brouillon</b><span className="aide">Vous les relisez, vous ajoutez les photos, puis vous les mettez en vitrine.</span></span>
              </label>
              <label className="choix-carte">
                <input type="radio" name="etat" value="vitrine" />
                <span><b>En vitrine tout de suite</b><span className="aide">{enVitrineDit(ouverte)}{imp.colonnes.some((c) => c.cible === "rayon" || c.cible === "sous_rayon") ? "" : " Votre fichier n'a pas de rayon : ils ne seront que dans « Tout le catalogue » et la recherche."}</span></span>
              </label>
              {r.avec_publie ? <p className="aide">Votre fichier le dit déjà pour {s(r.avec_publie, "ligne")} : c&apos;est lui qui décide pour {r.avec_publie > 1 ? "elles" : "elle"}.</p> : null}
            </fieldset>
          ) : null}

          {arrivages && imp.colonnes.some((c) => c.cible === "stock" || c.cible === "stock_a_vendre") ? (
            <div className="champ">
              <label htmlFor="lieu">Où est ce stock ?</label>
              <Liste id="lieu" name="lieu" className="entree" defaultValue={arrivages.id}>
                {lieux.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
              </Liste>
              <p className="aide">Le stock de vos autres lieux ne change pas.</p>
            </div>
          ) : null}

          {r.rayons_nouveaux.length ? (
            <div className="champ">
              <input type="hidden" name="rayons_vus" value="1" />
              <label className="case">
                <input type="checkbox" name="rayons" value="1" defaultChecked />
                <span><b>Créer {r.rayons_nouveaux.length > 1 ? `les ${n(r.rayons_nouveaux.length)} rayons` : "le rayon"} que la boutique n&apos;a pas</b> : {r.rayons_nouveaux.slice(0, 20).join(", ")}{r.rayons_nouveaux.length > 20 ? "…" : ""}</span>
              </label>
              <p className="aide">Décoché, ces articles arrivent sans rayon.</p>
            </div>
          ) : null}
          {fiches ? (
            <label className="case">
              <input type="checkbox" name="fiches" value="1" />
              <span><b>Remplacer aussi les fiches déjà au catalogue</b> : leur nom, leur rayon, leur marque et leur description prennent ceux du fichier. Décoché, seuls les prix, le stock et les codes changent.</span>
            </label>
          ) : null}
          {r.avec_achat && !achats && !dansLaConsole ? (
            <label className="case">
              <input type="checkbox" name="suivre_achats" value="1" defaultChecked />
              <span><b>Suivre les prix d&apos;achat</b> : ils s&apos;affichent sur chaque fiche, avec la marge. Cela se change dans les réglages.</span>
            </label>
          ) : null}

          <div className="imp-pied">
            <button type="submit" className="btn btn-primaire">Importer {r.bonnes > 1 ? `les ${n(r.bonnes)} lignes` : "la ligne"}</button>
            <Link href={`${page}?etape=colonnes`} className="btn btn-second">Revoir les colonnes</Link>
          </div>
          <AttenteImport texte={`Import de ${s(r.bonnes, "ligne")} en cours…`} lignes={r.bonnes} parSeconde={450} />
        </form>
        </>
      )}

      {change ? (
        <section className="carte" aria-labelledby="t-change">
          <div className="carte-tete">
            <div>
              <h2 id="t-change">Ce qui change sur {s(change.total, "article déjà là", "articles déjà là")}</h2>
              <p>
                La valeur d&apos;aujourd&apos;hui, puis celle du fichier.{change.par.prix ? " Les prix qui bougent le plus sont en haut." : ""}
                {change.par.stock ? " Les pièces déjà commandées sont retirées du stock compté : elles ne se vendent pas deux fois." : ""}
              </p>
            </div>
          </div>
          <Changes articles={change.lignes} total={change.total} />
        </section>
      ) : null}

      <Refusees imp={imp} page={page} />

      {r.a_regarder ? (
        <section className="carte" aria-labelledby="t-regarder">
          <div className="carte-tete">
            <div>
              <h2 id="t-regarder">{s(r.a_regarder, "ligne")} à regarder</h2>
              <p>{r.a_regarder > 1 ? "Elles seront importées" : "Elle sera importée"}. Ce qui est signalé est laissé de côté, ou mérite un coup d&apos;œil.</p>
            </div>
          </div>
          <div className="imp-sortes">
            {groupesAlertes(r.alertes).map((g) => (
              // Peu de lignes : elles se lisent d'emblée ; beaucoup, elles s'ouvrent.
              <details key={g.titre} open={g.nombre <= 5}>
                <summary><span>{g.titre}</span> <span className="compte-onglet">{n(g.nombre)}</span></summary>
                <Lignes lignes={g.lignes} total={g.nombre} />
              </details>
            ))}
          </div>
        </section>
      ) : null}

      {imp.apercu.length ? (
        <section className="carte defile" aria-labelledby="t-apercu">
          <h2 id="t-apercu">Aperçu{r.bonnes > imp.apercu.length ? ` des ${imp.apercu.length} premières lignes` : ""}</h2>
          <table className="tableau mt-3">
            <thead><tr>{apercu.map((c) => <th key={c.titre} className={c.nombre ? "imp-nombre" : c.large ? "imp-large" : c.serre ? "whitespace-nowrap" : undefined}>{c.titre}</th>)}</tr></thead>
            <tbody>
              {imp.apercu.map((l) => (
                <tr key={l.ligne}>{apercu.map((c) => <td key={c.titre} className={c.nombre ? "imp-nombre" : c.large ? "imp-large" : c.serre ? "whitespace-nowrap" : undefined}>{c.valeur(l)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- 4 */

/** Les commandes passées aux prix de cet import : l'annuler ne les change pas. */
function CommandesAuPrix({ commandes, slug, dansLaConsole }: { commandes: CommandeAuPrix[] | null | undefined; slug: string; dansLaConsole: boolean }) {
  if (!commandes?.length) return null;
  // Parties ou livrées, il n'y a plus rien à décider avant l'envoi.
  const aDecider = commandes.filter((c) => ["a_arbitrer", "recue", "confirmee"].includes(c.statut)).length;
  return (
    <div className="message message-attention"><div className="imp-commandes">
      <p><b>{phraseCommandesAuPrix(commandes)}</b></p>
      <ul role="list">
        {commandes.slice(0, 40).map((c) => (
          <li key={c.id}>
            {dansLaConsole ? <b>{c.numero}</b> : <Link href={`/gestion/${slug}/commandes/${c.numero}`}>{c.numero}</Link>}
            <span className="discret"> · {dateJournal(c.le)} · {(LIBELLES_STATUT[c.statut] ?? c.statut).toLowerCase()}{c.manque > 0 ? ` · il manque ${formatePrix(c.manque)}` : c.manque < 0 ? ` · ${formatePrix(-c.manque)} de trop` : ""}</span>
          </li>
        ))}
      </ul>
      {commandes.length > 40 ? <p>Et {n(commandes.length - 40)} autres.</p> : null}
      <p>
        Annuler l&apos;import ne {commandes.length > 1 ? "les change" : "la change"} pas : une commande garde le prix de son client.{aDecider ? ` ${dansLaConsole
          ? `Prévenez le commerçant avant qu'il n'expédie ${aDecider > 1 ? `les ${n(aDecider)} qui ne sont pas parties` : "celle qui n'est pas partie"} : sa fiche de commande le dit aussi.`
          : `Avant d'expédier ${aDecider > 1 ? `les ${n(aDecider)} qui ne sont pas parties` : "celle qui n'est pas partie"}, décidez : l'honorer à ce prix, ou appeler le client.`}` : ""}
      </p>
    </div></div>
  );
}

export function ResultatImport({ imp, base, console: dansLaConsole, ok, erreur, simulation, nomDe }: {
  imp: ImportLu; base: string; console: boolean; ok?: string; erreur?: string;
  /** Le nom de qui a fait le geste, au lieu de son adresse. */
  nomDe: (qui: string) => string;
  /** Ce qu'annuler ferait, quand on le demande (?annuler=1). */
  simulation?: AnnulationImport | null;
}) {
  const b = imp.bilan;
  const page = `${base}/${imp.id}`;
  const catalogue = dansLaConsole ? `/boutiques/${imp.boutique.slug}` : `/gestion/${imp.boutique.slug}/produits`;
  const annule = imp.statut === "annule";
  const brouillon = b && b.produits_nouveaux > 0 && b.etat === "brouillon" && !annule;
  return (
    <div className="pile">
      <EtapesImport etape={4} />
      {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
      {annule
        ? <p className="message" role="status">{ok ?? `Import annulé le ${dateJournal(imp.annule_le!)}${imp.annule_par ? ` par ${nomDe(imp.annule_par)}` : ""}.`}</p>
        : <p className="message message-succes" role="status">{ok ?? (b ? phraseBilan(b) : "C'est importé.")}</p>}
      {annule ? <CommandesAuPrix commandes={imp.commandes} slug={imp.boutique.slug} dansLaConsole={dansLaConsole} /> : null}

      {simulation && !annule ? (
        <section className="carte imp-annulation" aria-labelledby="t-annulation">
          <h2 id="t-annulation">Annuler cet import ?</h2>
          <ul className="imp-faits">
            {simulation.articles_retires ? <li><b>{s(simulation.articles_retires, "article créé", "articles créés")}</b> par cet import {simulation.articles_retires > 1 ? "disparaissent" : "disparaît"} du catalogue</li> : null}
            {simulation.declinaisons_retirees ? <li><b>{s(simulation.declinaisons_retirees, "version ajoutée", "versions ajoutées")}</b> à des articles existants {simulation.declinaisons_retirees > 1 ? "disparaissent" : "disparaît"}</li> : null}
            {simulation.remis ? <li><b>{s(simulation.remis, "référence")}</b> {simulation.remis > 1 ? "reprennent leurs valeurs" : "reprend ses valeurs"} d&apos;avant</li> : null}
            {simulation.stocks_rendus ? <li><b>{s(simulation.stocks_rendus, "stock")}</b> {simulation.stocks_rendus > 1 ? "reviennent" : "revient"} au compte d&apos;avant, par un mouvement au journal</li> : null}
            {simulation.rayons_retires ? <li><b>{s(simulation.rayons_retires, "rayon vide", "rayons vides")}</b> {simulation.rayons_retires > 1 ? "s'en vont" : "s'en va"}</li> : null}
            {!(simulation.articles_retires + simulation.declinaisons_retirees + simulation.remis + simulation.stocks_rendus + simulation.rayons_retires) ? <li>Rien à défaire : tout a bougé depuis.</li> : null}
          </ul>
          {simulation.remis_lignes?.length ? (
            <div>
              <p><b>Ce qui revient</b> <span className="discret">(la valeur d&apos;aujourd&apos;hui, puis celle d&apos;avant l&apos;import)</span></p>
              <Changes articles={simulation.remis_lignes} total={simulation.remis} />
            </div>
          ) : null}
          {simulation.gardes_total ? (
            <>
              <p className="message">{s(simulation.gardes_total, "article a bougé depuis l'import et restera tel quel", "articles ont bougé depuis l'import et resteront tels quels")} :</p>
              <ul className="imp-lignes" role="list">
                {simulation.gardes.slice(0, 30).map((g, i) => (
                  <li key={i}><span className="imp-ligne-numero">{g.reference ?? ""}</span><span className="imp-ligne-article"><b>{g.article}</b></span><span className="imp-ligne-motifs"><span>{motif(g.motif)}</span></span></li>
                ))}
              </ul>
              {simulation.gardes_total > 30 ? <p className="aide">Et {n(simulation.gardes_total - 30)} autres.</p> : null}
            </>
          ) : null}
          <CommandesAuPrix commandes={simulation.commandes} slug={imp.boutique.slug} dansLaConsole={dansLaConsole} />
          <form action={`${page}/annuler`} method="post" data-rechargement className="imp-pied">
            <button type="submit" className="btn btn-danger">Oui, annuler l&apos;import</button>
            <Link href={page} className="btn btn-second">Le garder</Link>
          </form>
        </section>
      ) : null}

      {!annule && !simulation ? (
        <section className="carte" aria-labelledby="t-suite">
          <h2 id="t-suite">Et maintenant</h2>
          {brouillon ? (
            <p className="mt-2">Les nouveaux articles sont en brouillon : vos clients ne les voient pas encore. Relisez-les, ajoutez leurs photos, puis cochez-les et mettez-les en vitrine d&apos;un geste.</p>
          ) : b?.produits_nouveaux ? <p className="mt-2">Les nouveaux articles sont en vitrine. Il leur manque sûrement une photo : un article avec photo se vend bien mieux.</p> : null}
          <div className="imp-pied mt-3">
            {brouillon && !dansLaConsole
              ? <Link href={`${catalogue}?filtre=brouillons`} className="btn btn-primaire">Voir les brouillons</Link>
              : <Link href={catalogue} className="btn btn-primaire">{dansLaConsole ? "Retour à la boutique" : "Voir le catalogue"}</Link>}
            <Link href={`${base}/photos`} className="btn btn-second">Déposer leurs photos</Link>
            <Link href={base} className="btn btn-second">Importer un autre fichier</Link>
          </div>
        </section>
      ) : null}

      {b ? (
        <section className="carte" aria-labelledby="t-bilan">
          <h2 id="t-bilan">Ce que l&apos;import a fait</h2>
          <dl className="imp-bilan">
            <div><dt>Fichier</dt><dd>{imp.fichier}</dd></div>
            <div><dt>Importé</dt><dd>{dateJournal(imp.applique_le!)}{imp.applique_par ? ` par ${nomDe(imp.applique_par)}` : ""}</dd></div>
            {annule ? <div><dt>Annulé</dt><dd>{dateJournal(imp.annule_le!)}{imp.annule_par ? ` par ${nomDe(imp.annule_par)}` : ""}</dd></div> : null}
            <div><dt>Articles créés</dt><dd>{n(b.produits_nouveaux)}{b.variantes_nouvelles !== b.produits_nouveaux ? ` (${s(b.variantes_nouvelles, "référence")})` : ""}</dd></div>
            {b.variantes_modifiees ? <div><dt>Références mises à jour</dt><dd>{n(b.changees)}{b.inchangees ? `, ${n(b.inchangees)} déjà à jour` : ""}</dd></div> : null}
            {b.prix?.changes ? <div><dt>Prix de vente</dt><dd>{phrasePrixChanges(b.prix)}</dd></div> : null}
            {b.avec_stock ? <div><dt>Stock</dt><dd>{b.lieux.length ? b.lieux.map((l) => `${l.nom} : ${s(l.pieces, "pièce")}`).join(", ") : s(b.pieces, "pièce")}</dd></div> : null}
            {b.rayons_crees.length ? <div><dt>Rayons créés</dt><dd>{b.rayons_crees.join(", ")}</dd></div> : null}
          </dl>
          {!annule && !simulation ? (
            <div className="imp-pied mt-4">
              <Link href={`${page}?annuler=1`} prefetch={false} className="btn btn-second btn-petit"><Icone nom="defaire" taille={14} /> Annuler cet import</Link>
              <span className="aide">Vous verrez d&apos;abord ce qui repart. Possible pendant 30 jours, pour ce qui n&apos;a pas bougé depuis.</span>
            </div>
          ) : null}
        </section>
      ) : null}

      {!annule && !simulation && imp.rapport.changements?.total ? (
        <section className="carte" aria-labelledby="t-a-change">
          <h2 id="t-a-change">Ce qui a changé sur {s(imp.rapport.changements.total, "article déjà là", "articles déjà là")}</h2>
          <Changes articles={imp.rapport.changements.lignes} total={imp.rapport.changements.total} />
        </section>
      ) : null}

      {!annule ? <Refusees imp={imp} page={page} /> : null}
    </div>
  );
}
