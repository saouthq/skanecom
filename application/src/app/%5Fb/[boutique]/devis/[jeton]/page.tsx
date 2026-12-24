import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoutonImprimerVitrine, RepondreDevis } from "@/components/RepondreDevis";
import { FeuilleDevis } from "@/components/FeuilleDevis";
import { Gabarit } from "@/components/Gabarit";
import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { contactDe } from "@/lib/contact";
import { JETON_DEVIS, finProche, type DevisDuLien } from "@/lib/devis-lien";
import { vendeurDevis } from "@/lib/gestion/devis";
import { gouvernoratsOuSecours } from "@/lib/gouvernorats";
import { identiteLegale, nomJuridique } from "@/lib/legal";
import { urlFichier } from "@/lib/photos";
import { jourLong } from "@/lib/reglement";
import { supabase } from "@/lib/supabase";
import { t } from "@/lib/i18n";
// Dans la page, jamais dans un composant du navigateur (voir compte/recu) ; et un devis expiré n'a pas de réponse.
import "@/app/devis-lien.css";

/* ============================================================================
   LE LIEN D'UN DEVIS — la boutique l'a fait à la main, son client l'ouvre depuis
   WhatsApp ou son e-mail, sans compte : la feuille (la même que l'imprimé),
   puis accepter ou refuser. L'adresse est la clé : elle ne s'indexe pas, ne se
   garde pas, ne part à personne (src/proxy.ts, lib/page-privee.ts). Expiré, le
   lien ne dit plus que son numéro et comment joindre la boutique.
   ========================================================================== */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: t.lienDevis.meta, robots: { index: false, follow: false }, referrer: "strict-origin" };

export default async function PageLienDevis({ params }: { params: Promise<{ boutique: string; jeton: string }> }) {
  const { boutique, jeton } = await params;
  if (!JETON_DEVIS.test(jeton)) notFound();
  const cadre = await chargeCadre(boutique);
  const { data, error } = await clientService().rpc("devis_par_lien", { p_boutique_id: cadre.boutique.id, p_jeton: jeton });
  if (error) throw new Error(`Devis illisible : ${error.message}`);
  if (!data) notFound();
  const d = data as DevisDuLien;
  const x = t.lienDevis;
  const c = contactDe(cadre, x.messageWhatsapp(d.numero));
  const joindre = (
    <div className="dl-joindre">
      {c.whatsapp ? <a className="btn btn-second" href={c.whatsapp.href} target="_blank" rel="noopener noreferrer">{x.whatsapp}</a> : null}
      {c.telephone ? <a className="btn btn-second" href={c.telephone.href}>{x.appeler} · {c.telephone.lisible}</a> : null}
    </div>
  );

  if (!("lignes" in d)) {
    return (
      <Gabarit className="enveloppe flex-1 compte-page dl-page">
        <div className="listing-vide dl-fini">
          <p className="legende">{d.numero}</p>
          <h1>{d.statut === "expire" ? x.expireTitre : x.annuleTitre}</h1>
          <p>{d.statut === "expire" ? x.expireTexte(jourLong(d.valide_jusqu_au)) : d.motif}</p>
          {joindre}
        </div>
      </Gabarit>
    );
  }

  const fin = d.statut === "envoye" ? finProche(d.valide_jusqu_au) : null;
  const id = identiteLegale(cadre);
  const logo = cadre.theme.logo;
  const { data: gouvernorats } = d.statut === "envoye" ? await supabase.from("gouvernorats").select("code, nom_fr").order("position") : { data: null };
  return (
    <Gabarit className="enveloppe flex-1 compte-page dl-page">
      <header className="compte-tete dl-tete fd-ecran">
        <div>
          <h1>{d.statut === "envoye" ? x.titre(cadre.boutique.nom) : d.statut === "accepte" ? x.accepteTitre : x.refuseTitre}</h1>
          <p className="legende">
            {d.statut === "envoye" ? x.chapo(jourLong(d.valide_jusqu_au)) : d.statut === "accepte" ? x.accepteTexte(d.commande ?? "") : x.refuseTexte}
          </p>
          {fin ? <p className="dl-fin">{x.fin(fin)}</p> : null}
        </div>
        <span className="dl-tete-gestes">
          {d.statut === "accepte" ? <a className="btn btn-primaire" href="/suivi">{x.suivre}</a> : null}
          <BoutonImprimerVitrine libelle={x.imprimer} />
        </span>
      </header>
      <FeuilleDevis
        vendeur={vendeurDevis(id, nomJuridique(id), logo ? { src: urlFichier(logo.chemin), image: logo.mode === "image", ratio: logo.ratio } : null)}
        devis={{
          numero: d.numero, date: d.envoye_le ?? d.cree_le, valide: d.valide_jusqu_au, note: d.note, frais: d.frais_livraison_millimes ?? d.frais_prevus_millimes ?? null, tvaLivraison: d.tva_livraison,
          reglement: d.reglement, client: d.client,
          lignes: d.lignes.map((l) => ({ id: l.id, nom: l.produit_nom, libelle: l.variante_libelle, sku: l.sku, quantite: l.quantite, prix: l.prix_millimes, tva: l.tva })),
        }}
        signature={d.statut === "envoye"}
      />
      {d.statut === "envoye" ? (
        <RepondreDevis
          jeton={jeton} aVenir={d.a_venir ?? null} total={d.total_millimes} frais={d.frais_livraison_millimes} fraisPrevus={d.frais_prevus_millimes ?? null} reglement={d.reglement}
          nom={d.client.nom ?? ""} telephone={d.client.telephone ?? ""}
          gouvernorats={gouvernoratsOuSecours(gouvernorats)} retrait={cadre.retrait} magasins={cadre.magasins} retractationJours={id.retractationJours}
        />
      ) : null}
      {c.whatsapp || c.telephone ? (
        <aside className="dl-question fd-ecran"><span>{x.question}</span>{joindre}</aside>
      ) : null}
    </Gabarit>
  );
}
