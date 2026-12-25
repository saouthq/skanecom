import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { FeuilleFacture } from "@/components/FeuilleFacture";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { BoutonImprimer } from "@/components/console/BoutonImprimer";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { adresseVitrine } from "@/lib/console/libelles";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { NUMERO_FACTURE, jourFacture, lienFacture, reglementDepuis } from "@/lib/factures";
import { messageFacture, type DocumentGere } from "@/lib/gestion/factures";
import { lienWhatsApp, quand } from "@/lib/gestion/libelles";
import { FACTURER } from "@/lib/gestion/roles";
import { ratioLogo, urlFichier } from "@/lib/photos";
import { t } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ facture: string }> }): Promise<Metadata> {
  return { title: (await params).facture };
}

const FAIT: Record<string, string> = {
  faite: "Facture faite. Imprimez-la, ou envoyez-la au client.",
  avoir: "Avoir fait : remettez-le au client avec sa facture.",
  annulee: "Facture annulée par cet avoir. Vous pouvez en refaire une depuis la commande.",
  soldee: "Facture annulée par cet avoir : remettez-le au client.",
  envoyee: "C'est envoyé : le client l'ouvre depuis son e-mail.",
};

/* ============================================================================
   LA FACTURE SUR LE PAPIER — la feuille que le client lit sur son lien, prête à
   imprimer ou à enregistrer en PDF, et de quoi la lui envoyer : par WhatsApp,
   par e-mail. Figée le jour où elle a été faite (migration …_facture_simple).
   ========================================================================== */
export default async function PageFacture({ params, searchParams }: {
  params: Promise<{ slug: string; numero: string; facture: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const [{ slug, numero, facture }, messages] = await Promise.all([params, searchParams]);
  if (!NUMERO_FACTURE.test(facture)) notFound();
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const [{ data, error }, { data: theme }, hoteConsole] = await Promise.all([
    sb.rpc("gestion_facture", { p_boutique_id: boutique.boutique_id, p_facture: facture }),
    sb.from("themes").select("logo_chemin, logo_ratio, logo_mode").eq("boutique_id", boutique.boutique_id).maybeSingle(),
    headers().then((h) => h.get("host")),
  ]);
  if (error) throw new Error(`Facture illisible : ${error.message}`);
  if (!data) notFound();
  const d = data as DocumentGere;
  const fiche = `/gestion/${slug}/commandes/${d.commande}`;
  const page = (n: string) => `${fiche}/facture/${n}`;
  if (d.commande !== decodeURIComponent(numero)) redirect(page(d.numero));
  const avoir = d.genre === "avoir";
  const lien = d.vitrine_ouverte ? lienFacture(d.hote ? adresseVitrine(d.hote, hoteConsole) : null, d.jeton) : null;
  // Pour une facture d'avant …136200, qui n'a pas gardé le sien.
  const logo = typeof theme?.logo_chemin === "string" && theme.logo_chemin
    ? { src: urlFichier(theme.logo_chemin), image: theme.logo_mode === "image", ratio: ratioLogo(theme.logo_ratio) }
    : null;
  const depuis = reglementDepuis(d);
  const autres = avoir ? (d.facture ? [{ numero: d.facture, texte: `Corrige la facture ${d.facture}` }] : [])
    : d.avoirs.map((a) => ({ numero: a.numero, texte: a.numero === d.annulee_par ? `Annulée par l'avoir ${a.numero}` : `Corrigée par l'avoir ${a.numero}, du ${jourFacture(a.emise_le)}` }));
  return (
    <>
      <div className="fd-ecran ff-gestion">
        <EnTetePage
          avant={<Link href={fiche}><Icone nom="retour" taille={14} /> {d.commande}</Link>} titre={`${avoir ? "Avoir" : "Facture"} ${d.numero}`}
          description="Dans la boîte d'impression, « Enregistrer en PDF » en fait un fichier à garder ou à envoyer."
          actions={<BoutonImprimer libelle={avoir ? "Imprimer l'avoir" : "Imprimer la facture"} />}
        />
        {messages.ok && FAIT[messages.ok] ? <p className="message message-succes bo-message" role="status">{FAIT[messages.ok]}</p> : null}
        {messages.erreur ? <p className="message message-erreur bo-message" role="alert">{messages.erreur}</p> : null}
        {autres.map((a) => <p key={a.numero} className="message bo-message"><span>{a.texte}. <Link href={page(a.numero)}>L&apos;ouvrir</Link></span></p>)}
        {depuis ? <p className="message bo-message"><span>{t.lienFacture.aujourdhui(depuis)}</span></p> : null}
        {FACTURER.includes(boutique.role) ? (
          <section className="carte dv-envoi ff-envoi" aria-labelledby="t-envoi" id="envoi">
            <div className="carte-tete">
              <div>
                <h2 id="t-envoi" className="carte-titre-icone"><Icone nom="message" /> L&apos;envoyer au client</h2>
                <p>{!lien ? "Votre boutique en ligne n'est pas ouverte : le lien du client viendra avec elle. En attendant, imprimez-la ou enregistrez-la en PDF."
                  : d.envoyee_le ? `Envoyée à ${d.envoyee_a} ${quand(d.envoyee_le, new Date())}.`
                  : `Avec son lien, il ${avoir ? "le" : "la"} lit et l'imprime sans compte.`}</p>
              </div>
            </div>
            {lien ? (
              <>
                <form action={`${fiche}/action`} method="post" className="ff-envoi-courriel">
                  <input type="hidden" name="action" value="facture-envoyer" />
                  <input type="hidden" name="facture" value={d.numero} />
                  <div className="champ">
                    <label htmlFor="ff-email">Son adresse e-mail</label>
                    <input id="ff-email" name="email" type="email" required maxLength={254} defaultValue={d.envoyee_a ?? d.email ?? ""} autoComplete="off" />
                  </div>
                  <button type="submit" className="btn btn-second">{d.envoyee_le ? "Renvoyer" : "Envoyer"}</button>
                </form>
                <div className="dv-envoi-gestes">
                  {d.telephone ? <a className="btn btn-second" href={lienWhatsApp(d.telephone, messageFacture(d, boutique.nom, lien))} target="_blank" rel="noreferrer"><Icone nom="message" /> Sur WhatsApp</a> : null}
                  <BoutonCopier texte={lien} classe="btn btn-second" />
                </div>
              </>
            ) : null}
          </section>
        ) : null}
      </div>
      <FeuilleFacture d={d} logo={logo} bandeau={d.annulee_par ? t.feuilleFacture.annulee(d.annulee_par) : null} />
    </>
  );
}
