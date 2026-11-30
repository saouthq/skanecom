import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER, type Attribut } from "@/lib/gestion/catalogue";
import { suggestions } from "@/lib/gestion/suggestions-caracteristiques";

export const metadata: Metadata = { title: "Caractéristiques" };

type Rayon = { id: string; nom: string; parent: string | null };
type Couverture = Record<string, { concernes: number; renseignes: number; valeurs: { valeur: string; n: number }[]; part_nombres: number | null; unite_lue: string | null }>;

/** « 2000 » → « 2 000 W » : une valeur telle que la vitrine l'affiche. */
function lisible(v: string, a: Pick<Attribut, "type" | "unite">): string {
  const n = a.type === "nombre" && /^-?\d+(\.\d+)?$/.test(v) ? new Intl.NumberFormat("fr-FR").format(Number(v)) : v;
  return a.unite ? `${n} ${a.unite}` : n;
}

/* ============================================================================
   LES FICHES TECHNIQUES DE LA BOUTIQUE (B9) — les caractéristiques que ses
   produits affichent en tableau (puissance, tension, couple…) et sur
   lesquelles la vitrine filtre. Chacune a son unité, un type (nombre ou
   texte), et vaut pour les rayons choisis et leurs sous-rayons (aucun :
   tout le catalogue). Les valeurs se saisissent sur la fiche de chaque
   produit. Propriétaire et administrateur ; les autres lisent.
   ========================================================================== */
