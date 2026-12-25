import { imagesDuTheme } from "@/lib/console/images-marque";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { EditeurApparence } from "@/components/console/EditeurApparence";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { adresseVitrine } from "@/lib/console/libelles";
import { quand } from "@/lib/gestion/libelles";
import { cadreDeGestion, modelesDePages, pagesAutomatiques, PEUT_ECRIRE } from "@/lib/gestion/pages";
import type { ContenuPage, PageEditeur } from "@/components/console/PanneauPages";
import { DIRECTION } from "@/lib/gestion/tableau";
import type { AccueilGestion } from "@/lib/gestion/accueil";
import { contenuDe, reglagesLus } from "@/lib/apparence";
import { etatMaintenance } from "@/lib/maintenance";
import { conseilsDe } from "@/lib/gestion/conseils";
import { t } from "@/lib/i18n";
import { nomsEquipe } from "@/lib/gestion/noms";
import { dernierJourDe } from "@/lib/jours";
import "../../apparence.css";

import { ouvrirPourEquipe } from "@/components/console/PremiersPas";
export const metadata: Metadata = { title: "Éditeur de la vitrine" };

/* ============================================================================
   L'ÉDITEUR DE LA VITRINE — tout ce qui se voit sur la vitrine, réglé au même
   endroit en voyant la vraie vitrine changer à côté (ordinateur ou
   téléphone) : le style (structure, couleurs, polices, formes, rythme),
   l'accueil (ses sections, leurs textes et leurs photos), l'en-tête et le
   pied de page (l'annonce, les réseaux, le bouton WhatsApp, les horaires),
   les pages de la boutique (À propos, questions…), ses conseils
   (« Comment choisir… », migration …_conseils). Chaque geste
   s'enregistre dans un brouillon que les visiteurs ne voient pas ;
   « Publier » met le tout en ligne. Propriétaire et administrateur règlent ;
   la direction regarde.
   ========================================================================== */

type ApparenceGestion = {
  theme: boolean;
  version: number | null;
  publie: Record<string, unknown> | null;
  reglages: Record<string, unknown> | null;
  pages: {
    id: string; slug: string; genre: "texte" | "questions"; titre_fr: string; corps_fr: string; publie: boolean; dans_pied: boolean; version: number;
    meta_titre_fr: string | null; meta_description_fr: string | null;
    brouillon: (Omit<ContenuPage, "meta_titre_fr" | "meta_description_fr"> & { meta_titre_fr?: string | null; meta_description_fr?: string | null }) | null;
  }[];
  modifie_le: string | null;
  modifie_par: string | null;
  brouillon: { contenu: Record<string, unknown>; version: number; jeton: string; modifie_le: string; modifie_par: string | null } | null;
};

