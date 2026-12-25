import { FavorisActifs } from "@/components/FavorisActifs";
import { AjoutCarteActif } from "@/components/AjoutCarte";
import { MesureAudience } from "@/components/MesureAudience";
import { PixelsPub } from "@/components/PixelsPub";
import { scriptPixels } from "@/lib/pixels";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "../../globals.css";
import { chargeCadre } from "@/lib/boutique";
import { attributsDuStyle, cheminDePartage, feuilleDuTheme } from "@/lib/theme";
import { RubanDemonstration } from "@/components/RubanDemonstration";
import { imageDePartage } from "@/lib/partage";
import { urlFichier } from "@/lib/photos";
import { directionDe, localeOgDe, t } from "@/lib/i18n";
import { Entete } from "@/components/Entete";
import { AvisFermee, EnteteFermee, PiedFerme } from "@/components/VitrineFermee";
import { contactSkanEcom } from "@/lib/console/joindre";
import { Pied } from "@/components/Pied";
import { BoutonWhatsApp } from "@/components/BoutonWhatsApp";
import { BarreComparaison, ComparaisonActive } from "@/components/Comparaison";
import { CommandeRetrouvee } from "@/components/CommandeRetrouvee";
import { FournisseurCommande } from "@/components/CommandeEnLigne";
import { BarreOnglets } from "@/components/BarreOnglets";
import { Apparitions } from "@/components/Apparitions";
import { TransitionsVue } from "@/components/TransitionsVue";
import { AncresDouces } from "@/components/AncresDouces";
import { Suspense } from "react";
import { ProgressionNavigation } from "@/components/console/Retours";
import { MessagesChamps } from "@/components/console/MessagesChamps";
import { ApercuApparence } from "@/components/ApercuApparence";
import { cleSiteTurnstile } from "@/lib/turnstile";
import { descriptionBoutique, indexable, titreBoutique, validations } from "@/lib/seo";
import { fermeBientot } from "@/lib/boutique-fermee";

/* ============================================================================
   LE LAYOUT RACINE D'UNE BOUTIQUE

   La façade (src/proxy.ts) a trouvé la boutique à partir du domaine et
   réécrit l'adresse vers /_b/<boutique>/… : ce layout est donc la racine de
   toute page de boutique. Il pose sur <html> la langue et le sens d'écriture
   de la boutique, écrit la balise <style> de son thème (lib/theme.ts) :
   couleurs, polices, rayons, logo — et pose l'en-tête et le pied, communs à
   toutes les pages. Une boutique inconnue ou inactive donne 404 ; suspendue,
   fermée ou en pause, les pages de ses clients restent, sous un en-tête qui ne
   mène à aucun achat (components/VitrineFermee.tsx).

   `data-gabarit` sur <html> choisit la feuille du gabarit (editorial.css ou
   technique.css) ; l'en-tête, le pied et les pages choisissent leurs
   composants d'après le même code. Le style réglé à l'écran « Apparence »
   (`data-coins`, `data-boutons`…) est lu par app/apparence.css ; dans le
   cadre d'aperçu du backoffice, ApercuApparence le remplace en direct.

   Polices : servies par l'application (app/polices.css, @fontsource),
   jamais par Google ; chaque famille ne se charge que si le thème l'emploie.
   ========================================================================== */

type Props = { children: React.ReactNode; params: Promise<{ boutique: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre) return {};
  const { boutique: b, theme } = cadre;
  const titre = titreBoutique(cadre);
  const description = descriptionBoutique(cadre);

  return {
    metadataBase: b.hote_principal ? new URL(`https://${b.hote_principal}`) : undefined,
    title: { default: titre, template: t.seo.gabaritTitre(b.nom) },
    description,
    applicationName: b.nom,
    icons: theme.favicon ? { icon: urlFichier(theme.favicon), apple: urlFichier(theme.favicon) } : undefined,
    // Sur l'écran d'accueil du téléphone (réglage vitrine.installable) : le manifeste, et pour Safari le plein écran.
    ...(cadre.installable && theme.favicon
      ? { manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: b.nom, statusBarStyle: "default" as const } }
      : {}),
    openGraph: {
      type: "website", siteName: b.nom, locale: localeOgDe(b.langue_defaut), title: titre, description,
      // Un lien de la boutique partagé sur WhatsApp montre sa photo d'ouverture.
      ...(cheminDePartage(theme) ? { images: [{ ...(imageDePartage(cheminDePartage(theme)!)), alt: b.nom }] } : {}),
    },
    robots: indexable(cadre) && !cadre.fermee ? { index: true, follow: true } : { index: false, follow: false },
    // La propriété de la boutique, prouvée à Google et à Bing (Réglages → Référencement).
    ...(validations(cadre) ? { verification: validations(cadre) } : {}),
  };
}

