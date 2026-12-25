import { identiteLegale, lienTel, numeroLisible } from "./legal";
import type { Cadre } from "./boutique";
import type { Magasin } from "./commande";
import { magasinEnLigne, magasinsDe } from "./magasins";
import type { Reseau } from "./reseaux";

/* ============================================================================
   LES MOYENS DE JOINDRE LA BOUTIQUE — tous lus dans ses réglages : le
   téléphone et WhatsApp (contact.*), l'e-mail et l'adresse (legal.*), le
   magasin (module retrait), les horaires, les réseaux. La page Contact n'existe
   que si la boutique en a au moins un ; le pied de page n'y renvoie qu'alors.
   ========================================================================== */

export type Contact = {
  telephone: { href: string; lisible: string } | null;
  whatsapp: { href: string; lisible: string } | null;
  email: { href: string; lisible: string } | null;
  adresse: string | null;
  magasin: Magasin | null;
  /** Où venir (`carte` : l'adresse seule, pour l'itinéraire) : chaque magasin de retrait, sinon l'adresse de la boutique, sinon rien. */
  lieux: { cle: string; texte: string; carte: string; horaires: string | null; telephone: { href: string; lisible: string } | null }[];
  horaires: string | null;
  reseaux: Reseau[];
};

export function contactDe(cadre: Cadre, messageWhatsapp?: string): Contact {
  const id = identiteLegale(cadre);
  const tel = id.telephone ? id.telephone.replace(/[^\d+]/g, "") : "";
  const magasins = magasinsDe(cadre);
  // L'adresse du siège n'est un lieu où venir que si la boutique le dit (contact.adresse_visite) : beaucoup vendent de chez eux.
  const adresse = cadre.reglages["contact.adresse_visite"] === false ? null : id.adresse;
  return {
    telephone: tel.length >= 8 ? { href: lienTel(tel), lisible: numeroLisible(tel) } : null,
    whatsapp: cadre.whatsapp
      ? { href: `https://wa.me/${cadre.whatsapp}${messageWhatsapp ? `?text=${encodeURIComponent(messageWhatsapp)}` : ""}`, lisible: numeroLisible(cadre.whatsapp) }
      : null,
    email: id.email ? { href: `mailto:${id.email}`, lisible: id.email } : null,
    adresse,
    magasin: cadre.retrait,
    lieux: magasins.length
      ? magasins.map((m) => ({
          cle: m.id ?? "magasin", texte: magasinEnLigne(m), carte: `${m.adresse}, ${m.ville}`, horaires: m.horaires,
          telephone: m.telephone ? { href: lienTel(m.telephone), lisible: numeroLisible(m.telephone) } : null,
        }))
      : adresse ? [{ cle: "adresse", texte: adresse, carte: adresse, horaires: null, telephone: null }] : [],
    horaires: cadre.horaires,
    reseaux: cadre.reseaux,
  };
}

/** De quoi joindre la boutique sous une commande (components/Compte.tsx, JoindreBoutique). */
export function joindreDe(cadre: Cadre) {
  const c = contactDe(cadre);
  return {
    boutique: cadre.boutique.nom,
    whatsapp: cadre.whatsapp,
    telephone: c.telephone?.href ?? null,
    email: c.email?.lisible ?? null,
    // Fermée, la page Contact ne se sert plus : le client écrit sous sa commande.
    formulaire: cadre.formulaire !== null && !cadre.fermee,
    rappel: cadre.livraison.rappel,
    fermee: cadre.fermee?.etat ?? null,
  };
}

export function aUnContact(c: Contact): boolean {
  return Boolean(c.telephone || c.whatsapp || c.email || c.adresse || c.magasin);
}

/** L'itinéraire vers une adresse (Google Maps, recherche par l'adresse). */
export function lienItineraire(adresse: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adresse)}`;
}
