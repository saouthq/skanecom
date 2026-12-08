import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { EnvoiPatient } from "@/components/console/EnvoiPatient";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";
import { redactionOuverte } from "@/lib/gestion/claude";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { LOT, type EtatRedaction } from "@/lib/gestion/redaction";

export const metadata: Metadata = { title: "Propositions à relire" };

/* ============================================================================
   LA RELECTURE DES PROPOSITIONS DE L'IA (module redaction, en lot depuis
   « Vos fiches, vues par Google ») — pour chaque fiche, ce que Google montre
   aujourd'hui, et à côté le titre et la description proposés, dans des
   champs qui se retouchent. Le commerçant choisit : accepter, écarter, ou
   plus tard (la proposition attend sept jours). Rien ne part sans son
   geste : « Enregistrer mes choix » envoie chaque fiche acceptée par
   l'enregistrement de la fiche (gestion_enregistrer_referencement_produit,
   le même que sur la fiche, mêmes droits).
   ========================================================================== */

type PropositionLue = {
  id: number; produit_id: string; slug: string; nom: string; publie: boolean;
  actuel_titre: string | null; actuel_description: string | null;
  titre: string; description: string; conseil: string | null; cree_le: string;
};

export default async function PagePropositions({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const base = `/gestion/${slug}/produits/referencement`;
  // Relire, c'est modifier les fiches : un autre rôle est renvoyé à l'écran voisin, qui le lui dit.
  if (!PEUT_MODIFIER.includes(boutique.role)) redirect(`${base}?reserve=propositions`);
  const sb = await clientSession();
  const b = boutique.boutique_id;
  const [{ data: luEtat }, { data, error }, cadre] = await Promise.all([
    sb.rpc("gestion_redaction_etat", { p_boutique_id: b }),
    sb.rpc("gestion_redaction_propositions", { p_boutique_id: b }),
    cadreDeGestion(sb, b),
  ]);
  if (error) throw new Error(`Propositions illisibles : ${error.message}`);
  const propositions = (data ?? []) as PropositionLue[];
  const ia = luEtat as EtatRedaction | null;
  const { data: luCandidats } = redactionOuverte(ia)
    ? await sb.rpc("gestion_redaction_candidats", { p_boutique_id: b, p_limite: 0 })
    : { data: null };
  const parLot = Math.min(LOT, (luCandidats as { total: number } | null)?.total ?? 0, ia?.restantes ?? 0);
  const adresse = `${cadre?.boutique.hote_principal ?? "votre-boutique.tn"} › produit`;
  const proposerEncore = parLot > 0 ? (
    <form action={`${base}/propositions/action`} method="post">
      <input type="hidden" name="action" value="proposer" />
      <EnvoiPatient icone="magie" libelle={`Proposer pour ${parLot > 1 ? `${parLot} autres fiches` : "une autre fiche"}`} attente="L'IA rédige… comptez une demi-minute" />
    </form>
  ) : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={base}><Icone nom="retour" taille={14} /> Vos fiches, vues par Google</Link>}
        titre="Propositions à relire"
        description="Le titre et la description pour Google que l'IA propose pour chaque fiche, écrits à partir de la fiche seulement. Acceptez, retouchez dans les champs, ou écartez : rien ne part sans vous."
      />
      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        {propositions.length === 0 ? (
          <div className="carte">
            <div className="vide" style={{ padding: "1.75rem 1rem" }}>
              <span className="vide-icone"><Icone nom="magie" taille={18} /></span>
              <strong>Aucune proposition à relire</strong>
              <p className="text-petit">
                {parLot > 0
                  ? "Des fiches en vente n'ont pas encore de description pour Google : l'IA peut en proposer."
                  : "Les propositions de l'IA attendent ici, sept jours, que vous les relisiez."}
              </p>
              {proposerEncore}
            </div>
          </div>
        ) : (
          <form action={`${base}/propositions/action`} method="post" className="pile">
            <input type="hidden" name="action" value="decider" />
            <ul className="ia-relecture" role="list">
              {propositions.map((p) => (
                <li key={p.id} className="carte ia-relecture-fiche" id={`proposition-${p.id}`}>
                  <input type="hidden" name="p" value={p.id} />
                  <div className="ia-relecture-tete">
                    <h2><Link href={`/gestion/${slug}/produits/${p.produit_id}#t-google`}>{p.nom}</Link></h2>
                    {p.publie ? null : <span className="ui-etat ui-etat-point">Retirée de la vitrine</span>}
                  </div>
                  <div className="ia-colonnes">
                    <div className="ia-colonne">
                      <p className="ia-etiquette">Aujourd&apos;hui dans Google</p>
                      <div className="pf-google">
                        <span className="pf-google-adresse">{adresse}</span>
                        <span className="pf-google-titre">{p.actuel_titre || `${p.nom} | ${boutique.nom}`}</span>
                        <span className="pf-google-texte">{p.actuel_description || <span className="discret">Pas de description écrite : Google prend un morceau de la page.</span>}</span>
                      </div>
                    </div>
                    <div className="ia-colonne ia-proposee">
                      <p className="ia-etiquette"><Icone nom="magie" taille={13} /> Proposé par l&apos;IA, à retoucher si besoin</p>
                      <div className="champ">
                        <label htmlFor={`titre-${p.id}`}>Titre pour Google <span className="facultatif">(60 caractères conseillés)</span></label>
                        <input id={`titre-${p.id}`} name={`titre.${p.id}`} maxLength={70} defaultValue={p.titre} />
                      </div>
                      <div className="champ">
                        <label htmlFor={`description-${p.id}`}>Description pour Google <span className="facultatif">(155 caractères conseillés)</span></label>
                        <textarea id={`description-${p.id}`} name={`description.${p.id}`} maxLength={200} rows={3} defaultValue={p.description} />
                      </div>
                    </div>
                  </div>
                  {p.conseil ? <p className="ia-conseil"><Icone nom="question" taille={14} /> <span>Pour mieux faire : {p.conseil}</span></p> : null}
                  <fieldset className="ia-choix">
                    <legend>Votre choix pour cette fiche</legend>
                    <label><input type="radio" name={`choix.${p.id}`} value="accepter" /> Accepter</label>
                    <label><input type="radio" name={`choix.${p.id}`} value="ecarter" /> Écarter</label>
                    <label><input type="radio" name={`choix.${p.id}`} value="plus_tard" defaultChecked /> Plus tard</label>
                  </fieldset>
                </li>
              ))}
            </ul>
            <div className="ia-relecture-pied">
              <p className="aide">
                Une fiche acceptée part telle que ses champs la montrent ; « Plus tard » la garde ici sept jours. Google reprend un changement en quelques jours.
              </p>
              <div className="seo-ia-gestes">
                <button type="submit" name="tout" value="1" className="btn btn-second">Tout accepter, sauf les écartées</button>
                <button type="submit" className="btn btn-primaire">Enregistrer mes choix</button>
              </div>
            </div>
          </form>
        )}
        {propositions.length > 0 && proposerEncore ? <div className="seo-ia-gestes">{proposerEncore}</div> : null}
      </div>
    </>
  );
}
