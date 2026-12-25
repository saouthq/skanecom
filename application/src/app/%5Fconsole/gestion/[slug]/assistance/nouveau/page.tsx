import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { Urgent } from "@/components/console/Appeler";
import { contactSkanEcom } from "@/lib/console/joindre";
import { ChampCapture } from "@/components/console/ChampCapture";
import { exigeMembre } from "@/lib/console/session";
import { CATEGORIES } from "@/lib/assistance";
import { PEUT_MODIFIER } from "@/lib/gestion/catalogue";

export const metadata: Metadata = { title: "Nouveau ticket" };

/* ============================================================================
   UN NOUVEAU TICKET — de quoi il s'agit (un problème, une question, une
   idée, l'abonnement), le sujet en une ligne, ce qui se passe, une capture
   d'écran si elle aide. « Ça m'empêche de travailler » le fait passer devant
   les autres chez SkanEcom. La page d'où l'on vient (?depuis=) part avec.
   ========================================================================== */
export default async function NouveauTicket({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ erreur?: string; champ?: string; sujet?: string; texte?: string; categorie?: string; bloquant?: string; depuis?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const base = `/gestion/${slug}/assistance`;
  // En accès support, on n'écrit pas à la place de la boutique.
  if (boutique.support_jusqu_a) redirect(base);
  const direction = PEUT_MODIFIER.includes(boutique.role);
  const categories = CATEGORIES.filter((c) => c.cle !== "abonnement" || direction);
  const choisie = categories.find((c) => c.cle === v.categorie)?.cle ?? "probleme";
  const depuis = v.depuis?.startsWith("/gestion/") ? v.depuis.slice(0, 300) : "";

  return (
    <>
      <EnTetePage
        avant={<Link href={base}><Icone nom="retour" taille={14} /> Assistance</Link>}
        titre="Nouveau ticket"
        description="Dites-nous ce qui se passe : SkanEcom vous répond ici et par e-mail, et le ticket garde tout l'échange."
      />
      <div className="pile">
        <Urgent contact={await contactSkanEcom()} quand="Votre vitrine ne s'ouvre plus, vos commandes sont bloquées" />
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
        <form action={`${base}/action`} method="post" encType="multipart/form-data" className="carte formulaire tk-formulaire">
          <input type="hidden" name="geste" value="ouvrir" />
          <input type="hidden" name="page" value={depuis} />
          <fieldset className="champ tk-categories">
            <legend>De quoi s&apos;agit-il ?</legend>
            <div className="tk-choix" data-nombre={categories.length}>
              {categories.map((c) => (
                <label key={c.cle} className="choix-carte">
                  <input type="radio" name="categorie" value={c.cle} defaultChecked={c.cle === choisie} />
                  <span><b>{c.libelle}</b><span className="aide">{c.aide}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="champ">
            <label htmlFor="tk-sujet">Le sujet, en une ligne</label>
            <input id="tk-sujet" name="sujet" required minLength={3} maxLength={140} defaultValue={v.sujet ?? ""} autoComplete="off"
                   aria-invalid={v.champ === "sujet" || undefined} placeholder="Le scanner ne lit plus les codes-barres" />
          </div>
          <div className="champ">
            <label htmlFor="tk-texte">Ce qui se passe</label>
            <textarea id="tk-texte" name="texte" required minLength={10} maxLength={4000} rows={7} defaultValue={v.texte ?? ""}
                      aria-invalid={v.champ === "texte" || undefined} aria-describedby="tk-texte-aide"
                      placeholder={"Ce que vous faisiez, ce que vous attendiez, ce que vous voyez à la place.\nSur quel appareil (téléphone, ordinateur), et depuis quand."} />
            <span className="aide" id="tk-texte-aide">Plus c&apos;est précis, plus la réponse est rapide : le numéro de la commande, le nom du produit, le message affiché.</span>
          </div>
          <div className="champ">
            <label htmlFor="tk-capture">Un fichier <span className="facultatif">(facultatif)</span></label>
            <ChampCapture id="tk-capture" libelle="Choisir un fichier" />
            <span className="aide" id="tk-capture-aide">Une image de l&apos;écran où ça se passe, un tableur (CSV, Excel) ou un PDF, 10 Mo au plus. Vous, la direction de votre boutique et SkanEcom le voyez, personne d&apos;autre.</span>
            <span className="aide">N&apos;écrivez ni mot de passe ni numéro de CIN dans un ticket : la CIN se donne, protégée, dans Réglages → Abonnement.</span>
          </div>
          <label className="choix-carte tk-bloquant">
            <input type="checkbox" name="bloquant" value="1" defaultChecked={v.bloquant === "1"} />
            <span><b>Ça m&apos;empêche de travailler</b><span className="aide">Commandes, encaissement ou vitrine à l&apos;arrêt : le ticket passe devant les autres.</span></span>
          </label>
          <div className="carte-pied">
            <Link className="btn btn-second" href={base}>Annuler</Link>
            <button type="submit" className="btn btn-primaire">Envoyer à SkanEcom</button>
          </div>
        </form>
      </div>
    </>
  );
}
