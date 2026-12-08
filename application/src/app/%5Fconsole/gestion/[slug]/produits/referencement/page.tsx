import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Pagination } from "@/components/console/Pagination";
import { EnvoiPatient } from "@/components/console/EnvoiPatient";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { redactionOuverte } from "@/lib/gestion/claude";
import { LOT, type EtatRedaction } from "@/lib/gestion/redaction";

export const metadata: Metadata = { title: "Fiches et référencement" };

const PAR_PAGE = 50;

/* ============================================================================
   LES FICHES, VUES PAR GOOGLE (migration …_referencement) — ce qui manque aux
   produits publiés pour être bien lus : par le moteur, par Google Shopping
   (le flux produits), par les assistants. Trois gravités : ce que Google
   refuse, ce qui fait mal ressortir la fiche, les conseils. Et les rayons
   en vitrine dont la description manque ou est trop courte (migration
   …_referencement_rayons_pages) : c'est le texte que Google lit en tête de
   la page d'un rayon.
   ========================================================================== */

/** public.gestion_referencement_rayons : les rayons en vitrine à décrire. */
type EtatRayons = {
  total: number;
  a_completer: number;
  rayons: { id: string; slug: string; nom: string; longueur: number; meta: boolean; produits: number }[];
};

type Probleme = "photo" | "prix" | "description" | "marque" | "doublon" | "titre" | "photo_unique" | "code_barres";
type Etat = {
  total: number;
  pretes: number;
  manques: Record<Probleme, number>;
  /** Combien de fiches la liste compte (elle en rend une page). */
  a_corriger: number;
  fiches: { id: string; slug: string; nom: string; problemes: Probleme[] }[];
};

const PROBLEMES: Record<Probleme, { court: string; titre: string; pourquoi: string; gravite: "bloquant" | "important" | "conseil"; onglet?: string }> = {
  photo: { court: "Sans photo", titre: "Sans photo", gravite: "bloquant",
    pourquoi: "Google refuse un produit sans photo dans son flux, et personne ne clique sur une fiche vide." },
  prix: { court: "Sans prix", titre: "Sans prix", gravite: "bloquant",
    pourquoi: "Aucune déclinaison en vente n'a de prix : la fiche n'entre pas dans le flux." },
  description: { court: "Description trop courte", titre: "Description absente ou trop courte", gravite: "important",
    pourquoi: "Moins de 80 caractères : Google n'a rien à lire, et un assistant n'a rien à citer. Quelques phrases suffisent — la rédaction peut les proposer." },
  marque: { court: "Sans marque", titre: "Sans marque", gravite: "important",
    pourquoi: "Google Shopping demande la marque pour reconnaître le produit. Elle s'écrit sur la fiche." },
  doublon: { court: "Même nom qu'une autre", titre: "Deux fiches du même nom", gravite: "important",
    pourquoi: "Google ne sait pas laquelle montrer, et n'en montre souvent aucune. Précisez ce qui les distingue (le modèle, la taille)." },
  titre: { court: "Nom trop long", titre: "Nom de plus de 65 caractères", gravite: "conseil",
    pourquoi: "Google le coupe dans ses résultats. Un « titre pour Google » plus court s'écrit sur la fiche, sans changer le nom." },
  photo_unique: { court: "Une seule photo", titre: "Une seule photo", gravite: "conseil",
    pourquoi: "Deux ou trois photos (de face, de côté, en situation) vendent mieux et ressortent mieux dans Google Images." },
  code_barres: { court: "Sans code-barres", titre: "Sans code-barres", gravite: "conseil",
    pourquoi: "Le code-barres du fabricant (EAN) permet à Google de reconnaître le produit à coup sûr. Sans lui, la marque et la référence suffisent." },
};
const ORDRE: Probleme[] = ["photo", "prix", "description", "marque", "doublon", "titre", "photo_unique", "code_barres"];
const TON = { bloquant: "ui-etat-rouge", important: "ui-etat-ambre", conseil: "" } as const;
const NOM_GRAVITE = { bloquant: "Bloquant", important: "Important", conseil: "Conseil" } as const;

