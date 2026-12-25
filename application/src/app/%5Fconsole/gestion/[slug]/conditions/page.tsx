import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { TexteConditions } from "@/components/TexteConditions";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { aDejaSigne } from "@/lib/console/conditions-serveur";
import { phraseOffre, type Offre } from "@/lib/console/formules";
import { timbreDit } from "@/lib/console/payer";
import { jourLisible } from "@/lib/console/skanfact";
import { quand } from "@/lib/gestion/libelles";

export const metadata: Metadata = { title: "Conditions de service" };

/* ============================================================================
   LES CONDITIONS DE SERVICE DE SKANECOM, au backoffice (migration
   …_conditions_service) — le texte en vigueur, ce qui a changé depuis la
   version d'avant, et l'accord : le propriétaire coche, puis accepte au nom
   de son entreprise (la raison sociale de ses informations légales). Toute
   l'équipe peut les lire ; les accords passés restent dits.
   ========================================================================== */

type Donnees = {
  version: number | null;
  a_accepter: boolean;
  peut_accepter?: boolean;
  proprietaire?: string | null;
  conditions: { version: number; titre: string; texte: string; changements: string | null; publie_le: string } | null;
  au_nom_de: string;
  /** Sa formule, son prix, sa prochaine facture (la direction seule les lit). */
  offre?: Offre | null;
  accords: { version: number; qui: string; au_nom_de: string; le: string; formule: string | null; prix: number | null; ttc?: number | null }[];
};

type Version = { version: number; titre: string; texte: string; publie_le: string; qui: string; au_nom_de: string; le: string };

function VersionAcceptee({ slug, v, enVigueur }: { slug: string; v: Version; enVigueur: number | null }) {
  const maintenant = new Date();
  return (
    <>
      <EnTetePage titre={`Conditions de service, version ${v.version}`}
        description={`Le texte accepté par ${v.qui}, ${quand(v.le, maintenant)}, au nom de ${v.au_nom_de}.`} />
      <div className="cdt-page">
        <p className="message">
          <span>
            Cette version n&apos;est plus en vigueur{enVigueur ? <> : la version {enVigueur} l&apos;a remplacée</> : null}.{" "}
            <Link className="lien" href={`/gestion/${slug}/conditions`}>Lire la version en vigueur</Link>
          </span>
        </p>
        <article className="carte cdt-document" aria-labelledby="t-document">
          <h2 id="t-document" className="cdt-document-titre">{v.titre}</h2>
          <p className="aide">Version {v.version}, publiée {quand(v.publie_le, maintenant)}.</p>
          <TexteConditions texte={v.texte} niveau={3} />
        </article>
      </div>
    </>
  );
}