export default async function RacineBoutique({ children, params }: Props) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre) notFound();

  const langue = cadre.boutique.langue_defaut;
  // La structure Commerce : la comparaison, la barre d'onglets du téléphone.
  const commerce = cadre.theme.structure === "commerce";
  const skanecom = cadre.fermee?.fraude ? await contactSkanEcom() : null;
  const bientot = cadre.fermee ? null : fermeBientot(cadre.boutique.nom, cadre.fermeLe);
  return (
    <html
      lang={langue}
      dir={directionDe(langue)}
      data-boutique={cadre.boutique.slug}
      data-pro={cadre.comptesPro ? cadre.boutique.id : undefined}
      data-gabarit={cadre.theme.code}
      data-structure={cadre.theme.structure}
      data-monogramme={cadre.theme.monogramme ? "" : undefined}
      data-marque-carte={cadre.marqueCarte ? "" : undefined}
      {...attributsDuStyle(cadre.theme.style)}
      className="h-full"
    >
      <head>
        <style dangerouslySetInnerHTML={{ __html: feuilleDuTheme(cadre.theme, urlFichier) }} />
        {/* L'anti-robots (lib/turnstile-navigateur.ts) : sa clé publique, quand la plateforme a ses clés. */}
        {cleSiteTurnstile() ? <meta name="skanecom-turnstile" content={cleSiteTurnstile() ?? ""} /> : null}
        {/* Les pixels publicitaires, d'emblée si ce navigateur les a acceptés (lib/pixels.ts). */}
        {cadre.pixels && !cadre.apercu ? <script dangerouslySetInnerHTML={{ __html: scriptPixels(cadre.boutique.slug, cadre.pixels) }} /> : null}
      </head>
      <body className="min-h-full flex flex-col bg-fond text-encre">
        <a className="saut-contenu" href="#principal">
          {t.commun.sauterAuContenu}
        </a>
        {/* Le bandeau des pixels, fixé en bas de l'écran mais premier au clavier : on y répond sans traverser la page. */}
        {cadre.pixels && !cadre.apercu ? <PixelsPub boutique={cadre.boutique.slug} nom={cadre.boutique.nom} pixels={cadre.pixels} /> : null}
        {/* Une boutique de démonstration le dit, et propose la même au commerçant qui la visite. */}
        {cadre.demonstration ? <RubanDemonstration /> : null}
        {/* Elle ferme dans la semaine et le dit à ses clients : la date, tant qu'ils peuvent encore commander (console N128). */}
        {bientot ? <p className="ruban-fermeture"><b>{bientot}</b> <span>{cadre.siteVitrine ? t.fermee.bientot.siteVitrine : t.fermee.bientot.vitrine}</span></p> : null}
        {/* L'aperçu d'un brouillon d'apparence, ouvert hors du backoffice (un téléphone) : il le dit, et s'en sort. */}
        {cadre.apercu ? (
          <p className="bandeau-apercu" role="status">
            <span>{t.apercu.bandeau}</span>
            <a href="/?apercu=fin">{t.apercu.quitter}</a>
          </p>
        ) : null}
        {/* La commande partie dont la réponse s'est perdue : retrouvée au retour, sur toutes les pages, même si elle a fermé depuis. */}
        {cadre.siteVitrine || cadre.apercu ? null : <CommandeRetrouvee boutique={cadre.boutique.slug} />}
        {cadre.fermee ? (
          <FournisseurCommande ouverte={false}>
            <EnteteFermee cadre={cadre} />
            <AvisFermee cadre={cadre} skanecom={skanecom} />
            {children}
            <PiedFerme />
          </FournisseurCommande>
        ) : (
        <FournisseurCommande ouverte={!cadre.siteVitrine}>
        <FavorisActifs actif={cadre.favoris}>
        <AjoutCarteActif actif={cadre.ajoutCarte}>
          <ComparaisonActive actif={commerce}>
            <Entete cadre={cadre} />
            {children}
            <Pied cadre={cadre} />
            {commerce ? <BarreComparaison /> : null}
          </ComparaisonActive>
          {commerce ? (
            <BarreOnglets favoris={cadre.favoris} compte={cadre.reglages["compte.obligatoire"] !== false && !cadre.siteVitrine} panier={!cadre.siteVitrine} />
          ) : null}
        </AjoutCarteActif>
        </FavorisActifs>
        </FournisseurCommande>
        )}
        {cadre.whatsappFlottant && cadre.whatsapp && !cadre.fermee ? <BoutonWhatsApp numero={cadre.whatsapp} nom={cadre.boutique.nom} /> : null}
        {/* Un champ que le navigateur refuse dit pourquoi, en français, sous le champ (revue de Luna, R1) :
            « Please fill out this field » paraissait sur un téléphone réglé en anglais. */}
        <MessagesChamps />
        {cadre.statistiques && !cadre.apercu && !cadre.fermee ? <MesureAudience /> : null}
        <Apparitions />
        <TransitionsVue />
        <AncresDouces />
        <ApercuApparence code={cadre.theme.code} structure={cadre.theme.structure} />
        <Suspense fallback={null}>
          <ProgressionNavigation />
        </Suspense>
      </body>
    </html>
  );
}