export default async function Caracteristiques({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; nom?: string; unite?: string; type?: string; aide?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const modifie = PEUT_MODIFIER.includes(boutique.role);
  const sb = await clientSession();
  const [{ data, error }, { data: couv }, { data: categories }] = await Promise.all([
    sb.rpc("gestion_attributs", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_attributs_couverture", { p_boutique_id: boutique.boutique_id }),
    sb.from("categories").select("id, nom_fr, nom_ar, parent_id, position").eq("boutique_id", boutique.boutique_id).order("position"),
  ]);
  if (error) throw new Error(`Caractéristiques illisibles : ${error.message}`);
  const attributs = (data ?? []) as Attribut[];
  const couverture = (couv ?? {}) as Couverture;
  const brutes = (categories ?? []) as { id: string; nom_fr: string | null; nom_ar: string | null; parent_id: string | null }[];
  const nomDe = new Map(brutes.map((c) => [c.id, c.nom_fr ?? c.nom_ar ?? "Rayon"]));
  // Les rayons, chaque parent suivi de ses sous-rayons.
  const rayons: Rayon[] = brutes
    .filter((c) => !c.parent_id)
    .flatMap((p) => [
      { id: p.id, nom: nomDe.get(p.id)!, parent: null },
      ...brutes.filter((c) => c.parent_id === p.id).map((c) => ({ id: c.id, nom: nomDe.get(c.id)!, parent: nomDe.get(p.id)! })),
    ]);
  const action = `/gestion/${slug}/produits/caracteristiques/action`;
  const page = `/gestion/${slug}/produits/caracteristiques`;
  const racines = rayons.filter((r) => !r.parent).length;
  const idees = suggestions(rayons.map((r) => r.nom), attributs.map((a) => a.label));
  // Une idée choisie (ou « Nouvelle » vide) préremplit le formulaire d'ajout.
  const pre = { label: messages.nom ?? "", unite: messages.unite ?? "", type: messages.type === "texte" ? "texte" : "nombre" };
  // L'exemple du guide : une vraie caractéristique de la boutique, sinon « Puissance ».
  const exemple = attributs.find((a) => couverture[a.id]?.valeurs.length) ?? null;
  const exVal = exemple ? lisible(couverture[exemple.id].valeurs[0].valeur, exemple) : "710 W";
  const guideOuvert = attributs.length < 3 || messages.aide === "1";

  const champsRayons = (a: Attribut | null) => (
    <fieldset className="choix">
      <legend>Rayons <span className="facultatif">(aucun : tout le catalogue)</span></legend>
      <div className="ft-rayons">
        {rayons.map((r) => (
          <label key={r.id} className="opt" data-sous={r.parent ? "" : undefined}>
            <input type="checkbox" name="rayons" value={r.id} defaultChecked={a ? a.rayons.some((x) => x.id === r.id) : false} />
            {r.nom}
          </label>
        ))}
      </div>
      <p className="aide">Un rayon vaut pour ses sous-rayons : « Outillage » suffit pour « Perceuses ».</p>
    </fieldset>
  );

  const champsCommuns = (a: Attribut | null, id: string) => (
    <div className="ft-champs">
      <div className="deux-colonnes">
        <div className="champ">
          <label htmlFor={`label-${id}`}>Nom</label>
          <input id={`label-${id}`} name="label" required maxLength={60} defaultValue={a?.label ?? pre.label} placeholder="Puissance, Tension…" />
        </div>
        <div className="champ">
          <label htmlFor={`unite-${id}`}>Unité <span className="facultatif">(facultatif)</span></label>
          <input id={`unite-${id}`} name="unite" maxLength={12} defaultValue={a?.unite ?? pre.unite} placeholder="W, V, Nm…" />
        </div>
      </div>
      <fieldset className="choix choix-2">
        <legend>Type</legend>
        <label className="choix-carte">
          <input type="radio" name="type" value="nombre" defaultChecked={(a?.type ?? pre.type) === "nombre"} />
          <span><b>Un nombre</b><span className="aide">710 W, 1,6 kg, 18 V : le client filtre par plage (« de 500 à 1 000 W ») et trie.</span></span>
        </label>
        <label className="choix-carte">
          <input type="radio" name="type" value="texte" defaultChecked={(a?.type ?? pre.type) === "texte"} />
          <span><b>Un texte</b><span className="aide">« Chrome-vanadium », « Sans fil » : le client coche les valeurs qu&apos;il veut.</span></span>
        </label>
      </fieldset>
      <div className="choix choix-2">
        <label className="choix-carte">
          <input type="checkbox" name="filtrable" value="1" defaultChecked={a ? a.filtrable : true} />
          <span><b>Filtrable</b><span className="aide">Un filtre de la vitrine, dans les rayons où des produits en ont une valeur.</span></span>
        </label>
        <label className="choix-carte">
          <input type="checkbox" name="en_carte" value="1" defaultChecked={a?.en_carte ?? false} />
          <span><b>Sur la carte du produit</b><span className="aide">Une pastille dans les listes (gabarit technique) : trois au plus.</span></span>
        </label>
      </div>
      {champsRayons(a)}
    </div>
  );

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Caractéristiques"
        description="Ce que vos produits affichent en fiche technique (puissance, tension, dimensions…), et sur quoi la vitrine filtre. Les valeurs se saisissent sur la fiche de chaque produit."
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {!modifie ? <p className="message">Lecture seule : le propriétaire ou l&apos;administrateur définit les caractéristiques.</p> : null}

        <details className="carte ft-guide" open={guideOuvert}>
          <summary className="ft-guide-titre"><Icone nom="question" /> Comment ça marche ? <span className="discret">Trois étapes, de la fiche technique au filtre de la vitrine</span></summary>
          <ol className="ft-etapes">
            <li>
              <span className="ft-etape-num">1</span>
              <b>Vous décrivez</b>
              <p>Une caractéristique, c&apos;est un nom, une unité, et un nombre ou un texte.</p>
              <div className="ft-apercu" aria-hidden="true">
                <span className="ft-apercu-puce">{exemple?.label ?? "Puissance"}</span>
                {exemple ? (exemple.unite ? <span className="ft-apercu-puce ft-apercu-doux">{exemple.unite}</span> : null) : <span className="ft-apercu-puce ft-apercu-doux">W</span>}
                <span className="ft-apercu-puce ft-apercu-doux">{exemple?.type === "texte" ? "texte" : "nombre"}</span>
              </div>
            </li>
            <li>
              <span className="ft-etape-num">2</span>
              <b>Vous remplissez</b>
              <p>Sur la fiche de chaque produit, ou ici, en série : « Compléter » liste ceux qui n&apos;ont pas encore de valeur.</p>
              <div className="ft-apercu" aria-hidden="true">
                <span className="ft-apercu-ligne"><span>Perceuse DCD796</span><span className="ft-apercu-champ">{exVal}</span></span>
                <span className="ft-apercu-ligne"><span>Meuleuse DWE4157</span><span className="ft-apercu-champ ft-apercu-vide">…</span></span>
              </div>
            </li>
            <li>
              <span className="ft-etape-num">3</span>
              <b>Le client compare et filtre</b>
              <p>Un tableau sur la fiche produit ; un filtre dans le rayon, s&apos;il est « filtrable ».</p>
              <div className="ft-apercu" aria-hidden="true">
                <span className="ft-apercu-tableau"><span>{exemple?.label ?? "Puissance"}</span><b>{exVal}</b></span>
                <span className="ft-apercu-filtre">{exemple?.label ?? "Puissance"} ▾</span>
              </div>
            </li>
          </ol>
        </details>

        <div className="grille-2">
          <section className="carte" aria-labelledby="t-attributs">
            <div className="carte-tete">
              <div>
                <h2 id="t-attributs" className="carte-titre-icone"><Icone nom="modules" /> Les caractéristiques</h2>
                <p>{attributs.length ? "Dans l'ordre de la fiche technique et des filtres." : "Aucune pour l'instant."}</p>
              </div>
            </div>
            {attributs.length === 0 ? (
              <div className="vide">
                <span className="vide-icone"><Icone nom="modules" taille={20} /></span>
                <strong>Pas encore de fiche technique</strong>
                <p>Définissez la première : sa valeur se saisira sur la fiche de chaque produit de ses rayons.</p>
              </div>
            ) : (
              <ul className="ft-liste" role="list">
                {attributs.map((a, i) => (
                  <li key={a.id} className="ft-attribut" id={`attr-${a.cle}`}>
                    <div className="ft-attribut-tete">
                      <div className="ft-attribut-texte">
                        <p className="ft-attribut-nom">
                          {a.label}
                          {a.unite ? <span className="ft-unite-puce">{a.unite}</span> : null}
                        </p>
                        <p className="ft-attribut-infos">
                          <span>{a.type === "nombre" ? "Nombre" : "Texte"}</span>
                          {a.filtrable ? <span className="ui-etat ui-etat-point ui-etat-vert">Filtrable</span> : null}
                          {a.en_carte ? <span className="ui-etat">Sur la carte</span> : null}
                          <span>{a.rayons.length === 0 || a.rayons.length >= rayons.length || a.rayons.filter((r) => rayons.some((x) => x.id === r.id && !x.parent)).length === racines ? "Tout le catalogue" : a.rayons.map((r) => r.nom).join(", ")}</span>
                        </p>
                        {(() => {
                          const c = couverture[a.id];
                          if (!c) return null;
                          const part = c.concernes ? Math.round((100 * c.renseignes) / c.concernes) : 0;
                          return (
                            <div className="ft-couverture">
                              <div className="ft-barre" role="progressbar" aria-valuenow={part} aria-valuemin={0} aria-valuemax={100} aria-label={`${a.label} : ${part} % renseignés`}>
                                <span style={{ inlineSize: `${part}%` }} data-complet={part === 100 ? "" : undefined} />
                              </div>
                              <p className="ft-couverture-texte tabular-nums">
                                <b>{c.renseignes}</b> sur {c.concernes} produit{c.concernes > 1 ? "s" : ""} renseigné{c.renseignes > 1 ? "s" : ""} · {part} %
                                {c.valeurs.length ? <span className="ft-valeurs">{c.valeurs.map((v) => <span key={v.valeur} className="ft-valeur">{lisible(v.valeur, a)} <span className="discret">×{v.n}</span></span>)}</span> : null}
                              </p>
                            </div>
                          );
                        })()}
                      </div>
                      {modifie ? (
                        <form action={action} method="post" className="ft-ordre">
                          <input type="hidden" name="action" value="deplacer" />
                          <input type="hidden" name="id" value={a.id} />
                          <button name="sens" value="-1" className="btn-icone" disabled={i === 0} aria-label={`${a.label} : monter`}><Icone nom="bas" className="ft-haut" /></button>
                          <button name="sens" value="1" className="btn-icone" disabled={i === attributs.length - 1} aria-label={`${a.label} : descendre`}><Icone nom="bas" /></button>
                        </form>
                      ) : null}
                    </div>
                    {modifie && a.type === "texte" && (couverture[a.id]?.part_nombres ?? 0) >= 80 ? (
                      <form action={action} method="post" className="ft-conseil">
                        <input type="hidden" name="action" value="convertir" />
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="unite" value={a.unite ?? couverture[a.id]?.unite_lue ?? ""} />
                        <p>
                          <b>Ses valeurs sont des nombres</b> (« {couverture[a.id]?.valeurs[0] ? lisible(couverture[a.id].valeurs[0].valeur, a) : ""} »).
                          En nombre{couverture[a.id]?.unite_lue ? ` (${couverture[a.id].unite_lue})` : ""}, le client filtrera par plage et pourra trier.
                        </p>
                        <button type="submit" className="btn btn-second btn-petit">Passer en nombre{couverture[a.id]?.unite_lue && !a.unite ? ` (${couverture[a.id].unite_lue})` : ""}</button>
                      </form>
                    ) : null}
                    {modifie ? (
                      <div className="ft-gestes">
                        {couverture[a.id] && couverture[a.id].renseignes < couverture[a.id].concernes ? (
                          <Link className="btn btn-primaire btn-petit" href={`${page}/completer?a=${a.id}`}>
                            Compléter les {couverture[a.id].concernes - couverture[a.id].renseignes} manquants
                          </Link>
                        ) : null}
                        <details className="ft-modifier">
                          <summary className="btn btn-second btn-petit"><Icone nom="crayon" taille={14} /> Modifier</summary>
                          <form action={action} method="post" className="formulaire ft-formulaire">
                            <input type="hidden" name="action" value="enregistrer" />
                            <input type="hidden" name="id" value={a.id} />
                            {champsCommuns(a, a.id)}
                            <div className="carte-pied">
                              <button type="submit" className="btn btn-primaire">Enregistrer</button>
                            </div>
                          </form>
                        </details>
                        <details className="ft-retirer">
                          <summary className="btn-lien ft-retirer-lien"><Icone nom="corbeille" taille={14} /> Retirer…</summary>
                          <form action={action} method="post" className="ft-confirmer">
                            <input type="hidden" name="action" value="retirer" />
                            <input type="hidden" name="id" value={a.id} />
                            <p>{a.produits ? `Sa valeur quittera ${a.produits} produit${a.produits > 1 ? "s" : ""}.` : "Aucun produit n'en a de valeur."}</p>
                            <button type="submit" className="btn btn-danger btn-petit">Oui, retirer « {a.label} »</button>
                          </form>
                        </details>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {modifie ? (
            <section className="carte" aria-labelledby="t-nouvel-attribut">
              <div className="carte-tete">
                <div>
                  <h2 id="t-nouvel-attribut" className="carte-titre-icone"><Icone nom="plus" /> Nouvelle caractéristique</h2>
                  <p>Renommée plus tard, elle garde son adresse de filtre : les liens déjà partagés restent bons.</p>
                </div>
              </div>
              {idees.length ? (
                <div className="ft-idees">
                  <p className="ft-idees-titre">Souvent renseignées pour vos rayons</p>
                  <div className="ft-idees-liste">
                    {idees.map((x) => (
                      <Link key={x.nom} className="ft-idee" href={`${page}?${new URLSearchParams({ nom: x.nom, unite: x.unite ?? "", type: x.type })}#t-nouvel-attribut`}
                            title={`Pour ${x.pour}`}>
                        + {x.nom}{x.unite ? <span className="discret">&nbsp;({x.unite})</span> : null}
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
              <form key={`${pre.label}-${pre.unite}-${pre.type}`} action={action} method="post" className="formulaire">
                <input type="hidden" name="action" value="enregistrer" />
                {champsCommuns(null, "nouveau")}
                <button type="submit" className="btn btn-primaire btn-bloc">Ajouter la caractéristique</button>
              </form>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
