import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Confirmation } from "@/components/console/Confirmation";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { boutiqueSansTva, etatAchats, sansCompter, type Fournisseur } from "@/lib/gestion/achats";

export const metadata: Metadata = { title: "Fournisseurs" };

/* ============================================================================
   LES FOURNISSEURS (réglage achats.suivi) — qui ils sont, comment les joindre,
   et ce qu'ils doivent encore livrer (leurs arrivages attendus, reliquats
   compris). Un arrivage se rattache à son fournisseur en l'annonçant.
   ========================================================================== */

function Champs({ f, suffixe }: { f?: Fournisseur; suffixe: string }) {
  return (
    <>
      <div className="champ">
        <label htmlFor={`frn-nom-${suffixe}`}>Nom</label>
        <input id={`frn-nom-${suffixe}`} name="nom" required minLength={2} maxLength={80} defaultValue={f?.nom ?? ""} placeholder="EMG, Sotupi…" autoComplete="off" />
      </div>
      <div className="deux-colonnes">
        <div className="champ">
          <label htmlFor={`fo-tel-${suffixe}`}>Téléphone <span className="facultatif">(facultatif)</span></label>
          <input id={`fo-tel-${suffixe}`} name="telephone" type="tel" maxLength={30} defaultValue={f?.telephone ?? ""} autoComplete="off" />
        </div>
        <div className="champ">
          <label htmlFor={`fo-mail-${suffixe}`}>E-mail <span className="facultatif">(facultatif)</span></label>
          <input id={`fo-mail-${suffixe}`} name="email" type="email" maxLength={120} defaultValue={f?.email ?? ""} autoComplete="off" />
        </div>
      </div>
      <div className="champ">
        <label htmlFor={`fo-note-${suffixe}`}>Note <span className="facultatif">(facultatif)</span></label>
        <input id={`fo-note-${suffixe}`} name="note" maxLength={300} defaultValue={f?.note ?? ""} placeholder="Commercial, délais, conditions de paiement…" autoComplete="off" />
      </div>
    </>
  );
}

export default async function Fournisseurs({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; f?: string }>;
}) {
  const [{ slug }, v] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const achats = await etatAchats(sb, boutique.boutique_id);
  const catalogue = `/gestion/${slug}/produits`;
  // Le suivi des achats coupé : l'écran « fonction coupée » dit où l'allumer (revue de Luna n° 2, G3).
  // (allumé, mais réservé à la direction : le dire, plutôt que « fonction coupée »)
  if (achats.actif && !achats.lisible) redirect(`/gestion/${slug}/produits?reserve=fournisseurs`);
  if (!achats.lisible) notFound();
  const [{ data, error }, horsTva] = await Promise.all([
    sb.rpc("gestion_fournisseurs", { p_boutique_id: boutique.boutique_id }),
    boutiqueSansTva(sb, boutique.boutique_id),
  ]);
  if (error) throw new Error(`Fournisseurs illisibles : ${error.message}`);
  const liste = data as Fournisseur[];
  const action = `${catalogue}/fournisseurs/action`;

  return (
    <div className="max-w-[52rem]">
      <EnTetePage
        avant={<Link href={`${catalogue}/arrivages`}><Icone nom="retour" taille={14} /> Arrivages</Link>}
        titre="Fournisseurs"
        description="Qui vous livre, comment les joindre, et ce qu'ils doivent encore livrer. Un arrivage se rattache à son fournisseur en l'annonçant."
        actions={<Link className="btn btn-primaire" href={`${catalogue}/arrivages/nouveau`}><Icone nom="plus" taille={16} /> Annoncer un arrivage</Link>}
      />
      <div className="pile">
        {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
        {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}

        {liste.map((f) => (
          <section key={f.id} id={`fournisseur-${f.id}`} className="carte frn-carte" aria-labelledby={`fo-t-${f.id}`}>
            <div className="frn-tete">
              <div>
                <h2 id={`fo-t-${f.id}`} className="frn-nom">{f.nom}</h2>
                <p className="discret frn-contact">
                  {f.telephone ? <a href={`tel:${f.telephone.replace(/\s/g, "")}`}><Icone nom="telephone" taille={14} /> {f.telephone}</a> : null}
                  {f.email ? <a href={`mailto:${f.email}`}><Icone nom="courriel" taille={14} /> {f.email}</a> : null}
                  {f.note ? <span>{f.note}</span> : null}
                </p>
              </div>
            </div>
            <dl className="frn-faits">
              <div><dt>Arrivages attendus</dt><dd className="tabular-nums">{f.attendus}</dd></div>
              <div><dt>Pièces à recevoir</dt><dd className="tabular-nums">{f.pieces_attendues}</dd></div>
              <div><dt>Reste à recevoir</dt><dd>{f.montant_attendu ? <><Prix millimes={f.montant_attendu} />{horsTva ? "" : " HT"}</> : <span className="discret">—</span>}{f.lignes_sans_prix ? <span className="frn-sans-prix discret">{sansCompter(f.lignes_sans_prix)}</span> : null}</dd></div>
              <div><dt>Arrivages reçus</dt><dd className="tabular-nums">{f.recus}</dd></div>
            </dl>
            <details className="frn-pli" open={v.f === f.id ? true : undefined}>
              <summary className="btn btn-second btn-petit"><Icone nom="crayon" taille={14} /> Modifier</summary>
              <form action={action} method="post" className="formulaire frn-form">
                <input type="hidden" name="id" value={f.id} />
                <Champs f={f} suffixe={f.id} />
                <div className="carte-pied"><button type="submit" className="btn btn-primaire">Enregistrer</button></div>
              </form>
              {/* Créé en double, par erreur : il se retire tant qu'aucun arrivage n'est à son nom. */}
              {f.attendus + f.recus === 0 ? (
                <Confirmation
                  id={`retirer-fournisseur-${f.id}`}
                  declencheur={<><Icone nom="corbeille" taille={14} /> Retirer ce fournisseur</>}
                  classeDeclencheur="btn btn-danger btn-petit frn-retirer"
                  titre={`Retirer « ${f.nom} » ?`}
                  texte="Aucun arrivage n'est à son nom : il quitte la liste, sans rien changer à vos achats."
                  action={action}
                  champs={{ geste: "retirer", id: f.id }}
                  bouton="Oui, retirer le fournisseur"
                />
              ) : (
                <p className="aide frn-retirer">Il a des arrivages à son nom : l&apos;historique de vos achats le garde. Vous pouvez le renommer.</p>
              )}
            </details>
          </section>
        ))}

        <details className="carte carte-pli" open={liste.length === 0 || v.f === "nouveau" ? true : undefined}>
          <summary>
            <h2 className="carte-titre-icone"><Icone nom="plus" /> {liste.length ? "Ajouter un fournisseur" : "Votre premier fournisseur"}</h2>
            <span className="discret">Son nom suffit ; le reste se complète plus tard.</span>
          </summary>
          <form action={action} method="post" className="formulaire frn-form">
            <Champs suffixe="nouveau" />
            <div className="carte-pied"><button type="submit" className="btn btn-primaire">Ajouter</button></div>
          </form>
        </details>
      </div>
    </div>
  );
}
