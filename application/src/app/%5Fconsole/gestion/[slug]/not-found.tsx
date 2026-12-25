"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone, type NomIcone } from "@/components/console/Icone";

/* ============================================================================
   UN ÉCRAN DU BACKOFFICE QUI N'EXISTE PAS ICI — dans la coquille de la
   boutique (le layout reste), en français. Le cas courant : l'écran d'une
   fonction coupée (Réassort sans « Prévenir du retour », Visites sans mesure
   d'audience…), atteint par un lien gardé ou la palette. Il dit laquelle, et
   où l'allumer. Sinon : une commande, un produit, un client qui n'existe
   pas, ou plus.

   Next.js ne donne pas les paramètres de la route à cette page : la boutique
   et l'écran se lisent dans l'adresse (/gestion/<boutique>/<écran>/…).
   ========================================================================== */

type Raison = { titre: string; texte: string; icone: NomIcone; lien?: { libelle: string; chemin: string } };

/** `formule` : une fonction que toutes les formules n'ouvrent pas. Cette page ne connaît pas celle de la boutique ; le réglage, si, et il la dit. */
const PAR_REGLAGE = (fonction: string, groupe: string, ou: string, formule = false): Pick<Raison, "texte" | "lien"> => ({
  texte: `Cet écran montre « ${fonction} », coupé pour votre boutique. ${formule ? `Si votre formule l'ouvre, il s'allume dans Réglages → ${ou} ; sinon, la même page dit laquelle l'ouvre.` : `Il s'allume dans Réglages → ${ou} ; l'écran revient aussitôt.`}`,
  lien: { libelle: `Réglages → ${ou}`, chemin: `reglages/${groupe}` },
});
const PAR_MODULE = (module: string): Pick<Raison, "texte"> => ({
  texte: `« ${module} » est un module : SkanEcom l'ouvre pour votre boutique, sur demande. Tant qu'il est fermé, cet écran n'a rien à montrer.`,
});

const ECRANS: Record<string, Raison> = {
  reassort: { titre: "Réassort : fonction coupée", icone: "cloche", ...PAR_REGLAGE("Prévenir du retour d'une pièce épuisée", "vitrine", "Fonctions de la vitrine", true) },
  visites: { titre: "Visites : fonction coupée", icone: "graphique", ...PAR_REGLAGE("Mesure d'audience", "vitrine", "Fonctions de la vitrine") },
  lettre: { titre: "Lettre d'information : fonction coupée", icone: "courriel", ...PAR_REGLAGE("Lettre d'information", "vitrine", "Fonctions de la vitrine", true) },
  marges: { titre: "Marges : fonction coupée", icone: "graphique", ...PAR_REGLAGE("Prix d'achat, marges et fournisseurs", "stock", "Stock et achats") },
  paniers: { titre: "Paniers : fonction coupée", icone: "panier", ...PAR_REGLAGE("Relance des paniers", "commandes", "Commandes", true) },
  demandes: { titre: "Demandes : fonction coupée", icone: "message", ...PAR_REGLAGE("Formulaire de contact", "contact", "Contact et réseaux") },
  promotions: { titre: "Promotions : module fermé", icone: "etiquette", ...PAR_MODULE("Promotions") },
  devis: { titre: "Devis : module fermé", icone: "fichier", ...PAR_MODULE("Devis") },
  sav: { titre: "Service après-vente : module fermé", icone: "outil", ...PAR_MODULE("Service après-vente") },
  avis: { titre: "Avis clients : module fermé", icone: "etoile", ...PAR_MODULE("Avis clients") },
  skanfact: { titre: "SkanFact : module fermé", icone: "billet", ...PAR_MODULE("SkanFact") },
};
const FICHES: Record<string, Raison> = {
  commandes: { titre: "Commande introuvable", icone: "commandes", texte: "Ce numéro ne correspond à aucune commande de votre boutique.", lien: { libelle: "Les commandes", chemin: "commandes" } },
  produits: { titre: "Produit introuvable", icone: "colis", texte: "Ce produit n'existe pas, ou plus, dans votre catalogue.", lien: { libelle: "Le catalogue", chemin: "produits" } },
  clients: { titre: "Client introuvable", icone: "personne", texte: "Ce client n'existe pas dans votre boutique.", lien: { libelle: "Les clients", chemin: "clients" } },
};

function raisonDe(chemin: string): { base: string; raison: Raison } {
  const [, gestion, boutique, ecran, suite] = chemin.split("/");
  const base = gestion === "gestion" && boutique ? `/gestion/${boutique}` : "/gestion";
  // Les fournisseurs (sous Catalogue) et le transfert (sous Stock) : une fonction coupée, pas une fiche introuvable.
  if (ecran === "produits" && suite === "fournisseurs") return { base, raison: { titre: "Fournisseurs : fonction coupée", icone: "equipe", ...PAR_REGLAGE("Prix d'achat, marges et fournisseurs", "stock", "Stock et achats") } };
  if (ecran === "stock" && suite === "transfert") return { base, raison: { titre: "Transfert : un seul lieu de stock", icone: "colis", ...PAR_REGLAGE("Plusieurs lieux de stock", "stock", "Stock et achats") } };
  if (ecran === "stock" && suite === "envois") return { base, raison: { titre: "Entre magasins : un seul lieu de stock", icone: "echange", ...PAR_REGLAGE("Plusieurs lieux de stock", "stock", "Stock et achats") } };
  // Les comptes pros : un module, sous Clients.
  if (ecran === "clients" && suite === "pros") return { base, raison: { titre: "Comptes professionnels : module fermé", icone: "personne", ...PAR_MODULE("Comptes professionnels") } };
  const raison = (suite ? FICHES[ecran] : undefined) ?? ECRANS[ecran] ?? {
    titre: "Cet écran n'existe pas ici",
    icone: "question",
    texte: "L'adresse a peut-être changé, ou l'écran n'est pas ouvert pour votre boutique. Tout le backoffice reste à portée, dans le menu.",
  };
  return { base, raison };
}

export default function EcranIntrouvable() {
  const { base, raison } = raisonDe(usePathname() ?? "");
  return (
    <>
      <EnTetePage titre={raison.titre} />
      <div className="vide introuvable-bo">
        <span className="vide-icone"><Icone nom={raison.icone} taille={20} /></span>
        <strong>Rien à montrer ici</strong>
        <p>{raison.texte}</p>
        <div className="introuvable-bo-actions">
          {raison.lien ? (
            <Link className="btn btn-primaire" href={`${base}/${raison.lien.chemin}`}>
              {raison.lien.libelle} <Icone nom="droite" />
            </Link>
          ) : null}
          <Link className={raison.lien ? "btn btn-second" : "btn btn-primaire"} href={`${base}/aujourdhui`}>
            Revenir à Aujourd&apos;hui
          </Link>
        </div>
      </div>
    </>
  );
}