export default async function PageConditions({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ok?: string; erreur?: string; version?: string }> }) {
  const { slug } = await params;
  const v = await searchParams;
  const { boutique } = await exigeMembre(slug);
  const { data, error } = await (await clientSession()).rpc("gestion_conditions", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Conditions illisibles : ${error.message}`);
  const d = data as Donnees;
  // « Relire » : le texte exact d'une version acceptée (le point 8 des conditions le promet).
  const demandee = Number(v.version);
  if (Number.isInteger(demandee) && demandee > 0 && demandee !== d.version) {
    const { data: dv } = await (await clientSession()).rpc("gestion_conditions_version", { p_boutique_id: boutique.boutique_id, p_version: demandee });
    if (dv) return <VersionAcceptee slug={slug} v={dv as Version} enVigueur={d.version} />;
  }
  const maintenant = new Date();
  const accord = d.accords.find((a) => a.version === d.version) ?? null;
  const support = Boolean(boutique.support_jusqu_a);
  const offre = phraseOffre(d.offre);

  return (
    <>
      <EnTetePage
        titre="Conditions de service"
        description="Ce qui lie la boutique à SkanEcom : ce que fait la plateforme, ce que fait la boutique, et le traitement des données de vos clients."
      />
      {v.ok ? <p className="message message-succes" role="status">{v.ok}</p> : null}
      {v.erreur ? <p className="message message-erreur" role="alert">{v.erreur}</p> : null}
      {!d.conditions ? (
        <section className="carte"><p>Les conditions de service de SkanEcom s&apos;affichent ici dès leur publication, avec leur date. <b>Rien à accepter pour l&apos;instant</b> : vous serez prévenu, et vous les lirez avant de les accepter.</p></section>
      ) : (
        <div className="cdt-page">
          <section className="carte cdt-accord-carte" aria-labelledby="t-accord">
            <h2 id="t-accord" className="carte-titre-icone"><Icone nom={accord ? "succes" : "fichier"} /> {accord ? "Acceptées" : "À accepter"}</h2>
            {accord ? (
              <p>Version {accord.version} acceptée par {accord.qui}, {quand(accord.le, maintenant)}, au nom de <b>{accord.au_nom_de}</b>{phraseOffre(accord) ? <>. Votre abonnement ce jour-là : {phraseOffre(accord)}</> : null}.</p>
            ) : support ? (
              <p>Pendant un accès support, SkanEcom lit les conditions mais ne les accepte jamais à la place du commerçant.</p>
            ) : d.peut_accepter ? (
              <form action={`/gestion/${slug}/conditions/accepter`} method="post" className="formulaire cdt-accepter">
                <input type="hidden" name="version" value={d.conditions.version} />
                {d.conditions.changements && aDejaSigne(d.accords, d.version) ? <div className="message"><p className="cdt-champs"><b>Ce qui change depuis la version d&apos;avant :</b> {d.conditions.changements}</p></div> : null}
                {/* Le prix à côté de la case, pas « le prix convenu » : ce qu'on accepte se lit ici. */}
                <div className="message cdt-offre">
                  <Icone nom="billet" taille={16} />
                  <span>
                    {offre ? <><b>Votre abonnement</b> : {offre}. {timbreDit(d.offre)}{d.offre?.prochaine_le ? ` ${d.offre.convenue ? "Première" : "Prochaine"} facture le ${jourLisible(d.offre.prochaine_le)}.` : " Aucune facture n'est encore programmée : SkanEcom vous dira la date avant."}</>
                      : <><b>Votre prix n&apos;est pas encore fixé.</b> Demandez-le à SkanEcom avant d&apos;accepter : <Link href={`/gestion/${slug}/assistance/nouveau`}>écrire à l&apos;assistance</Link>.</>}
                  </span>
                </div>
                <label className="case">
                  <input type="checkbox" name="lu" value="oui" required />
                  <span>J&apos;ai lu les conditions de service de SkanEcom et l&apos;accord de traitement des données, et je les accepte au nom de <b>{d.au_nom_de}</b>.</span>
                </label>
                <div><button type="submit" className="btn btn-primaire">Accepter la version {d.conditions.version}</button></div>
                <p className="aide">L&apos;accord est daté et garde votre adresse e-mail. La raison sociale vient de vos informations légales (Réglages).</p>
              </form>
            ) : (
              <p>Le propriétaire de la boutique{d.proprietaire ? ` (${d.proprietaire})` : ""} les accepte au nom de l&apos;entreprise. Vous pouvez les lire ci-dessous.</p>
            )}
          </section>

          <article className="carte cdt-document" aria-labelledby="t-document">
            <h2 id="t-document" className="cdt-document-titre">{d.conditions.titre}</h2>
            <p className="aide">Version {d.conditions.version}, publiée {quand(d.conditions.publie_le, maintenant)}.</p>
            <TexteConditions texte={d.conditions.texte} niveau={3} />
          </article>

          {d.accords.length > (accord ? 1 : 0) ? (
            <section className="carte" aria-labelledby="t-accords">
              <h2 id="t-accords" className="carte-titre-icone"><Icone nom="horloge" /> Les accords précédents</h2>
              <ul className="cdt-versions" role="list">
                {d.accords.filter((a) => a !== accord).map((a) => (
                  <li key={a.version}>Version {a.version} : acceptée par {a.qui}, {quand(a.le, maintenant)}, au nom de {a.au_nom_de}. <Link className="lien" href={`/gestion/${slug}/conditions?version=${a.version}`}>Relire la version {a.version}</Link></li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
