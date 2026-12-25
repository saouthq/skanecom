import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Image from "@/components/ImageFichier";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { DepotPhotos } from "@/components/console/DepotPhotos";
import { PropositionIA } from "@/components/console/PropositionIA";
import { Icone } from "@/components/console/Icone";
import { OngletsFiche } from "@/components/console/OngletsFiche";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { urlFichier, AXES_SANS_ALLURE } from "@/lib/photos";
import { formateMontant } from "@/lib/prix";
import { texteBrut } from "@/lib/seo";
import { paliersDe } from "@/lib/paliers";
import { quand } from "@/lib/gestion/libelles";
import { boutiqueSansTva, etatAchats, libelleTaux, margeArticle, origineCout, type ChangementCout } from "@/lib/gestion/achats";
import { voirSurVitrine } from "@/lib/gestion/regard";
import { ouvrirPourEquipe } from "@/components/console/PremiersPas";
import { TAUX_TVA, htDe, libelleTva } from "@/lib/tva";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { redactionOuverte } from "@/lib/gestion/claude";
import type { EtatRedaction } from "@/lib/gestion/redaction";
import { ChampCodeBarres } from "@/components/console/ChampCodeBarres";
import { Confirmation } from "@/components/console/Confirmation";
import { EnregistrerDeclinaisons } from "@/components/console/EnregistrerDeclinaisons";
import { StockFiche } from "@/components/console/StockFiche";
import { lieuxDe } from "@/lib/gestion/stock";
import { lieuxDuMembre } from "@/lib/gestion/roles";
import { AjoutDeclinaisons } from "@/components/console/AjoutDeclinaisons";
import { propositionsDeclinaisons } from "@/lib/gestion/propositions";
import { Liste } from "@/components/console/Liste";
import { compteVersions, titreVersions } from "@/lib/gestion/mots";
import { jusquA } from "@/lib/gestion/promotions";
import type { StockACorriger } from "@/lib/gestion/stock";
import {
  LIBELLES_MOTIF,
  MODES_STOCK,
  AUTRES_MOUVEMENTS,
  PEUT_MODIFIER,
  PEUT_STOCKER,
  etatStock,
  poidsChamp,
  valeurSaisie,
  type FicheProduit,
  type FicheTechnique,
} from "@/lib/gestion/catalogue";

export const metadata: Metadata = { title: "Produit" };

/* ============================================================================
   LA FICHE PRODUIT AU BACKOFFICE — dans l'ordre des gestes du quotidien :

   1. les photos (la première est celle des listes de la vitrine) ;
   2. les déclinaisons et leur STOCK (réception d'un arrivage, inventaire,
      casse) et leurs prix ;
   3. une déclinaison de plus (une couleur, une taille) ;
   4. la fiche : nom, description, marque, rayon, en vitrine ou non ;
   5. la fiche technique : les caractéristiques de son rayon (B9) ;
   6. l'historique des mouvements de stock.

   La base revérifie chaque geste (supabase/migrations/…_gestion_catalogue.sql) ;
   l'écran ne propose que ce que le rôle permet.
   ========================================================================== */