export default async function PageReferencement({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ manque?: string; page?: string; erreur?: string }>;
}) {
  const [{ slug }, { manque, page: pageDemandee, erreur }] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const filtre = ORDRE.includes(manque as Probleme) ? (manque as Probleme) : null;
  const page = Math.max(1, Number.parseInt(pageDemandee ?? "1", 10) || 1);
  const [{ data, error }, { data: luRedaction }, lusRayons] = await Promise.all([
    sb.rpc("gestion_referencement", {
      p_boutique_id: boutique.boutique_id, p_manque: filtre, p_limite: PAR_PAGE, p_decalage: (page - 1) * PAR_PAGE,
    }),
    sb.rpc("gestion_redaction_etat", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_referencement_rayons", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`État du référencement illisible : ${error.message}`);
  if (lusRayons.error) throw new Error(`État des rayons illisible : ${lusRayons.error.message}`);
  const rayons = lusRayons.data as EtatRayons;
  const e = data as Etat;
  const fiches = e.fiches;
  const pages = Math.max(1, Math.ceil(e.a_corriger / PAR_PAGE));
  const lienPage = (n: number) => `/gestion/${slug}/produits/referencement${filtre || n > 1 ? `?${new URLSearchParams({ ...(filtre ? { manque: filtre } : {}), ...(n > 1 ? { page: String(n) } : {}) })}` : ""}#seo-liste-titre`;
  // Une page au-delà de la dernière (des fiches viennent d'être complétées) : la dernière.
  if (page > pages) redirect(lienPage(pages));
  const pourcent = e.total > 0 ? Math.round((e.pretes / e.total) * 100) : 0;
  const base = `/gestion/${slug}/produits/referencement`;
  const presents = ORDRE.filter((p) => (e.manques[p] ?? 0) > 0);
  // Les descriptions pour Google proposées par l'IA, en lot (module redaction, clé de l'API posée) : pour qui
  // modifie les fiches. Les fiches à proposer : sans description pour Google, sans proposition qui attend.
  const ia = luRedaction as EtatRedaction | null;
  const avecIA = redactionOuverte(ia) && PEUT_MODIFIER.includes(boutique.role);
  const { data: luCandidats } = avecIA
    ? await sb.rpc("gestion_redaction_candidats", { p_boutique_id: boutique.boutique_id, p_limite: 0 })
    : { data: null };
  const aProposer = (luCandidats as { total: number } | null)?.total ?? 0;
  const parLot = Math.min(LOT, aProposer, ia?.restantes ?? 0);

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/reglages/referencement`}><Icone nom="retour" taille={14} /> Référencement</Link>}
        titre="Vos fiches, vues par Google"
        description="Ce qui manque aux produits en vente pour bien ressortir dans Google, dans Google Shopping et dans les réponses des assistants."
      />
      {e.total === 0 ? (
        <div className="carte"><p className="carte-corps">Aucun produit en vente encore : publiez vos premières fiches, cet écran dira ce qu&apos;il leur manque.</p></div>
      ) : (
        <div className="pile">
          <section className="carte seo-bilan" aria-labelledby="seo-bilan-titre">
            <div className="seo-bilan-chiffre">
              <p className="seo-bilan-valeur">{pourcent} %</p>
              <div className="seo-jauge" role="img" aria-label={`${e.pretes} fiches complètes sur ${e.total}`}><span style={{ inlineSize: `${pourcent}%` }} /></div>
            </div>
            <div>
              <h2 id="seo-bilan-titre">{e.pretes} fiche{e.pretes > 1 ? "s" : ""} sur {e.total} {e.pretes > 1 ? "sont complètes" : "est complète"}</h2>
              <p className="discret">Une fiche complète a une photo, un prix, une description d&apos;au moins quelques phrases, une marque, et un nom qui n&apos;appartient qu&apos;à elle.</p>
            </div>
          </section>

          {/* Un lot de propositions qui n'a pas abouti (…/propositions/action) : dit ici. */}
          {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
          {avecIA && ia && (ia.a_completer > 0 || ia.a_relire > 0) ? (
            <section className="carte seo-ia" aria-labelledby="seo-ia-titre">
              <span className="seo-ia-icone" aria-hidden="true"><Icone nom="magie" taille={18} /></span>
              <div className="seo-ia-corps">
                <h2 id="seo-ia-titre">Les descriptions pour Google, proposées par l&apos;IA</h2>
                <p className="discret">
                  {ia.a_completer > 0
                    ? `${ia.a_completer > 1 ? `${ia.a_completer} fiches en vente n'ont pas` : "Une fiche en vente n'a pas"} de description pour Google, ou une trop courte : Google en compose une, souvent mal. `
                    : "Toutes vos fiches en vente ont leur description pour Google. "}
                  L&apos;IA propose le titre et la description de {LOT} fiches à la fois, à partir de chaque fiche seulement — rien d&apos;inventé. Vous relisez chaque proposition : rien ne part sans vous.
                </p>
                <div className="seo-ia-gestes">
                  {ia.a_relire > 0 ? (
                    <Link className="btn btn-primaire btn-petit" href={`${base}/propositions`}>
                      Relire {ia.a_relire > 1 ? `les ${ia.a_relire} propositions` : "la proposition"}
                    </Link>
                  ) : null}
                  {parLot > 0 ? (
                    <form action={`${base}/propositions/action`} method="post">
                      <input type="hidden" name="action" value="proposer" />
                      <EnvoiPatient icone="magie" libelle={`Proposer pour ${parLot > 1 ? `${parLot} fiches` : "une fiche"}`}
                        attente="L'IA rédige… comptez une demi-minute" classe={ia.a_relire > 0 ? "btn btn-second btn-petit" : "btn btn-primaire btn-petit"} />
                    </form>
                  ) : null}
                  <span className="aide">
                    {ia.restantes > 0
                      ? `${ia.restantes > 1 ? `${ia.restantes} propositions possibles` : "Une proposition possible"} aujourd'hui.`
                      : "Plus de proposition aujourd'hui : la limite se renouvelle à minuit."}
                  </span>
                </div>
              </div>
            </section>
          ) : null}

          {presents.length ? (
            <ul className="seo-manques" role="list">
              {presents.map((p) => {
                const d = PROBLEMES[p];
                const actif = filtre === p;
                return (
                  <li key={p}>
                    <Link href={actif ? base : `${base}?manque=${p}`} className={`carte seo-manque${actif ? " est-actif" : ""}`} aria-current={actif ? "true" : undefined}>
                      <span className="seo-manque-tete">
                        <b>{e.manques[p]}</b>
                        <span className={`ui-etat ui-etat-point ${TON[d.gravite]}`}>{NOM_GRAVITE[d.gravite]}</span>
                      </span>
                      <span className="seo-manque-titre">{d.titre}</span>
                      <span className="aide">{d.pourquoi}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {/* Une boutique qui vend sa propre marque n'a pas à l'écrire sur chaque fiche (revue de Luna, C10). */}
          {e.manques.marque ? (
            <p className="aide seo-marque-astuce">
              <Icone nom="etiquette" taille={14} /> Vous vendez votre propre marque ? Écrivez-la une fois dans{" "}
              <Link href={`/gestion/${slug}/reglages/referencement#t-referencement`}>Réglages → Référencement</Link> : elle vaut pour toutes les fiches sans marque, auprès de Google comme sur la vitrine.
            </p>
          ) : null}
          {presents.length ? null : (
            <p className="message message-succes" role="status">Rien à corriger : toutes vos fiches sont complètes.</p>
          )}

          {fiches.length ? (
            <section className="carte" aria-labelledby="seo-liste-titre">
              <div className="carte-tete">
                <div>
                  <h2 id="seo-liste-titre">{filtre ? PROBLEMES[filtre].titre : "À compléter d'abord"}</h2>
                  <p>{filtre ? <><Link href={base}>Tout voir</Link> · </> : null}{e.a_corriger} fiche{e.a_corriger > 1 ? "s" : ""}, les plus urgentes en tête.</p>
                </div>
              </div>
              <ul className="seo-fiches" role="list">
                {fiches.map((f) => (
                  <li key={f.id}>
                    <Link href={`/gestion/${slug}/produits/${f.id}`} className="seo-fiche">
                      <span className="seo-fiche-nom">{f.nom}</span>
                      <span className="seo-fiche-manques">
                        {f.problemes.filter((p) => PROBLEMES[p].gravite !== "conseil" || p === "titre" || p === filtre).map((p) => (
                          <span key={p} className={`ui-etat ${TON[PROBLEMES[p].gravite]}`}>{PROBLEMES[p].court}</span>
                        ))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination page={page} pages={pages} total={e.a_corriger} parPage={PAR_PAGE} lien={lienPage} unite={["fiche", "fiches"]} />
            </section>
          ) : null}
          <SectionRayons rayons={rayons} slug={slug} />
        </div>
      )}
    </>
  );
}

/** Les rayons en vitrine sans description, ou trop courte : chacun mène à sa fiche (Rayons → Modifier). */
function SectionRayons({ rayons, slug }: { rayons: EtatRayons; slug: string }) {
  if (rayons.total === 0) return null;
  const base = `/gestion/${slug}/produits/rayons`;
  return (
    <section className="carte" aria-labelledby="seo-rayons-titre">
      <div className="carte-tete">
        <div>
          <h2 id="seo-rayons-titre" className="carte-titre-icone"><Icone nom="boutique" /> Les rayons</h2>
          <p>
            {rayons.a_completer
              ? `${rayons.a_completer} rayon${rayons.a_completer > 1 ? "s" : ""} sur ${rayons.total} en vitrine ${rayons.a_completer > 1 ? "n'ont" : "n'a"} pas de description, ou trop courte (moins de 80 caractères). En tête de la page du rayon, c'est ce que Google et les assistants lisent d'abord.`
              : rayons.total > 1 ? `Les ${rayons.total} rayons en vitrine ont leur description.` : "Le rayon en vitrine a sa description."}
          </p>
        </div>
      </div>
      {rayons.rayons.length ? (
        <ul className="seo-fiches" role="list">
          {rayons.rayons.map((r) => (
            <li key={r.id}>
              <Link href={`${base}#rayon-${r.id}`} className="seo-fiche">
                <span className="seo-fiche-nom">{r.nom}</span>
                <span className="seo-fiche-manques">
                  <span className="ui-etat ui-etat-ambre">{r.longueur ? `Description de ${r.longueur} caractères` : "Sans description"}</span>
                  {r.meta ? <span className="ui-etat">Description pour Google écrite</span> : null}
                  <span className="ui-etat">{r.produits} produit{r.produits > 1 ? "s" : ""}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