export default async function Apparence({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; panneau?: string; page?: string; conseil?: string; vue?: string; bloc?: string }>;
}) {
  const [{ slug }, q] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  // Les autres rôles (un lien reçu, une ancienne adresse : accueil, pages) : l'avis « réservé », pas « introuvable ».
  if (!DIRECTION.includes(boutique.role)) redirect(`/gestion/${slug}?reserve=apparence`);
  const sb = await clientSession();
  const [{ data, error }, accueil, cadre, hoteConsole, { data: piece }, { data: numero }, { data: themeImages }, lusConseils, { data: soldes }, { data: codes }] = await Promise.all([
    sb.rpc("gestion_apparence", { p_boutique_id: boutique.boutique_id }),
    // Ce que l'accueil peut montrer : les rayons, les pages, les avis, les marques.
    sb.rpc("gestion_accueil", { p_boutique_id: boutique.boutique_id }),
    cadreDeGestion(sb, boutique.boutique_id),
    headers().then((h) => h.get("host")),
    // Une fiche à regarder dans l'aperçu : la première pièce mise en avant.
    sb.from("produits").select("slug, nom_fr").eq("boutique_id", boutique.boutique_id).eq("publie", true)
      .order("mis_en_avant", { ascending: false }).order("position").limit(1).maybeSingle(),
    // Le numéro WhatsApp (écran Réglages) : sans lui, pas de bouton flottant.
    sb.from("reglages").select("valeur").eq("boutique_id", boutique.boutique_id).eq("cle", "contact.whatsapp").maybeSingle(),
    // Le logo, le monogramme et l'icône d'onglet : le commerçant les pose dans « En-tête et pied ».
    sb.from("themes").select("version, code, sections, logo_chemin, logo_ratio, logo_mode, monogramme_chemin, favicon_chemin")
      .eq("boutique_id", boutique.boutique_id).maybeSingle(),
    // Les conseils (en ligne et leur brouillon), et les produits et rayons qu'ils peuvent lier.
    sb.rpc("gestion_conseils", { p_boutique_id: boutique.boutique_id }),
    // Les promotions en cours qui ont une fin : leur dernier jour se propose pour l'annonce et les blocs qui en parlent.
    sb.from("soldes").select("nom, fin").eq("boutique_id", boutique.boutique_id).eq("statut", "en_cours").not("fin", "is", null).order("fin").limit(3),
    sb.from("codes_promo").select("code, fin").eq("boutique_id", boutique.boutique_id).eq("actif", true).eq("avoir", false)
      .or("limite_utilisations.is.null,limite_utilisations.gt.1") // le bon d'un seul client (fidélité, geste) ne s'annonce pas
      .gt("fin", new Date().toISOString()).order("fin").limit(3),
  ]);
  if (error) throw new Error(`Apparence illisible : ${error.message}`);
  if (accueil.error) throw new Error(`Accueil illisible : ${accueil.error.message}`);
  if (lusConseils.error) throw new Error(`Conseils illisibles : ${lusConseils.error.message}`);
  const conseils = conseilsDe(lusConseils.data);
  const a = data as ApparenceGestion;
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const infos = accueil.data as AccueilGestion;
  const hote = cadre?.boutique.hote_principal ?? null;
  const ouverte = boutique.statut === "active";
  // Derrière une page d'attente (ouverte pour l'équipe seulement, maintenance) : le jeton de regard de
  // l'équipe, pour que l'aperçu montre la vitrine même sans brouillon.
  const attente = await etatMaintenance();
  const regard = ouverte && (attente.plateforme || attente.boutiques[slug])
    ? (((await sb.rpc("gestion_jeton_regard", { p_boutique_id: boutique.boutique_id })).data as string | null) ?? null)
    : null;
  const message = q.ok ? { ok: true, texte: q.ok } : q.erreur ? { ok: false, texte: q.erreur } : null;
  const publie = contenuDe(a.publie ?? { sections: null });
  // Un brouillon d'avant l'accueil dans l'éditeur : l'accueil publié le complète.
  const brouillon = a.brouillon ? contenuDe(a.brouillon.contenu) : null;
  if (brouillon && brouillon.sections === undefined) brouillon.sections = publie.sections ?? null;
  const pages: PageEditeur[] = (a.pages ?? []).map((p) => {
    // Ce que la page dit à Google : celui du brouillon s'il l'écrit (un brouillon d'avant ne l'écrit pas), sinon celui en ligne.
    const google = { meta_titre_fr: p.meta_titre_fr ?? "", meta_description_fr: p.meta_description_fr ?? "" };
    return {
      id: p.id, slug: p.slug, version: p.version,
      brouillon: p.brouillon ? {
        ...p.brouillon,
        meta_titre_fr: p.brouillon.meta_titre_fr ?? google.meta_titre_fr, meta_description_fr: p.brouillon.meta_description_fr ?? google.meta_description_fr,
      } : null,
      en_ligne: { titre_fr: p.titre_fr, corps_fr: p.corps_fr, genre: p.genre, publie: p.publie, dans_pied: p.dans_pied, ...google },
    };
  });
  const panneaux = ["accueil", "cadre", "pages", "conseils"] as const;
  const panneau = (panneaux as readonly string[]).includes(q.panneau ?? "") ? (q.panneau as (typeof panneaux)[number]) : "style";

  return (
    <EditeurApparence
      regard={regard}
      key={`${a.version ?? 0}-${a.brouillon?.version ?? 0}`}
      action={`/gestion/${slug}/apparence/action`}
      photoAction={`/gestion/${slug}/accueil/photo`}
      logo={themeImages ? { action: `/gestion/${slug}/apparence/logo`, slug, images: imagesDuTheme(themeImages as Record<string, unknown>) } : null}
      retour={`/gestion/${slug}`}
      vitrine={hote && ouverte ? adresseVitrine(hote, hoteConsole) : null}
      ouvrirAEquipe={boutique.statut === "en_preparation" && PEUT_ECRIRE.includes(boutique.role) ? ouvrirPourEquipe(slug) : null}
      ecrit={PEUT_ECRIRE.includes(boutique.role) && a.theme}
      nom={boutique.nom}
      fiche={piece ? { chemin: `/produit/${piece.slug}`, nom: piece.nom_fr ?? "Une fiche produit" } : null}
      panneau={panneau}
      bloc={brouillon ? null : publie.sections?.find((s) => s.cle === q.bloc)?.cle ?? null}
      vue={q.vue === "apercu" ? "apercu" : "reglages"}
      pages={pages}
      pageOuverte={q.page && (q.page === "nouvelle" || pages.some((p) => p.id === q.page)) ? q.page : null}
      conseils={conseils}
      conseilOuvert={q.conseil && (q.conseil === "nouveau" || conseils.conseils.some((x) => x.id === q.conseil)) ? q.conseil : null}
      gabaritTitre={t.seo.gabaritTitre(boutique.nom)}
      modeles={cadre ? modelesDePages(cadre) : []}
      office={pagesAutomatiques(cadre, slug)}
      affichee={hote}
      infos={{ rayons: infos.rayons, pages: infos.pages, avis: infos.avis, marques: infos.marques, produits: infos.produits, en_avant: infos.en_avant ?? 0, catalogue: infos.catalogue ?? [] }}
      fins={[...(soldes ?? []), ...(codes ?? []).map((c) => ({ nom: c.code as string, fin: c.fin }))]
        .map((p) => ({ nom: p.nom as string, jour: dernierJourDe(p.fin as string) })).sort((x, y) => x.jour.localeCompare(y.jour))}
      reglages={reglagesLus(a.reglages, true)}
      whatsapp={String((numero as { valeur?: unknown } | null)?.valeur ?? "").replace(/\D/g, "").length >= 8}
      version={a.version}
      publie={{ ...publie, sections: publie.sections ?? null }}
      brouillon={a.brouillon && brouillon ? {
        contenu: brouillon,
        version: a.brouillon.version,
        jeton: a.brouillon.jeton,
        auteur: nomDe(a.brouillon.modifie_par),
        quand: quand(a.brouillon.modifie_le),
      } : null}
      message={message}
    />
  );
}