export default async function FicheProduitBackoffice({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; stock?: string; transfert?: string; toutes?: string; prevenir?: string; cree?: string; autre?: string; corriger?: string; ajouter?: string }>;
}) {
  const [{ slug, id }, messages] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const sb = await clientSession();
  const [{ data: df }, { data, error }, { data: technique }, { data: pro }, { data: remises }, { data: lusPaliers }, cadre, { data: studio }, { data: redaction }] = await Promise.all([
    // La formule de la boutique : un champ qu'elle n'ouvre pas le dit avant qu'on le remplisse.
    sb.rpc("gestion_formule", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: id }),
    sb.rpc("gestion_fiche_technique", { p_boutique_id: boutique.boutique_id, p_produit_id: id }),
    sb.rpc("gestion_pro_etat", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_soldes_du_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: id }),
    sb.rpc("gestion_paliers", { p_boutique_id: boutique.boutique_id, p_produit_id: id }),
    cadreDeGestion(sb, boutique.boutique_id),
    sb.rpc("gestion_studio_etat", { p_boutique_id: boutique.boutique_id }),
    sb.rpc("gestion_redaction_etat", { p_boutique_id: boutique.boutique_id }),
  ]);
  const fermes = (df as { fermes?: Record<string, { nom: string } | null> } | null)?.fermes ?? {};
  // « Prix barré » hors formule : la vitrine ne le montrera pas (null : ouvert ; « » : aucune formule ne l'ouvre).
  const barreFerme = "catalogue.afficher_prix_barres" in fermes ? (fermes["catalogue.afficher_prix_barres"]?.nom ?? "") : null;
  const cleBarre = barreFerme === null ? null : (
    <span className="ui-etat fp-cle" title={barreFerme ? `La vitrine n'affiche pas les prix barrés avec votre formule : ils viennent avec la formule ${barreFerme}` : "SkanEcom n'a pas ouvert les prix barrés à votre boutique : demandez-le dans Assistance"}>
      <Icone nom="cle" taille={11} /> {barreFerme ? `Formule ${barreFerme}` : "Fermé"}
    </span>
  );
  // Le studio photo (module studio_photo) : une photo du téléphone devient une photo de catalogue.
  const avecStudio = Boolean((studio as { actif?: boolean } | null)?.actif);
  // La rédaction par l'IA (module redaction, clé de l'API posée, lib/gestion/claude.ts) : des propositions à
  // relire, pour la description et pour Google ; ce qu'il en reste aujourd'hui.
  const etatRedaction = redaction as EtatRedaction | null;
  const avecRedaction = redactionOuverte(etatRedaction);
  const restantesIA = etatRedaction?.restantes ?? 0;
  // Les prix par quantité (« 2 pour 99 », migration 71) : trois lignes à remplir.
  const paliers = paliersDe(lusPaliers);
  const reglePrix = ["proprietaire", "admin"].includes(boutique.role);
  // Les prix barrés en cours sur ce produit (module promotions) : chaque
  // déclinaison remisée le dit, et ce qu'il advient d'un prix changé ici.
  const operations = (remises as { id: string; nom: string; pourcentage: number; variantes: string[]; dernier_jour: string | null }[] | null) ?? [];
  const operationDe = new Map(operations.flatMap((o) => o.variantes.map((v) => [v, o] as const)));
  // Le prix pro de chaque déclinaison, avec le module des comptes professionnels.
  const avecPrixPro = Boolean((pro as { actif: boolean } | null)?.actif);
  if (error) throw new Error(`Produit illisible : ${error.message}`);
  if (!data) notFound();
  const f = data as FicheProduit;
  const lignesTechniques = ((technique as FicheTechnique | null)?.attributs ?? []);
  // Le prix d'achat de chaque déclinaison (réglage achats.suivi ; propriétaire et administrateur).
  const [achats, horsTva] = await Promise.all([etatAchats(sb, boutique.boutique_id), boutiqueSansTva(sb, boutique.boutique_id)]);
  const ttc = horsTva ? "" : " TTC";
  const [{ data: lusCouts }, { data: hc }] = achats.lisible
    ? await Promise.all([sb.rpc("gestion_couts_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: f.id }),
        sb.rpc("gestion_couts_historique", { p_boutique_id: boutique.boutique_id, p_produit_id: f.id })])
    : [{ data: null }, { data: null }];
  const couts = (lusCouts ?? {}) as Record<string, number | null>;
  // Et d'où il vient : une saisie, un fichier, la moyenne après un arrivage (…_prix_d_achat_garde ; alpha, Mourad N085).
  const historiqueCouts = (hc ?? []) as ChangementCout[];
  // Les prix de vente sont TTC : le taux de l'article, à défaut celui de la boutique, donne le HT et la marge.
  const tva = f.tva ?? f.tva_defaut;
  const marge = (v: FicheProduit["variantes"][number]) => margeArticle(v.prix, couts[v.id], tva);
  const sansTva = f.tva_defaut === null ? "Non indiquée" : `Celle de la boutique (${libelleTva(f.tva_defaut)})`;
  // Le code-barres de chaque déclinaison (scanné en réception, en inventaire, en préparation).
  const { data: lusCodes } = await sb.from("variantes").select("id, code_barres").eq("boutique_id", boutique.boutique_id).eq("produit_id", f.id);
  const codeDe = new Map(((lusCodes ?? []) as { id: string; code_barres: string | null }[]).map((x) => [x.id, x.code_barres ?? ""]));
  // L'historique des prix (migration 125100) : « il était à combien le mois dernier ? ».
  const { data: hp } = f.variantes.length
    ? await sb.from("prix_historique").select("variante_id, prix_avant, prix_apres, barre_avant, barre_apres, motif, created_at")
        .eq("boutique_id", boutique.boutique_id).in("variante_id", f.variantes.map((v) => v.id))
        .order("created_at", { ascending: false }).limit(30)
    : { data: null };
  const historiquePrix = (hp ?? []) as { variante_id: string; prix_avant: number | null; prix_apres: number; barre_avant: number | null; barre_apres: number | null; motif: string | null; created_at: string }[];

  const modifie = PEUT_MODIFIER.includes(boutique.role);
  const stocke = PEUT_STOCKER.includes(boutique.role);
  const action = `/gestion/${slug}/produits/${f.id}/action`;
  // La bibliothèque des déclinaisons : ce que la boutique emploie déjà, le même rayon d'abord.
  const propositions = modifie ? await propositionsDeclinaisons(sb, boutique.boutique_id, f) : { axes: [], valeurs: {} };
  const actionPhotos = `/gestion/${slug}/produits/${f.id}/photos`;
  // Ce qui change d'une version à l'autre, par son nom : « 3 tailles », « Tailles et couleurs » (lib/gestion/mots.ts).
  const labels = f.axes.map((x) => x.label);
  const versions = (n: number) => compteVersions(labels, n);
  const libelleDe = new Map(f.variantes.map((v) => [v.id, v.libelle ?? v.sku]));
  // « Montrée pour » : une photo vaut pour une allure — la couleur, toutes
  // tailles confondues (la vitrine l'applique ainsi, lib/photos.ts). Une
  // couleur et une taille : un choix par couleur ; sinon, par déclinaison.
  const axesTaille = f.axes.filter((a) => AXES_SANS_ALLURE.test(a.cle));
  const parAllure = new Map<string, { id: string; libelle: string }>();
  const representant = new Map<string, string>();
  for (const v of f.variantes) {
    const traits = Object.entries(v.options ?? {}).filter(([k]) => !AXES_SANS_ALLURE.test(k)).map(([, val]) => val);
    const groupe = axesTaille.length && traits.length ? traits.join(" · ") : null;
    const cle = groupe ?? v.id;
    if (!parAllure.has(cle)) {
      const toutes = axesTaille.map((a) => a.label.toLowerCase().replace(/([^sx])$/, "$1s")).join(" et ");
      parAllure.set(cle, { id: v.id, libelle: groupe ? `${groupe} (toutes les ${toutes})` : (v.libelle ?? v.sku) });
    }
    representant.set(v.id, parAllure.get(cle)!.id);
  }
  const allures = [...parAllure.values()];
  const actives = f.variantes.filter((v) => v.actif);
  // La réception de l'arrivage, sur ce seul produit : toutes ses déclinaisons d'un coup (Entrée passe à la suivante).
  const reception = `/gestion/${slug}/produits/reception?${new URLSearchParams({ q: f.nom, produit: id })}`;
  const stockTotal = actives.reduce((n, v) => n + v.stock, 0);
  const prixMin = actives.length ? Math.min(...actives.map((v) => v.prix)) : null;
  const prixMax = actives.length ? Math.max(...actives.map((v) => v.prix)) : null;
  const maintenant = new Date();
  // La fiche sur la vitrine : ce que le client voit (un brouillon : l'aperçu n'existe pas encore).
  const hote = cadre?.boutique.hote_principal ?? null;
  // La boutique est encore fermée à tous : le même bouton l'ouvre d'abord à l'équipe (propriétaire, administrateur).
  const surVitrine = hote && f.publie && boutique.statut !== "en_preparation" ? voirSurVitrine(slug, `/produit/${f.slug}`) : null;
  const ouvreEtMontre = hote && f.publie && boutique.statut === "en_preparation" && modifie;
  // Dans Google (migration …_referencement) : le titre et la description écrits pour lui, sinon ce que la vitrine compose.
  const { data: luSeo } = await sb.rpc("gestion_referencement_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: id });
  const seo = luSeo as { titre: string | null; description: string | null } | null;
  const google = {
    titre: seo?.titre || `${f.nom} | ${boutique.nom}`,
    description: seo?.description
      || (prixMin !== null ? `${f.nom} — ${formateMontant(prixMin)} TND. Paiement à la livraison partout en Tunisie.` : texteBrut(f.description, 160))
      || "La description de la fiche, quand elle sera écrite.",
  };
  // Les mouvements : les huit derniers, le reste replié.
  const MOUVEMENTS_VUS = 8;

  // « Fiche complète à N % » : ce qui fait une bonne fiche, chaque manque mène à son onglet.
  const techRemplies = lignesTechniques.filter((l) => (l as { valeur?: string | null }).valeur).length;
  const aFaire: { libelle: string; ok: boolean; onglet: string }[] = [
    {
      // Dire ce qui manque, pas seulement que ça manque.
      libelle: (() => {
        const n = (f.description ?? "").trim().length;
        return !f.nom ? "Un nom" : n === 0 ? "Une description" : n < 80 ? `Une description plus longue (${n} caractères sur 80)` : "Un nom et une description";
      })(),
      ok: Boolean(f.nom) && (f.description ?? "").trim().length >= 80, onglet: "general",
    },
    {
      libelle: !f.categorie_id && !f.marque ? "Un rayon et une marque" : !f.categorie_id ? "Un rayon" : !f.marque ? "Une marque" : "Un rayon et une marque",
      ok: Boolean(f.categorie_id) && Boolean(f.marque), onglet: "general",
    },
    { libelle: `Trois photos au moins (${f.images.length})`, ok: f.images.length >= 3, onglet: "photos" },
    { libelle: "Du stock à vendre", ok: stockTotal > 0, onglet: "prix" },
    // Le poids ne manque que si la livraison s'en sert (supplément au poids).
    ...(cadre?.tranchesPoids && actives.length ? [{
      libelle: actives.length > 1 ? `Le poids de chaque version (${actives.filter((v) => v.poids !== null).length} sur ${actives.length})` : "Son poids",
      ok: actives.every((v) => v.poids !== null), onglet: "prix",
    }] : []),
    ...(lignesTechniques.length ? [{ libelle: `La fiche technique (${techRemplies} sur ${lignesTechniques.length})`, ok: techRemplies === lignesTechniques.length, onglet: "technique" }] : []),
  ];
  const complet = Math.round((100 * aFaire.filter((x) => x.ok).length) / aFaire.length);
  const depuis60 = maintenant.getTime() - 60 * 86_400_000;
  const ventes = f.mouvements.filter((m) => m.motif === "vente" && new Date(m.le).getTime() >= depuis60);
  const vendues = ventes.reduce((n, m) => n - m.delta, 0);
  const commandes60 = new Set(ventes.map((m) => m.commande).filter(Boolean)).size;
  // Plusieurs lieux de stock (réglage stock.lieux) : où sont les pièces de chaque déclinaison.
  const lieux = await lieuxDe(sb, boutique.boutique_id);
  const { data: rp } = lieux.length
    ? await sb.rpc("gestion_stock_lieux_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: f.id })
    : { data: null };
  const parLieu = (rp ?? {}) as Record<string, Record<string, number>>;
  // Où ce membre bouge des pièces : partout, ou dans son seul lieu (il lit les autres).
  const miens = lieuxDuMembre(boutique, lieux);
  const lieuArrivages = miens.find((l) => l.recoit_les_arrivages)?.id ?? miens[0]?.id ?? "";
  // Ce qu'il y a sur l'étagère, version par version (et lieu par lieu) : à corriger d'un chiffre (migration …_stock_en_un_chiffre).
  const { data: aCorriger } = stocke
    ? await sb.rpc("gestion_stock_a_corriger", { p_boutique_id: boutique.boutique_id, p_produit_id: f.id })
    : { data: null };
  const etageres = (aCorriger ?? []) as StockACorriger[];
  // Supprimer le produit (propriétaire, administrateur) : ce qui partira, ce qui le retient.
  const { data: luSuppression } = modifie
    ? await sb.rpc("gestion_suppression_produit", { p_boutique_id: boutique.boutique_id, p_produit_id: f.id })
    : { data: null };
  const suppression = luSuppression as {
    supprimable: boolean; commandes: string[]; devis: string[]; lots: string[];
    declinaisons: number; stock: number; photos: number; avis: number; vendues: number;
  } | null;
  const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
  // « sa déclinaison », « ses 7 déclinaisons » : ce qui part avec lui.
  const avec = (n: number, un: string, plusieurs: string) => (n > 1 ? `ses ${n} ${plusieurs}` : un);
  const partent = suppression ? [
    suppression.declinaisons > 1 ? `ses ${versions(suppression.declinaisons)}` : null,
    suppression.photos ? avec(suppression.photos, "sa photo", "photos") : null,
    suppression.stock ? avec(suppression.stock, "sa pièce en stock", "pièces en stock") : null,
    suppression.avis ? avec(suppression.avis, "son avis", "avis") : null,
  ].filter(Boolean).join(", ") || "sa fiche" : "";
  const cote = (
    <>
      <section className="carte fo-bloc" aria-labelledby="fo-complet">
        <div className="fo-bloc-tete">
          <h2 id="fo-complet">Fiche complète à {complet} %</h2>
          <span className="discret">{aFaire.filter((x) => !x.ok).length ? `${aFaire.filter((x) => !x.ok).length} à faire` : "rien à faire"}</span>
        </div>
        <div className="ft-barre" aria-hidden="true"><span style={{ inlineSize: `${complet}%` }} data-complet={complet === 100 ? "" : undefined} /></div>
        <ul className="fo-afaire" role="list">
          {aFaire.map((x) => (
            <li key={x.libelle} data-ok={x.ok ? "" : undefined}>
              <span className="fo-coche" aria-hidden="true">{x.ok ? "✓" : ""}</span>
              {x.ok ? <span>{x.libelle}</span> : <a href={`#${x.onglet}`}>{x.libelle}</a>}
            </li>
          ))}
        </ul>
      </section>
      <section className="carte fo-bloc" aria-labelledby="fo-ventes">
        <h2 id="fo-ventes">Sur 60 jours</h2>
        <div className="fo-chiffres">
          <p><b className="tabular-nums">{vendues}</b><span className="discret">pièce{vendues > 1 ? "s" : ""} vendue{vendues > 1 ? "s" : ""}</span></p>
          <p><b className="tabular-nums">{commandes60}</b><span className="discret">commande{commandes60 > 1 ? "s" : ""}</span></p>
        </div>
        {stockTotal > 0 && vendues > 0 ? (
          // Au-delà d'un an, un nombre de jours ne dit plus rien (« 1 320 jours »).
          <p className="discret fo-rythme">
            {Math.round(stockTotal / (vendues / 60)) > 365
              ? "Au rythme actuel, le stock tient plus d'un an."
              : `Au rythme actuel, le stock tient environ ${Math.max(1, Math.round(stockTotal / (vendues / 60)))} jours.`}
          </p>
        ) : null}
        <Link className="lien" href={`/gestion/${slug}/stock/journal?${new URLSearchParams({ q: f.nom.slice(0, 60), jours: "90" })}`}>Son journal de stock</Link>
      </section>
      {suppression ? (
        <section className="carte fo-bloc fo-supprimer" aria-labelledby="fo-supprimer">
          <h2 id="fo-supprimer">Supprimer ce produit</h2>
          {suppression.supprimable ? (
            <>
              <p className="discret">
                Il quitte le catalogue pour de bon, avec {partent}.
                {suppression.vendues > 1 ? ` Les ${suppression.vendues} pièces déjà vendues restent dans leurs commandes.` : suppression.vendues === 1 ? " La pièce déjà vendue reste dans sa commande." : ""}
                {f.publie ? " Pour seulement ne plus le vendre, décochez « En vitrine »." : ""}
              </p>
              <Confirmation
                id="supprimer-produit"
                declencheur={<><Icone nom="corbeille" taille={14} /> Supprimer le produit</>}
                classeDeclencheur="btn btn-danger btn-petit"
                titre={`Supprimer « ${f.nom} » ?`}
                texte={<>Partent avec lui : {partent}. {suppression.vendues > 0 ? "Les commandes passées gardent leurs lignes. " : ""}C&apos;est définitif.</>}
                action={action}
                champs={{ action: "supprimer" }}
                bouton="Supprimer définitivement"
              />
            </>
          ) : (
            <p className="discret">
              Pas maintenant : il est
              {suppression.commandes.length ? ` dans ${pluriel(suppression.commandes.length, "commande en cours", "commandes en cours")} (${suppression.commandes.slice(0, 3).join(", ")}${suppression.commandes.length > 3 ? "…" : ""})` : ""}
              {suppression.commandes.length && (suppression.devis.length || suppression.lots.length) ? "," : ""}
              {suppression.devis.length ? ` dans ${pluriel(suppression.devis.length, "devis en cours", "devis en cours")} (${suppression.devis.slice(0, 3).join(", ")})` : ""}
              {suppression.devis.length && suppression.lots.length ? "," : ""}
              {suppression.lots.length ? ` dans le lot « ${suppression.lots[0]} »` : ""}.
              {" "}{f.publie ? "Pour ne plus le vendre dès maintenant, décochez « En vitrine »." : "Il n'est pas en vitrine : vos clients ne peuvent plus le commander ; vous pouvez encore le vendre au magasin."}
            </p>
          )}
        </section>
      ) : null}
    </>
  );

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/produits`}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre={
          <>
            {f.nom}
            {f.publie
              ? <span className="ui-etat ui-etat-point ui-etat-vert">En vitrine</span>
              : <span className="ui-etat ui-etat-point">Brouillon</span>}
            {f.publie && actives.length > 0 && stockTotal <= 0
              ? <Link href="#prix" className="ui-etat ui-etat-point ui-etat-rouge">En rupture</Link>
              : f.publie && actives.some((v) => v.stock <= 0)
                ? <Link href="#prix" className="ui-etat ui-etat-point ui-etat-ambre">{actives.filter((v) => v.stock <= 0).length > 1 ? `Épuisé dans ${versions(actives.filter((v) => v.stock <= 0).length)}` : `Épuisé dans ${versions(1).replace(/^1 /, "une ")}`}</Link> : null}
          </>
        }
        description={
          <>
            <span className="tabular-nums">{stockTotal}</span> pièce{stockTotal > 1 ? "s" : ""} en stock ·{" "}
            {actives.length > 1 || labels.length ? <>{versions(actives.length)}{f.publie ? " en vente" : ""}</> : f.publie ? "en vente" : "pas en vitrine : vous seul pouvez le vendre, au magasin ou au téléphone"}
            {prixMin !== null ? <> · {prixMax !== null && prixMax > prixMin ? "dès " : ""}<Prix millimes={prixMin} /></> : null}
            {f.variantes.length > actives.length ? <> · {f.variantes.length - actives.length} hors vente</> : null}
            {" · "}créé {quand(f.cree_le, maintenant)}
          </>
        }
        actions={<>
        {modifie ? (
          <Confirmation
            id="dupliquer"
            declencheur={<><Icone nom="copier" taille={14} /> Dupliquer</>}
            classeDeclencheur="btn btn-second"
            titre="Un article qui ressemble à celui-ci"
            texte={`La copie reprend tout${labels.length ? ` (${titreVersions(labels).toLowerCase()}, prix)` : ""}, sauf ses photos. Elle reste cachée : vous la renommez, puis vous la mettez en vitrine.`}
            action={action}
            champs={{ action: "dupliquer" }}
            bouton="Créer la copie"
            classeBouton="btn btn-primaire btn-petit"
          >
            {stockTotal > 0 ? (
              <label className="opt">
                <input type="checkbox" name="avec_stock" value="1" /> Avec le même stock ({stockTotal} pièce{stockTotal > 1 ? "s" : ""}{actives.length > 1 ? `, dans ${versions(actives.length)}` : ""})
              </label>
            ) : null}
          </Confirmation>
        ) : null}
        {surVitrine ? (
          <a className="btn btn-second" href={surVitrine} target="_blank" rel="noopener">
            Voir sur la vitrine <Icone nom="externe" taille={14} />
          </a>
        ) : ouvreEtMontre ? (
          <form action={ouvrirPourEquipe(slug)} method="post" target="_blank">
            <input type="hidden" name="chemin" value={`/produit/${f.slug}`} />
            <button type="submit" className="btn btn-second" title="Votre équipe et vous serez seuls à la voir">Voir sur la vitrine <Icone nom="externe" taille={14} /></button>
          </form>
        ) : modifie && stockTotal > 0 && !f.categorie_id && f.categories.length ? (
          /* Sans rayon, il ne serait dans aucun menu : la question se pose au moment où elle compte (alpha, nadia N068). */
          <Confirmation
            id="publier-rayon"
            declencheur="Mettre en vitrine"
            classeDeclencheur="btn btn-primaire"
            titre="Dans quel rayon ?"
            texte="C'est par le menu des rayons que vos clients le trouvent."
            action={action}
            champs={{ action: "fiche", geste: "vitrine", version: f.version, nom: f.nom, description: f.description ?? "", marque: f.marque ?? "", publie: "1", ...(f.mis_en_avant ? { mis_en_avant: "1" } : {}) }}
            bouton="Mettre en vitrine"
            classeBouton="btn btn-primaire btn-petit"
          >
            <div className="champ">
              <label htmlFor="publier-categorie" className="sr-only">Son rayon</label>
              <Liste id="publier-categorie" name="categorie_id" className="entree" defaultValue="">
                <option value="">Aucun : seulement dans « Tout le catalogue » et la recherche</option>
                {f.categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </Liste>
            </div>
          </Confirmation>
        ) : modifie && stockTotal > 0 ? (
          /* Un brouillon prêt (son stock reçu) : le mettre en vitrine d'un geste, sans chercher
             la case au bas de la fiche puis « Enregistrer ». La fiche part telle qu'elle est,
             avec sa version (deux personnes sur la même fiche : la base refuse la seconde). */
          <form action={action} method="post" id="publier">
            <input type="hidden" name="action" value="fiche" />
            <input type="hidden" name="version" value={f.version} />
            <input type="hidden" name="nom" value={f.nom} />
            <input type="hidden" name="description" value={f.description ?? ""} />
            <input type="hidden" name="marque" value={f.marque ?? ""} />
            <input type="hidden" name="categorie_id" value={f.categorie_id ?? ""} />
            {f.mis_en_avant ? <input type="hidden" name="mis_en_avant" value="1" /> : null}
            <input type="hidden" name="publie" value="1" />
            <input type="hidden" name="geste" value="vitrine" />
            <button type="submit" className="btn btn-primaire">Mettre en vitrine</button>
          </form>
        ) : null}
        </>}
      />

      <div className="pile">
        {messages.ok ? (
          <p className="message message-succes" role="status">
            {messages.ok}
            {/* Créé à l'instant : son premier stock se tape d'un coup, dans ses cases. */}
            {messages.cree && stocke && f.variantes.length > 0 ? <>{" "}<a href="#prix">Dire combien vous en avez</a></> : null}
            {messages.autre && modifie ? <>{" "}<Link href={`/gestion/${slug}/produits/nouveau`}>Créer un autre article</Link></> : null}
            {/* Une pièce attendue revenue en stock : prévenir ceux qui l'attendaient. */}
            {Number(messages.prevenir) > 0 ? (
              <>
                {" "}
                <Link href={`/gestion/${slug}/reassort`}>
                  {Number(messages.prevenir) > 1 ? `${messages.prevenir} personnes l'attendaient : les prévenir` : "Une personne l'attendait : la prévenir"}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {!modifie ? (
          <p className="message">{stocke ? "Vous tenez le stock ; la fiche et les prix reviennent au propriétaire." : "Lecture seule."}</p>
        ) : null}

        {/* Une seule colonne, à toute la largeur : chaque déclinaison tient sur une ligne. */}
        <OngletsFiche
          produit={f.id}
          cote={cote}
          onglets={[
            { cle: "general", libelle: "Général", alerte: aFaire.filter((x) => !x.ok && x.onglet === "general").length, contenu: (<>
            {/* ---------------- La fiche ---------------- */}
            <section className="carte" aria-labelledby="t-fiche">
              <div className="carte-tete">
                <div>
                  <h2 id="t-fiche" className="carte-titre-icone"><Icone nom="note" /> La fiche</h2>
                  <p>Ce que la vitrine affiche. Le produit n&apos;y paraît que s&apos;il est « en vitrine ».</p>
                </div>
              </div>
              <form action={action} method="post" className="formulaire">
                <input type="hidden" name="action" value="fiche" />
                <input type="hidden" name="version" value={f.version} />
                <fieldset disabled={!modifie} className="formulaire" style={{ border: 0, padding: 0, margin: 0 }}>
                  <div className="champ">
                    <label htmlFor="nom">Nom</label>
                    <input id="nom" name="nom" required maxLength={200} defaultValue={f.nom} />
                  </div>
                  <div className="champ">
                    <label htmlFor="description">Description</label>
                    <textarea id="description" name="description" maxLength={5000} rows={5} defaultValue={f.description ?? ""}
                      placeholder="Matière, dimensions, entretien, garantie…" />
                    {modifie && avecRedaction ? (
                      <PropositionIA action={`/gestion/${slug}/produits/${f.id}/rediger`} genre="fiche" champs={{ description: "description" }} restantes={restantesIA} />
                    ) : null}
                  </div>
                  <div className="deux-colonnes">
                    <div className="champ">
                      <label htmlFor="marque">Marque <span className="facultatif">(facultatif)</span></label>
                      <input id="marque" name="marque" maxLength={80} defaultValue={f.marque ?? ""} />
                    </div>
                    <div className="champ">
                      <label htmlFor="categorie">Rayon</label>
                      <Liste id="categorie" name="categorie_id" defaultValue={f.categorie_id ?? ""}>
                        <option value="">Sans rayon</option>
                        {f.categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
                      </Liste>
                    </div>
                  </div>
                  <div className="choix choix-2">
                    <label className="choix-carte">
                      {/* Remise à neuf quand le bouton du haut change l'état : elle gardait le sien, et « Enregistrer la
                          fiche » retirait l'article qu'on venait de mettre en vitrine (alpha, N069). */}
                      <input key={f.publie ? "en-vitrine" : "brouillon"} type="checkbox" name="publie" value="1" defaultChecked={f.publie} />
                      <span><b>En vitrine</b><span className="aide">Visible et commandable sur la boutique.</span></span>
                    </label>
                    <label className="choix-carte">
                      <input type="checkbox" name="mis_en_avant" value="1" defaultChecked={f.mis_en_avant} />
                      <span><b>Mis en avant</b><span className="aide">Parmi les produits de l&apos;accueil.</span></span>
                    </label>
                  </div>
                </fieldset>
                {modifie ? (
                  <div className="carte-pied">
                    <span className="aide">Modifié {quand(f.version, maintenant)}.</span>
                    <button type="submit" className="btn btn-primaire">Enregistrer la fiche</button>
                  </div>
                ) : (
                  <p className="aide">La fiche se modifie par le propriétaire ou l&apos;administrateur.</p>
                )}
              </form>
            </section>

            {/* ---------------- Dans Google ---------------- */}
            <section className="carte" aria-labelledby="t-google">
              <div className="carte-tete">
                <div>
                  <h2 id="t-google" className="carte-titre-icone"><Icone nom="recherche" /> Dans Google</h2>
                  <p>Ce que le moteur affiche de cette fiche. Sans rien écrire, la vitrine le compose d&apos;elle-même ; à reprendre quand le nom est long ou que la description commence mal.</p>
                </div>
              </div>
              <div className="pf-google" aria-label="Aperçu du résultat dans Google">
                <span className="pf-google-adresse">{hote ?? "votre-boutique.tn"} › produit</span>
                <span className="pf-google-titre">{google.titre}</span>
                <span className="pf-google-texte">{google.description}</span>
              </div>
              <form action={action} method="post" className="formulaire">
                <input type="hidden" name="action" value="referencement" />
                <fieldset disabled={!modifie} className="formulaire" style={{ border: 0, padding: 0, margin: 0 }}>
                  <div className="champ">
                    <label htmlFor="meta-titre">Titre pour Google <span className="facultatif">(facultatif, 60 caractères conseillés)</span></label>
                    <input id="meta-titre" name="meta_titre" maxLength={70} defaultValue={seo?.titre ?? ""} placeholder={f.nom.slice(0, 60)} />
                  </div>
                  <div className="champ">
                    <label htmlFor="meta-description">Description pour Google <span className="facultatif">(facultatif, 150 caractères conseillés)</span></label>
                    <textarea id="meta-description" name="meta_description" maxLength={200} rows={2} defaultValue={seo?.description ?? ""}
                      placeholder="Ce qui donne envie de cliquer : à quoi sert le produit, ce qui le distingue." />
                  </div>
                  {modifie && avecRedaction ? (
                    <PropositionIA action={`/gestion/${slug}/produits/${f.id}/rediger`} genre="google"
                      champs={{ titre: "meta-titre", description: "meta-description" }} restantes={restantesIA}
                      adresse={`${hote ?? "votre-boutique.tn"} › produit`} />
                  ) : null}
                </fieldset>
                {modifie ? (
                  <div className="carte-pied">
                    <span className="aide">Google met quelques jours à reprendre un changement.</span>
                    <button type="submit" className="btn btn-second">Enregistrer</button>
                  </div>
                ) : null}
              </form>
            </section>

            </>) },
            { cle: "photos", libelle: "Photos", alerte: aFaire.filter((x) => !x.ok && x.onglet === "photos").length, contenu: (<>
            {/* ---------------- Photos ---------------- */}
            <section className="carte" aria-labelledby="t-photos">
              <div className="carte-tete">
                <div>
                  <h2 id="t-photos" className="carte-titre-icone">
                    <Icone nom="photo" /> Photos
                    {f.images.length ? <span className="compte-onglet">{f.images.length}</span> : null}
                  </h2>
                  <p>
                    {f.images.length
                      ? `La première est celle des listes de la vitrine.${modifie ? avecStudio
                        ? " Touchez une photo pour dire ce qu'on y voit, pour quelle couleur elle vaut, ou la passer au studio (l'objet détouré, sur le fond de votre vitrine)."
                        : " Touchez une photo pour dire ce qu'on y voit, ou pour quelle couleur elle vaut." : ""}`
                      : "Sans photo, la vitrine affiche « photo à venir » avec le nom du produit."}
                  </p>
                </div>
              </div>
              {f.images.length === 0 && !modifie ? (
                <div className="vide" style={{ padding: "1.75rem 1rem" }}>
                  <span className="vide-icone"><Icone nom="photo" taille={18} /></span>
                  <strong>Pas encore de photo</strong>
                  <p className="text-petit">Le propriétaire ou un administrateur peut en ajouter.</p>
                </div>
              ) : (
                <ul className={f.images.length ? "ph-grille" : "ph-grille ph-grille-vide"} role="list">
                  {f.images.map((img, i) => {
                    const dernier = i === f.images.length - 1;
                    const numero = `Photo ${i + 1} sur ${f.images.length}`;
                    return (
                      <li key={img.id} className="ph" id={`ph-${img.id}`}>
                        {modifie ? (
                          <button type="button" className="ph-image" popoverTarget={`ph-feuille-${img.id}`} aria-label={`${numero} : modifier`}>
                            <Image src={urlFichier(img.chemin)} alt={img.alt ?? ""} fill sizes="(min-width: 1024px) 180px, 45vw" />
                            {i === 0 ? <span className="ph-badge">Principale</span> : null}
                            {img.variante_id ? <span className="ph-var">{libelleDe.get(img.variante_id)}</span> : null}
                            <span className="ph-crayon" aria-hidden="true"><Icone nom="crayon" taille={14} /></span>
                          </button>
                        ) : (
                          <span className="ph-image">
                            <Image src={urlFichier(img.chemin)} alt={img.alt ?? ""} fill sizes="(min-width: 1024px) 180px, 45vw" />
                            {i === 0 ? <span className="ph-badge">Principale</span> : null}
                            {img.variante_id ? <span className="ph-var">{libelleDe.get(img.variante_id)}</span> : null}
                          </span>
                        )}
                        {modifie ? (
                          <>
                            <form action={actionPhotos} method="post" className="ph-barre">
                              <input type="hidden" name="action" value="deplacer" />
                              <input type="hidden" name="image_id" value={img.id} />
                              <button name="vers" value="avant" className="btn-icone" disabled={i === 0} aria-label={`${numero} : avancer d'un cran`}>
                                <Icone nom="gauche" />
                              </button>
                              <span className="ph-rang" aria-hidden="true">{i + 1}</span>
                              <button name="vers" value="apres" className="btn-icone" disabled={dernier} aria-label={`${numero} : reculer d'un cran`}>
                                <Icone nom="droite" />
                              </button>
                            </form>

                            <div popover="auto" id={`ph-feuille-${img.id}`} className="ph-feuille" role="dialog" aria-labelledby={`ph-titre-${img.id}`}>
                              <div className="ph-feuille-image">
                                <Image src={urlFichier(img.chemin)} alt="" fill sizes="(min-width: 700px) 320px, 90vw" />
                              </div>
                              <div className="ph-feuille-corps">
                                <div className="ph-feuille-tete">
                                  <h3 id={`ph-titre-${img.id}`}>{numero}{i === 0 ? " · principale" : ""}</h3>
                                  <button type="button" className="btn-icone" popoverTarget={`ph-feuille-${img.id}`} popoverTargetAction="hide" aria-label="Fermer">
                                    <Icone nom="croix" />
                                  </button>
                                </div>
                                <form action={actionPhotos} method="post" className="pile" style={{ gap: ".875rem" }}>
                                  <input type="hidden" name="action" value="modifier" />
                                  <input type="hidden" name="image_id" value={img.id} />
                                  <label className="champ">
                                    <span>Ce qu&apos;on voit <span className="discret">(facultatif)</span></span>
                                    <input className="entree" name="alt" defaultValue={img.alt ?? ""} maxLength={200} placeholder={`Ex. ${f.nom}, vue de face`} />
                                    <span className="aide">Lu à voix haute aux personnes aveugles, et lu par Google.</span>
                                  </label>
                                  {f.variantes.length > 1 ? (
                                    <label className="champ">
                                      <span>Montrée pour</span>
                                      <Liste className="entree" name="variante_id" defaultValue={img.variante_id ? (representant.get(img.variante_id) ?? img.variante_id) : ""}>
                                        <option value="">Tout le produit</option>
                                        {allures.map((g) => (
                                          <option key={g.id} value={g.id}>{g.libelle}</option>
                                        ))}
                                      </Liste>
                                      <span className="aide">Choisissez pour quelle couleur ou quelle version : elle s&apos;affiche quand le client la touche.</span>
                                    </label>
                                  ) : null}
                                  <div><button className="btn btn-primaire">Enregistrer</button></div>
                                </form>
                                {avecStudio && f.images.length < 12 ? (
                                  <form action={actionPhotos} method="post" className="ph-studio">
                                    <input type="hidden" name="action" value="studio" />
                                    <input type="hidden" name="image_id" value={img.id} />
                                    <button className="btn btn-second btn-bloc">
                                      <Icone nom="magie" taille={15} /> Passer au studio
                                    </button>
                                    <p className="aide">L&apos;objet est détouré et posé sur le fond de votre vitrine, au format des cartes. Une nouvelle photo s&apos;ajoute : celle-ci reste.</p>
                                  </form>
                                ) : null}
                                <div className="ph-feuille-pied">
                                  {i > 0 ? (
                                    <form action={actionPhotos} method="post">
                                      <input type="hidden" name="action" value="deplacer" />
                                      <input type="hidden" name="image_id" value={img.id} />
                                      <button name="vers" value="premiere" className="btn btn-second btn-petit">
                                        <Icone nom="etoile" taille={14} /> Mettre en premier
                                      </button>
                                    </form>
                                  ) : <span />}
                                  <form action={actionPhotos} method="post" data-confirmer="Retirer cette photo ? Elle ne reviendra pas : il faudrait la déposer de nouveau.">
                                    <input type="hidden" name="action" value="retirer" />
                                    <input type="hidden" name="image_id" value={img.id} />
                                    <button className="btn btn-fantome btn-petit ph-retirer">
                                      <Icone nom="corbeille" taille={14} /> Retirer la photo
                                    </button>
                                  </form>
                                </div>
                              </div>
                            </div>
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                  {modifie && f.images.length < 12 ? (
                    <li className={f.images.length ? "ph ph-ajout" : "ph-ajout ph-ajout-large"}>
                      <DepotPhotos action={actionPhotos} restantes={12 - f.images.length} large={f.images.length === 0} />
                    </li>
                  ) : null}
                </ul>
              )}
            </section>

            </>) },
            { cle: "prix", libelle: "Prix et stock", alerte: aFaire.filter((x) => !x.ok && x.onglet === "prix").length, contenu: (<>
            {/* ---------------- Combien on en a ---------------- */}
            {stocke && f.variantes.length ? (
              <StockFiche action={action} slug={slug} labels={labels} lieux={miens} plusieurs={lieux.length > 1} etageres={etageres} reception={reception}
                variantes={f.variantes.map((v) => ({ id: v.id, actif: v.actif, valeurs: f.axes.map((a) => v.options?.[a.cle] ?? "") }))} />
            ) : null}

            {/* ---------------- Chaque version : son prix, ses mouvements ---------------- */}
            <section className="carte" aria-labelledby="t-declinaisons">
              <div className="carte-tete">
                <div>
                  <h2 id="t-declinaisons" className="carte-titre-icone"><Icone nom="colis" /> {labels.length ? `Le prix et le reste, par ${labels.map((l) => l.toLowerCase()).join(" et par ")}` : "Le prix et le reste"}</h2>
                  <p>Le prix, l&apos;alerte, le code-barres. Une réception, une casse, un retour : « Mouvement de stock ». Tout est gardé au journal.</p>
                </div>
                {stocke && f.variantes.length > 1 ? (
                  <Link href={reception} className="btn btn-second btn-petit"><Icone nom="colis" taille={14} /> Recevoir un arrivage</Link>
                ) : null}
              </div>
              {/* Le taux de TVA : un par article, pour toutes ses déclinaisons. Les prix saisis dessous sont TTC. */}
              {modifie ? (
                <form action={action} method="post" className="fp-tva" id="tva">
                  <input type="hidden" name="action" value="tva" />
                  <label htmlFor="tva-taux">TVA de l&apos;article</label>
                  <Liste id="tva-taux" name="tva" className="entree" defaultValue={f.tva === null ? "" : String(f.tva)} aria-describedby="tva-aide">
                    <option value="">{sansTva}</option>
                    {TAUX_TVA.map((x) => <option key={x} value={x}>{libelleTva(x)}</option>)}
                  </Liste>
                  <button type="submit" className="btn btn-second btn-petit">Enregistrer</button>
                  <p id="tva-aide" className="aide">
                    {tva !== null ? "Vos prix de vente sont TTC : ce taux donne le hors taxe, la marge et la facture."
                      : horsTva ? <>Votre boutique ne s&apos;occupe pas de TVA : rien à choisir ici. Si cela change, indiquez-la <Link className="lien" href={lienReglages(slug, "tva")}>pour toute la boutique</Link>.</>
                      : achats.lisible ? <><b>Marge sur prix TTC : indiquez votre TVA.</b> Ici pour cet article, ou <Link className="lien" href={lienReglages(slug, "tva")}>pour toute la boutique</Link>.</>
                      : <>Vos prix de vente sont TTC. Le taux se choisit ici pour cet article, ou <Link className="lien" href={lienReglages(slug, "tva")}>pour toute la boutique</Link>.</>}
                  </p>
                </form>
              ) : tva !== null ? <p className="aide fp-tva-lecture">TVA {libelleTva(tva)}, comprise dans les prix.</p> : null}
              {operations.length > 0 ? (
                <p className="message mb-4">
                  <span>
                    En prix barrés : {operations.map((o, i) => (
                      <span key={o.id}>{i > 0 ? ", " : ""}« {o.nom} » (−{o.pourcentage}&nbsp;%{o.dernier_jour ? `, ${jusquA(o.dernier_jour, new Date())}` : ""})</span>
                    ))}. À la fin, chaque version retrouve son prix d&apos;avant ; un prix changé ici entre-temps reste tel qu&apos;il est saisi.{" "}
                    <Link href={`/gestion/${slug}/promotions/prix-barres`}>Voir les prix barrés</Link>
                  </span>
                </p>
              ) : null}
              {modifie && cadre && !cadre.prixBarres && f.variantes.some((v) => v.prix_barre) ? (
                /* Un prix barré saisi, que la vitrine ne montre pas (réglage
                   catalogue.afficher_prix_barres, coupé par défaut) : le client
                   ne voit que le nouveau prix. On le dit, avec l'interrupteur. */
                <div className="message message-attention mb-4 var-barres-masques" id="barres-masques">
                  <span>
                    La vitrine n&apos;affiche pas les prix barrés : le client voit le nouveau prix seul, sans l&apos;ancien.
                    {cleBarre ? ` ${barreFerme ? `Ils viennent avec la formule ${barreFerme} : demandez-la à SkanEcom.` : "SkanEcom ne les a pas ouverts à votre boutique : demandez-le dans Assistance."}` : reglePrix ? null : " Le propriétaire ou l'administrateur peut les afficher (Réglages → Fonctions de la vitrine)."}
                  </span>
                  {reglePrix && !cleBarre ? (
                    <form action={action} method="post">
                      <input type="hidden" name="action" value="afficher_prix_barres" />
                      <button className="btn btn-second btn-petit">Les afficher sur la vitrine</button>
                    </form>
                  ) : null}
                </div>
              ) : null}
              {modifie && f.variantes.length > 1 ? (
                /* Toutes les tailles au même prix : un geste au lieu d'un par ligne. */
                <details className="var-toutes" open={messages.toutes ? true : undefined}>
                  <summary className="btn btn-second btn-petit">
                    <Icone nom="etiquette" taille={14} /> Même prix pour les {versions(f.variantes.length)}
                  </summary>
                  <form action={action} method="post" className="var-prix" id="var-toutes">
                    <input type="hidden" name="action" value="prix_toutes" />
                    <div className="champ">
                      <label htmlFor="prix-toutes">Prix <span className="facultatif">TND</span></label>
                      <input id="prix-toutes" name="prix" inputMode="decimal" required placeholder={formateMontant(f.variantes[0].prix)} />
                    </div>
                    <div className="champ">
                      <label htmlFor="barre-toutes">Prix barré {cleBarre ?? <span className="facultatif">TND</span>}</label>
                      <input id="barre-toutes" name="prix_barre" readOnly={cleBarre !== null} inputMode="decimal" placeholder="—" aria-describedby="toutes-aide" />
                    </div>
                    <button type="submit" className="btn btn-primaire btn-petit">Appliquer aux {f.variantes.length}</button>
                    <p id="toutes-aide" className="legende var-toutes-aide">Prix barré vide : il est retiré partout. Le stock, l&apos;alerte, le minimum et la mise en vente ne bougent pas.</p>
                  </form>
                </details>
              ) : null}
              <ul className="var-liste" role="list">
                {f.variantes.map((v, i) => {
                  const etat = etatStock(v.stock, v.seuil, !f.publie);
                  return (
                    <li key={v.id} id={`var-${v.id}`} className="var" data-inactive={v.actif ? undefined : ""}>
                      <div className="var-tete">
                        <span className="var-nom">{v.libelle ?? "Taille ou modèle unique"}</span>
                        {/* Au téléphone, la référence et les états passent sous le nom : le stock reste à sa droite. */}
                        <span className="var-marques">
                          <span className="var-sku">{v.sku}</span>
                          {v.stock <= v.seuil || !f.publie ? <span className={etat.classe}>{etat.texte}</span> : null}
                          {v.minimum > 1 ? <span className="ui-etat" title="Quantité minimale d'une commande">Par {v.minimum} au moins</span> : null}
                          {operationDe.has(v.id) ? (
                            <span className="ui-etat ui-etat-violet" title={`Prix barrés : « ${operationDe.get(v.id)!.nom} »`}>−{operationDe.get(v.id)!.pourcentage}&nbsp;%</span>
                          ) : null}
                          {!v.actif ? <span className="ui-etat">Hors vente</span> : null}
                        </span>
                        {/* Le chiffre qu'on vient chercher ici : combien il en reste. */}
                        <span className="var-qte tabular-nums" data-etat={v.stock <= 0 ? "vide" : v.stock <= v.seuil ? "bas" : undefined}>
                          <b>{v.stock}</b> en stock
                        </span>
                      </div>
                      <div className="var-corps">
                        {modifie ? (
                          <form action={action} method="post" className="var-prix" data-garde-choix="">
                            <input type="hidden" name="action" value="variante" />
                            <input type="hidden" name="variante_id" value={v.id} />
                            <div className="champ">
                              <label htmlFor={`prix-${v.id}`}>Prix <span className="facultatif">TND{ttc}</span></label>
                              <input id={`prix-${v.id}`} name="prix" inputMode="decimal" required defaultValue={formateMontant(v.prix)}
                                     aria-describedby={tva !== null ? `ht-${v.id}` : undefined} />
                              {tva !== null ? <span id={`ht-${v.id}`} className="var-ht">{formateMontant(htDe(v.prix, tva)!)} HT</span> : null}
                            </div>
                            <div className="champ">
                              <label htmlFor={`barre-${v.id}`}>Prix barré {cleBarre ?? <span className="facultatif">TND</span>}</label>
                              <input id={`barre-${v.id}`} name="prix_barre" readOnly={cleBarre !== null} inputMode="decimal" defaultValue={v.prix_barre ? formateMontant(v.prix_barre) : ""} placeholder="—" />
                            </div>
                            <div className="champ var-seuil">
                              <label htmlFor={`seuil-${v.id}`} title="En dessous de ce stock, on vous prévient : « stock bas »">Alerte de stock sous</label>
                              <input id={`seuil-${v.id}`} name="seuil" type="number" min={0} max={10000} required defaultValue={v.seuil} />
                            </div>
                            <div className="champ var-seuil">
                              <label htmlFor={`min-${v.id}`} title="La plus petite quantité qu'un client peut commander (1 = à l'unité)">Min. par commande</label>
                              <input id={`min-${v.id}`} name="minimum" type="number" min={1} max={999} required defaultValue={v.minimum ?? 1}
                                     aria-describedby={`min-aide-${v.id}`} />
                              <span id={`min-aide-${v.id}`} className="sr-only">Quantité minimale par commande, 1 pour vendre à l&apos;unité</span>
                            </div>
                            {/* Le poids d'une pièce : le colis pèse la somme de ses articles (supplément au poids). */}
                            <div className="champ var-poids">
                              <label htmlFor={`poids-${v.id}`} title="Le poids d'une pièce emballée ; vide : inconnu, elle compte pour 0 dans le colis">Poids d&apos;une pièce</label>
                              <span className="var-poids-saisie">
                                <input id={`poids-${v.id}`} name="poids" inputMode="decimal" maxLength={12} placeholder="—" defaultValue={poidsChamp(v.poids).valeur} />
                                <Liste name="poids_unite" className="entree" aria-label="Unité du poids" defaultValue={poidsChamp(v.poids).unite}>
                                  <option value="kg">kg</option>
                                  <option value="g">g</option>
                                </Liste>
                              </span>
                            </div>
                            {achats.lisible ? (
                              <div className="champ var-achat">
                                <label htmlFor={`achat-${v.id}`} title={`Ce que la pièce vous coûte${horsTva ? "" : " hors taxe"} (moyenne des arrivages reçus) ; vide : inconnu`}>
                                  Prix d&apos;achat <span className="facultatif">TND{horsTva ? "" : " HT"}</span>
                                </label>
                                <input id={`achat-${v.id}`} name="prix_achat" inputMode="decimal" placeholder="—"
                                       defaultValue={couts[v.id] !== null && couts[v.id] !== undefined ? formateMontant(couts[v.id]!) : ""}
                                       aria-describedby={`marge-${v.id}`} />
                                <span id={`marge-${v.id}`} className={`var-marge${(marge(v).taux ?? 1) < 0 ? " var-marge-neg" : ""}`}
                                      title={horsTva ? "Ce qui reste du prix de vente, une fois l'achat payé" : marge(v).surTtc ? "Calculée sur le prix TTC : indiquez la TVA de l'article" : "Calculée hors taxe"}>
                                  marge {libelleTaux(marge(v).taux)}{marge(v).surTtc && marge(v).taux !== null && !horsTva ? " sur TTC" : ""}
                                </span>
                              </div>
                            ) : null}
                            {avecPrixPro ? (
                              <div className="champ var-pro">
                                <label htmlFor={`pro-${v.id}`} title="Le prix des comptes professionnels validés ; vide : ils paient le prix public">
                                  Prix pro <span className="facultatif">TND{ttc}</span>
                                </label>
                                <input id={`pro-${v.id}`} name="prix_pro" inputMode="decimal" defaultValue={v.prix_pro ? formateMontant(v.prix_pro) : ""} placeholder="—" />
                                {tva !== null && v.prix_pro ? <span className="var-ht">{formateMontant(htDe(v.prix_pro, tva)!)} HT</span> : null}
                              </div>
                            ) : null}
                            <ChampCodeBarres id={`code-${v.id}`} defaut={codeDe.get(v.id) ?? ""} />
                            <div className="var-fin">
                              <label className="opt var-actif">
                                <input type="checkbox" name="actif" value="1" defaultChecked={v.actif} /> En vente
                              </label>
                              <button type="submit" className="btn btn-second btn-petit">Enregistrer</button>
                            </div>
                          </form>
                        ) : (
                          <dl className="var-lecture">
                            <div><dt>Prix</dt><dd><Prix millimes={v.prix} /></dd></div>
                            {v.prix_barre ? <div><dt>Prix barré</dt><dd><Prix millimes={v.prix_barre} /></dd></div> : null}
                            {v.minimum > 1 ? <div><dt>Min. par commande</dt><dd>{v.minimum} pièces</dd></div> : null}
                            {v.poids !== null ? <div><dt>Poids d&apos;une pièce</dt><dd>{poidsChamp(v.poids).valeur} {poidsChamp(v.poids).unite}</dd></div> : null}
                            {avecPrixPro && v.prix_pro ? <div><dt>Prix pro</dt><dd><Prix millimes={v.prix_pro} /></dd></div> : null}
                          </dl>
                        )}
                        {lieux.length > 1 || stocke || modifie ? (
                        <div className="var-stockage">
                        {lieux.length > 1 ? (
                          <div className="var-ou">
                            <ul className="var-lieux" role="list" aria-label="Où sont ses pièces">
                              {lieux.map((l) => (
                                <li key={l.id} title={l.recoit_les_arrivages ? "Les arrivages entrent ici" : l.sert_les_commandes ? "Les commandes partent d'abord d'ici" : undefined}>
                                  {l.nom} <b className="tabular-nums">{parLieu[v.id]?.[l.id] ?? 0}</b>
                                </li>
                              ))}
                            </ul>
                            {/* D'où viennent ces lieux, et où on les change : l'écran des lieux. */}
                            <a className="var-lieux-lien" href={`/gestion/${slug}/stock/lieux`}>{modifie ? "Gérer les lieux" : "Voir les lieux"}</a>
                          </div>
                        ) : null}
                        <div className="var-gestes">
                        {stocke ? (<>
                          {/* Le mouvement de stock, plié : on l'ouvre pour une réception, un
                              inventaire, une casse. Resté ouvert après une erreur. */}
                          <details className="var-pli" open={messages.stock === v.id ? true : undefined}>
                            <summary className="btn btn-second btn-petit var-pli-bouton">
                              <Icone nom="colis" taille={14} /> Mouvement de stock
                            </summary>
                          <form action={action} method="post" className="var-stock" data-geste="">
                            <input type="hidden" name="action" value="stock" />
                            <input type="hidden" name="variante_id" value={v.id} />
                            <fieldset className="segments">
                              <legend>Mouvement de stock</legend>
                              {MODES_STOCK.map((m, i) => (
                                <label key={m.cle} title={m.aide}>
                                  <input type="radio" name="mode" value={m.cle} defaultChecked={i === 0} /> {m.libelle}
                                </label>
                              ))}
                            </fieldset>
                            {/* « Autre… » : le mouvement se choisit ; il porte son nom au journal. */}
                            <div className="champ var-autre">
                              <label htmlFor={`motif-${v.id}`} className="sr-only">Quel mouvement</label>
                              <Liste id={`motif-${v.id}`} name="motif" defaultValue="retour_client">
                                {AUTRES_MOUVEMENTS.map((m) => <option key={m.cle} value={m.cle}>{m.sens} {m.libelle}</option>)}
                              </Liste>
                            </div>
                            {lieux.length > 0 ? (
                              <div className="champ var-lieu">
                                <label htmlFor={`lieu-${v.id}`}>Lieu</label>
                                <Liste id={`lieu-${v.id}`} name="lieu" defaultValue={lieuArrivages} title="Le lieu où se fait le mouvement">
                                  {miens.map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
                                </Liste>
                              </div>
                            ) : null}
                            <div className="champ var-nombre">
                              <label htmlFor={`qte-${v.id}`}>Quantité</label>
                              {/* Ouvert pour elle (« Réceptionner un arrivage » du réassort, ou après une
                                  erreur) : le focus y est, on tape le nombre reçu. */}
                              <input id={`qte-${v.id}`} name="quantite" type="number" inputMode="numeric" min={0} max={100000} required placeholder="0"
                                     autoFocus={messages.stock === v.id} />
                            </div>
                            <div className="champ var-note">
                              <label htmlFor={`note-${v.id}`}>Commentaire <span className="facultatif">(facultatif)</span></label>
                              <input id={`note-${v.id}`} name="commentaire" maxLength={300} placeholder="Fournisseur, bon de livraison…" />
                            </div>
                            <button type="submit" className="btn btn-primaire btn-petit">Valider</button>
                          </form>
                          </details>
                          {/* D'un lieu à l'autre : le stock à vendre ne bouge pas. */}
                          {lieux.length > 1 ? (
                            <details className="var-pli" open={messages.transfert === v.id ? true : undefined}>
                              <summary className="btn btn-second btn-petit var-pli-bouton">
                                <Icone nom="echange" taille={14} /> Transférer
                              </summary>
                              <form action={action} method="post" className="var-transfert" data-geste="">
                                <input type="hidden" name="action" value="transferer" />
                                <input type="hidden" name="variante_id" value={v.id} />
                                <label className="champ">
                                  <span>De</span>
                                  <Liste name="de" defaultValue={miens.find((l) => (parLieu[v.id]?.[l.id] ?? 0) > 0)?.id ?? miens[0].id}>
                                    {miens.map((l) => <option key={l.id} value={l.id}>{l.nom} ({parLieu[v.id]?.[l.id] ?? 0})</option>)}
                                  </Liste>
                                </label>
                                <label className="champ">
                                  <span>Vers</span>
                                  <Liste name="vers" defaultValue={lieux.find((l) => l.id !== (miens.find((x) => (parLieu[v.id]?.[x.id] ?? 0) > 0)?.id ?? miens[0].id))?.id}>
                                    {/* Qui n'envoie que de chez lui ne s'y envoie pas de pièces. */}
                                    {lieux.filter((l) => miens.length > 1 || l.id !== miens[0].id).map((l) => <option key={l.id} value={l.id}>{l.nom}</option>)}
                                  </Liste>
                                </label>
                                <label className="champ var-nombre">
                                  <span>Pièces</span>
                                  <input name="quantite" type="number" inputMode="numeric" min={1} max={100000} required placeholder="0" autoFocus={messages.transfert === v.id} />
                                </label>
                                <label className="champ var-note">
                                  <span>Note <span className="facultatif">(facultatif)</span></span>
                                  <input name="commentaire" maxLength={300} placeholder="Réassort du magasin…" />
                                </label>
                                <button type="submit" className="btn btn-primaire btn-petit">Transférer</button>
                              </form>
                            </details>
                          ) : null}
                        </>) : null}
                        {/* Une faute dans une taille, une référence fausse : elle se corrige sans perdre son stock ni ses ventes. */}
                        {modifie ? (
                          <details className="var-pli-corriger" open={messages.corriger === v.id ? true : undefined}>
                            <summary className="btn btn-second btn-petit var-pli-bouton"><Icone nom="crayon" taille={14} /> Corriger</summary>
                            <form action={action} method="post" className="var-corriger">
                              <input type="hidden" name="action" value="corriger-declinaison" />
                              <input type="hidden" name="variante_id" value={v.id} />
                              {f.axes.map((a) => (
                                <label key={a.cle} className="champ">
                                  <span>{a.label}</span>
                                  <input name={`axe.${a.cle}`} required maxLength={60} defaultValue={v.options?.[a.cle] ?? ""} />
                                </label>
                              ))}
                              <label className="champ">
                                <span>Référence</span>
                                <input name="sku" required maxLength={60} defaultValue={v.sku} autoCapitalize="characters" spellCheck={false} />
                              </label>
                              <button type="submit" className="btn btn-primaire btn-petit">Enregistrer</button>
                            </form>
                          </details>
                        ) : null}
                        {/* L'ordre de la vitrine : monter, descendre. */}
                        {modifie && f.variantes.length > 1 ? (
                          <span className="var-ordre">
                            <form action={action} method="post">
                              <input type="hidden" name="action" value="deplacer-declinaison" />
                              <input type="hidden" name="variante_id" value={v.id} />
                              <input type="hidden" name="sens" value="haut" />
                              <button type="submit" className="btn btn-second btn-petit btn-icone-seul" disabled={i === 0} aria-label={`Monter ${v.libelle ?? v.sku}`} title="Monter"><Icone nom="haut" taille={14} /></button>
                            </form>
                            <form action={action} method="post">
                              <input type="hidden" name="action" value="deplacer-declinaison" />
                              <input type="hidden" name="variante_id" value={v.id} />
                              <input type="hidden" name="sens" value="bas" />
                              <button type="submit" className="btn btn-second btn-petit btn-icone-seul" disabled={i === f.variantes.length - 1} aria-label={`Descendre ${v.libelle ?? v.sku}`} title="Descendre"><Icone nom="bas" taille={14} /></button>
                            </form>
                          </span>
                        ) : null}
                        {/* Une taille créée par erreur : elle se retire (jamais la dernière — on supprime alors le produit). */}
                        {modifie && f.variantes.length > 1 ? (
                          <span className="var-supprimer">
                            <Confirmation
                              id={`supprimer-var-${v.id}`}
                              declencheur={<><Icone nom="corbeille" taille={14} /> Supprimer</>}
                              classeDeclencheur="btn btn-second btn-petit"
                              titre={`Supprimer « ${v.libelle ?? v.sku} » ?`}
                              texte={<>
                                Cette version quitte l&apos;article pour de bon{v.stock > 0 ? <>, avec <b>{v.stock === 1 ? "sa pièce" : `ses ${v.stock} pièces`} en stock</b></> : null} et son code-barres.
                                Les commandes déjà passées la gardent. Pour seulement ne plus la vendre, décochez « En vente ».
                              </>}
                              action={action}
                              champs={{ action: "supprimer-declinaison", variante_id: v.id }}
                              bouton="Oui, la supprimer"
                            />
                          </span>
                        ) : null}
                        </div>
                        </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {/* Plusieurs déclinaisons modifiées : un seul « Enregistrer » pour toutes. */}
              {modifie && f.variantes.length > 1 ? <EnregistrerDeclinaisons action={action} /> : null}
              {/* Les noms : un axe et ses valeurs se renomment partout d'un coup (« Noir » → « Noir mat »). */}
              {modifie && f.axes.length ? (
                <details className="var-noms" id="t-noms">
                  <summary className="btn btn-lien btn-petit"><Icone nom="crayon" taille={14} /> Renommer {f.axes.map((a) => `« ${a.label} »`).join(" ou ")}</summary>
                  {f.axes.map((a) => (
                    <form key={a.cle} action={action} method="post" className="formulaire var-noms-axe">
                      <input type="hidden" name="action" value="renommer-axe" />
                      <input type="hidden" name="cle" value={a.cle} />
                      <label className="champ">
                        <span>Le nom</span>
                        <input name="label" required maxLength={40} defaultValue={a.label} />
                      </label>
                      <fieldset className="var-noms-valeurs">
                        <legend>Ses valeurs <span className="facultatif">(changées partout sur l&apos;article)</span></legend>
                        {a.valeurs.map((val) => (
                          <input key={val} name={`val.${val}`} required maxLength={60} defaultValue={val} aria-label={`Nouveau nom de « ${val} »`} />
                        ))}
                      </fieldset>
                      <button type="submit" className="btn btn-second btn-petit">Renommer</button>
                    </form>
                  ))}
                </details>
              ) : null}
            </section>

            {/* ---------------- Les prix par quantité ---------------- */}
            <section className="carte" aria-labelledby="t-paliers" id="paliers">
              <div className="carte-tete">
                <div>
                  <h2 id="t-paliers" className="carte-titre-icone"><Icone nom="etiquette" /> Prix par quantité</h2>
                  <p>« 2 pour 99 » : le prix total de plusieurs pièces. La fiche et la page de vente les proposent ; la commande les applique d&apos;elle-même. Trois au plus.</p>
                </div>
              </div>
              {reglePrix ? (
                <details className="fp-pli" data-reste-ouvert open={paliers.length > 0 ? true : undefined}>
                <summary className="btn btn-second btn-petit">{paliers.length ? "Les prix par quantité" : "Poser des prix par quantité"}</summary>
                <form action={action} method="post" className="formulaire">
                  <input type="hidden" name="action" value="paliers" />
                  <ul className="pq-lignes" role="list">
                    {[0, 1, 2].map((i) => {
                      const p = paliers[i];
                      return (
                        <li key={i} className="pq-ligne">
                          <div className="champ">
                            <label htmlFor={`pq-q-${i}`}>Pièces</label>
                            <input id={`pq-q-${i}`} name={`palier.${i}.quantite`} type="number" min={2} max={50} inputMode="numeric"
                                   defaultValue={p?.quantite ?? ""} placeholder={String(i + 2)} />
                          </div>
                          <div className="champ">
                            <label htmlFor={`pq-p-${i}`}>Prix total <span className="facultatif">TND</span></label>
                            <input id={`pq-p-${i}`} name={`palier.${i}.prix`} inputMode="decimal"
                                   defaultValue={p ? formateMontant(p.prixMillimes) : ""} placeholder="—" />
                          </div>
                          <p className="aide pq-unite">{p ? `soit ${formateMontant(Math.round(p.prixMillimes / p.quantite))} TND l'unité` : ""}</p>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="carte-pied">
                    <span className="aide">Une ligne vide ne compte pas ; tout vider retire les prix par quantité.</span>
                    <button type="submit" className="btn btn-second">Enregistrer les prix par quantité</button>
                  </div>
                </form>
                </details>
              ) : paliers.length ? (
                <ul className="pq-lecture" role="list">
                  {paliers.map((p) => <li key={p.quantite}>{p.quantite} pièces : <Prix millimes={p.prixMillimes} /></li>)}
                </ul>
              ) : (
                <p className="aide">Aucun prix par quantité.</p>
              )}
            </section>

            {/* ---------------- L'historique des prix ---------------- */}
            <details className="carte carte-pli fp-histo" id="historique-prix">
              <summary>
                <h2 className="carte-titre-icone"><Icone nom="horloge" /> Historique des prix</h2>
                <span className="discret">{historiquePrix.length ? `${historiquePrix.length}${historiquePrix.length === 30 ? "+" : ""} changement${historiquePrix.length > 1 ? "s" : ""}` : "aucun changement"}</span>
              </summary>
              {historiquePrix.length ? (
                <ul className="fp-histo-liste" role="list">
                  {historiquePrix.map((h, i) => (
                    <li key={i}>
                      <span className="fp-histo-quand discret">{quand(h.created_at, maintenant)}</span>
                      <span className="fp-histo-quoi">
                        {f.variantes.length > 1 ? <span className="fp-histo-var">{libelleDe.get(h.variante_id)}</span> : null}
                        {h.prix_avant !== h.prix_apres ? (
                          <span className="tabular-nums">
                            {h.prix_avant !== null ? <><s className="discret"><Prix millimes={h.prix_avant} /></s> → </> : null}<b><Prix millimes={h.prix_apres} /></b>
                          </span>
                        ) : null}
                        {h.barre_avant !== h.barre_apres ? (
                          <span className="discret">prix barré : {h.barre_apres !== null ? <Prix millimes={h.barre_apres} /> : "retiré"}</span>
                        ) : null}
                        {h.motif ? <span className="discret">{h.motif}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : <p className="aide">Le premier changement de prix s&apos;inscrira ici, avec sa date.</p>}
            </details>

            {/* ---------------- L'historique des prix d'achat, à la direction ---------------- */}
            {historiqueCouts.length ? (
              <details className="carte carte-pli fp-histo" id="historique-achat">
                <summary>
                  <h2 className="carte-titre-icone"><Icone nom="horloge" /> Historique des prix d&apos;achat</h2>
                  <span className="discret">{`${historiqueCouts.length}${historiqueCouts.length === 30 ? "+" : ""} ligne${historiqueCouts.length > 1 ? "s" : ""}`}</span>
                </summary>
                <ul className="fp-histo-liste" role="list">
                  {historiqueCouts.map((h, i) => (
                    <li key={i}>
                      <span className="fp-histo-quand discret">{quand(h.le, maintenant)}</span>
                      <span className="fp-histo-quoi">
                        {f.variantes.length > 1 ? <span className="fp-histo-var">{libelleDe.get(h.variante_id)}</span> : null}
                        <span className="tabular-nums">
                          {h.avant !== null ? <><s className="discret"><Prix millimes={h.avant} /></s> → </> : null}<b>{h.apres !== null ? <Prix millimes={h.apres} /> : "retiré"}</b>
                        </span>
                        <span className="discret">{origineCout(h)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            {/* ---------------- Une ou plusieurs déclinaisons de plus ----------------
                 Le parcours le plus simple, pré-proposé selon le cas (Skander, 04/12) : on touche
                 ce qui s'ajoute dans la bibliothèque de la boutique (components/console/AjoutDeclinaisons). */}
            {modifie ? (
              <details className="carte carte-pli" aria-labelledby="t-ajouter" open={messages.erreur && messages.ajouter ? true : undefined}>
                <summary className="carte-pli-tete">
                  <span id="t-ajouter" className="carte-titre-icone"><Icone nom="plus" /> Ajouter {labels.length ? `d'autres ${titreVersions(labels).toLowerCase()}` : "des tailles, des couleurs"}</span>
                  <span className="aide">
                    {f.axes.length
                      ? "Touchez ce qui s'ajoute, c'est créé."
                      : "Une autre couleur, une autre taille du même article, sur la même fiche."}
                  </span>
                </summary>
                <AjoutDeclinaisons
                  // Les valeurs dans l'ordre du produit (celui de ses déclinaisons), pas l'alphabet.
                  axes={f.axes.map((a) => ({ ...a, valeurs: [...new Set([...f.variantes.map((v) => v.options?.[a.cle]).filter((x): x is string => Boolean(x)), ...a.valeurs])] }))}
                  existantes={f.variantes.map((v) => v.options ?? {})}
                  propositions={propositions}
                  indices={{
                    nom: f.nom,
                    caracteristiques: Object.fromEntries(lignesTechniques.filter((l) => l.valeur).map((l) => [l.label, valeurSaisie(l) + (l.unite ? ` ${l.unite}` : "")])),
                    reference: f.variantes.length === 1 ? f.variantes[0].sku : null,
                  }}
                  prix={prixMin !== null ? formateMontant(prixMin) : ""}
                  action={action}
                />
              </details>
            ) : null}

            </>) },
            { cle: "technique", libelle: "Fiche technique", alerte: aFaire.filter((x) => !x.ok && x.onglet === "technique").length, contenu: (<>
            {/* ---------------- La fiche technique ---------------- */}
            <section className="carte" aria-labelledby="t-technique">
              <div className="carte-tete">
                <div>
                  <h2 id="t-technique" className="carte-titre-icone"><Icone nom="modules" /> Fiche technique</h2>
                  <p>Les caractéristiques de son rayon : la vitrine les montre en tableau, et filtre sur celles qui sont filtrables.</p>
                </div>
                {modifie ? (
                  <Link href={`/gestion/${slug}/produits/caracteristiques`} className="btn btn-second btn-petit">Définir les caractéristiques</Link>
                ) : null}
              </div>
              {lignesTechniques.length === 0 ? (
                <p className="discret">
                  {modifie
                    ? "Aucune caractéristique pour son rayon : définissez-les (puissance, tension, dimensions…) pour qu'elles apparaissent ici."
                    : "Aucune caractéristique pour son rayon."}
                </p>
              ) : (
                <form action={action} method="post" className="formulaire">
                  <input type="hidden" name="action" value="technique" />
                  <input type="hidden" name="version" value={f.version} />
                  <fieldset disabled={!modifie} className="formulaire" style={{ border: 0, padding: 0, margin: 0 }}>
                    <div className="deux-colonnes">
                      {lignesTechniques.map((l) => (
                        <div key={l.cle} className="champ">
                          <label htmlFor={`car-${l.cle}`}>{l.label}</label>
                          <span className="ft-unite" style={{ "--ft-unite": `${(l.unite ?? "").length}ch` } as React.CSSProperties}>
                            <input id={`car-${l.cle}`} name={`car.${l.cle}`} maxLength={80} defaultValue={valeurSaisie(l)}
                              inputMode={l.type === "nombre" ? "decimal" : undefined} placeholder={l.type === "nombre" ? "—" : ""} />
                            {l.unite ? <span aria-hidden="true">{l.unite}</span> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  </fieldset>
                  {modifie ? (
                    <div className="carte-pied">
                      <span className="aide">Une case vide retire la caractéristique du produit.</span>
                      <button type="submit" className="btn btn-primaire">Enregistrer les caractéristiques</button>
                    </div>
                  ) : null}
                </form>
              )}
            </section>

            </>) },
            { cle: "historique", libelle: "Historique", contenu: (<>
            {/* ---------------- Les mouvements ---------------- */}
            <section className="carte" aria-labelledby="t-mouvements">
              <div className="carte-tete">
                <div>
                  <h2 id="t-mouvements" className="carte-titre-icone"><Icone nom="journal" /> Mouvements de stock</h2>
                  <p>Les plus récents d&apos;abord, tout l&apos;article confondu.</p>
                </div>
              </div>
              {f.mouvements.length === 0 ? (
                <p className="discret">Aucun mouvement pour le moment.</p>
              ) : (
                <ol className="mvt-liste">
                  {f.mouvements.slice(0, MOUVEMENTS_VUS).map((m, i) => (
                    <li key={`${m.le}-${i}`} className="mvt">
                      <span className={`mvt-delta ${m.delta > 0 ? "mvt-plus" : "mvt-moins"}`}>{m.delta > 0 ? `+${m.delta}` : `−${-m.delta}`}</span>
                      <span className="mvt-texte">
                        <span>
                          <span className="font-medium">{LIBELLES_MOTIF[m.motif] ?? m.motif}</span>
                          {m.commande ? <> · <Link className="lien" href={`/gestion/${slug}/commandes/${m.commande}`}>{m.commande}</Link></> : null}
                        </span>
                        {/* (le commentaire d'une commande répète son numéro, celui d'une réception sans note répète « Réception ») */}
                        {m.commentaire && m.commentaire !== (LIBELLES_MOTIF[m.motif] ?? m.motif) && !(m.commande && m.commentaire.startsWith(`Commande ${m.commande}`)) ? (
                          <span className="mvt-note-texte">{m.commentaire}</span>
                        ) : null}
                        <span className="mvt-meta">
                          {[m.libelle ?? m.sku, `reste ${m.stock_apres}`, nomDe(m.auteur) ?? (m.commande ? "boutique en ligne" : null), quand(m.le, maintenant)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {f.mouvements.length > MOUVEMENTS_VUS ? (
                <details className="mvt-plus-anciens">
                  <summary className="btn btn-second btn-petit">Les {f.mouvements.length - MOUVEMENTS_VUS} mouvements d&apos;avant</summary>
                  <ol className="mvt-liste" start={MOUVEMENTS_VUS + 1}>
                    {f.mouvements.slice(MOUVEMENTS_VUS).map((m, i) => (
                    <li key={`${m.le}-${i}`} className="mvt">
                      <span className={`mvt-delta ${m.delta > 0 ? "mvt-plus" : "mvt-moins"}`}>{m.delta > 0 ? `+${m.delta}` : `−${-m.delta}`}</span>
                      <span className="mvt-texte">
                        <span>
                          <span className="font-medium">{LIBELLES_MOTIF[m.motif] ?? m.motif}</span>
                          {m.commande ? <> · <Link className="lien" href={`/gestion/${slug}/commandes/${m.commande}`}>{m.commande}</Link></> : null}
                        </span>
                        {/* (le commentaire d'une commande répète son numéro, celui d'une réception sans note répète « Réception ») */}
                        {m.commentaire && m.commentaire !== (LIBELLES_MOTIF[m.motif] ?? m.motif) && !(m.commande && m.commentaire.startsWith(`Commande ${m.commande}`)) ? (
                          <span className="mvt-note-texte">{m.commentaire}</span>
                        ) : null}
                        <span className="mvt-meta">
                          {[m.libelle ?? m.sku, `reste ${m.stock_apres}`, nomDe(m.auteur) ?? (m.commande ? "boutique en ligne" : null), quand(m.le, maintenant)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </li>
                    ))}
                  </ol>
                </details>
              ) : null}
            </section>
            </>) },
          ]}
        />
      </div>
    </>
  );
}
