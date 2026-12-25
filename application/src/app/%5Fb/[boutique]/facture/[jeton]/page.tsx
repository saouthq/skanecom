import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoutonImprimerVitrine } from "@/components/RepondreDevis";
import { FeuilleFacture } from "@/components/FeuilleFacture";
import { Gabarit } from "@/components/Gabarit";
import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { contactDe } from "@/lib/contact";
import { JETON_FACTURE, reglementDepuis, type DocumentFacture } from "@/lib/factures";
import { urlFichier } from "@/lib/photos";
import { t } from "@/lib/i18n";
import "@/app/devis-lien.css";

/* ============================================================================
   LE LIEN D'UNE FACTURE — la boutique l'envoie par WhatsApp ou par e-mail, son
   client l'ouvre sans compte, l'imprime ou l'enregistre en PDF (bêta, Slim S026).
   Comme le lien d'un devis, l'adresse est la clé : elle ne s'indexe pas, ne se
   garde pas, ne part à personne (src/proxy.ts, lib/page-privee.ts). Annulée, la
   facture se lit encore, et mène à son avoir.
   ========================================================================== */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t.lienFacture.meta, robots: { index: false, follow: false }, referrer: "strict-origin" };

export default async function PageLienFacture({ params }: { params: Promise<{ boutique: string; jeton: string }> }) {
  const { boutique, jeton } = await params;
  if (!JETON_FACTURE.test(jeton)) notFound();
  const cadre = await chargeCadre(boutique);
  const { data, error } = await clientService().rpc("facture_par_lien", { p_boutique_id: cadre.boutique.id, p_jeton: jeton });
  if (error) throw new Error(`Facture illisible : ${error.message}`);
  if (!data) notFound();
  const d = data as DocumentFacture;
  const x = t.lienFacture;
  const c = contactDe(cadre, x.messageWhatsapp(d.genre, d.numero));
  const logo = cadre.theme.logo;
  const depuis = reglementDepuis(d);
  // Les autres documents de la même vente : ses avoirs, ou la facture qu'il corrige.
  const autres = d.genre === "avoir"
    ? (d.facture && d.jeton_facture ? [{ libelle: x.voirFacture(d.facture), jeton: d.jeton_facture }] : [])
    : d.avoirs.map((a) => ({ libelle: x.voirAvoir(a.numero), jeton: a.jeton }));
  return (
    <Gabarit className="enveloppe flex-1 compte-page dl-page">
      <header className="compte-tete dl-tete fd-ecran">
        <div>
          <h1>{x.titre(d.genre, cadre.boutique.nom)}</h1>
          <p className="legende">{d.genre === "avoir" ? x.chapoAvoir : x.chapo}</p>
          {d.annulee_par ? <p className="dl-fin">{x.annulee(d.annulee_par)}</p> : null}
          {/* La feuille dit « À régler » pour toujours : ce qu'il en est, à côté d'elle. */}
          {depuis ? <p className="legende">{x.aujourdhui(depuis)}</p> : null}
        </div>
        <span className="dl-tete-gestes">
          {autres.map((a) => <a key={a.jeton} className="btn-lien" href={`/facture/${a.jeton}`}>{a.libelle}</a>)}
          <BoutonImprimerVitrine libelle={x.imprimer} />
        </span>
      </header>
      <FeuilleFacture
        d={d} logo={logo ? { src: urlFichier(logo.chemin), image: logo.mode === "image", ratio: logo.ratio } : null}
        bandeau={d.annulee_par ? t.feuilleFacture.annulee(d.annulee_par) : null}
      />
      {c.whatsapp || c.telephone ? (
        <aside className="dl-question fd-ecran">
          <span>{x.question}</span>
          <div className="dl-joindre">
            {c.whatsapp ? <a className="btn btn-second" href={c.whatsapp.href} target="_blank" rel="noopener noreferrer">{x.whatsapp}</a> : null}
            {c.telephone ? <a className="btn btn-second" href={c.telephone.href}>{x.appeler} · {c.telephone.lisible}</a> : null}
          </div>
        </aside>
      ) : null}
    </Gabarit>
  );
}
