import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Magasin } from "@/lib/commande";
import { aUnContact, contactDe, joindreDe, lienItineraire, type Contact } from "@/lib/contact";
import type { Reseau } from "@/lib/reseaux";

const magasin: Magasin = { adresse: "12 avenue Habib Bourguiba", ville: "Sfax", horaires: "9 h – 19 h", delai_heures: 2 };
const instagram: Reseau = { reseau: "instagram", url: "https://www.instagram.com/maison.selma", compte: "@maison.selma" };

const cadre = (x: { reglages?: Record<string, unknown>; whatsapp?: string | null; retrait?: Magasin | null; magasins?: Magasin[]; horaires?: string | null; reseaux?: Reseau[] } = {}): Cadre =>
  ({
    boutique: { nom: "Maison Selma" },
    reglages: x.reglages ?? {},
    whatsapp: x.whatsapp ?? null,
    retrait: x.retrait ?? null,
    magasins: x.magasins ?? [],
    horaires: x.horaires ?? null,
    reseaux: x.reseaux ?? [],
  }) as unknown as Cadre;

const vide: Contact = { telephone: null, whatsapp: null, email: null, adresse: null, magasin: null, lieux: [], horaires: null, reseaux: [] };

describe("contactDe : les moyens de joindre la boutique, lus dans ses réglages", () => {
  test("une boutique sans aucun réglage n'a aucun moyen", () => {
    expect(contactDe(cadre())).toEqual(vide);
  });
  test("le téléphone : un lien d'appel international et un affichage lisible", () => {
    const c = contactDe(cadre({ reglages: { "contact.telephone": "21671234567" } }));
    expect(c.telephone).toEqual({ href: "tel:+21671234567", lisible: "+216 71 234 567" });
  });
  test("un téléphone saisi avec espaces et tirets est nettoyé", () => {
    const c = contactDe(cadre({ reglages: { "contact.telephone": " +216 71-234-567 " } }));
    expect(c.telephone).toEqual({ href: "tel:+21671234567", lisible: "+216 71 234 567" });
  });
  test("un téléphone local de huit chiffres reste composable", () => {
    expect(contactDe(cadre({ reglages: { "contact.telephone": "71 234 567" } })).telephone).toEqual({ href: "tel:71234567", lisible: "+216 71 234 567" });
  });
  test("moins de huit chiffres : pas de téléphone", () => {
    expect(contactDe(cadre({ reglages: { "contact.telephone": "1234567" } })).telephone).toBeNull();
    expect(contactDe(cadre({ reglages: { "contact.telephone": "appelez-nous" } })).telephone).toBeNull();
    expect(contactDe(cadre({ reglages: { "contact.telephone": "   " } })).telephone).toBeNull();
  });
  test("WhatsApp : le lien wa.me du numéro, sans message", () => {
    const c = contactDe(cadre({ whatsapp: "21620123456" }));
    expect(c.whatsapp).toEqual({ href: "https://wa.me/21620123456", lisible: "+216 20 123 456" });
  });
  test("WhatsApp : un message déjà écrit part encodé dans le lien", () => {
    const c = contactDe(cadre({ whatsapp: "21620123456" }), "Bonjour, j'ai une question sur « Valise cabine » & le prix ?");
    expect(c.whatsapp?.href).toBe(`https://wa.me/21620123456?text=${encodeURIComponent("Bonjour, j'ai une question sur « Valise cabine » & le prix ?")}`);
    expect(c.whatsapp?.href).not.toContain(" ");
    expect(c.whatsapp?.href).not.toContain("&le");
  });
  test("un message vide n'ajoute pas de « ?text= »", () => {
    expect(contactDe(cadre({ whatsapp: "21620123456" }), "").whatsapp?.href).toBe("https://wa.me/21620123456");
  });
  test("l'e-mail (legal.email) : un lien mailto", () => {
    expect(contactDe(cadre({ reglages: { "legal.email": " contact@selma.tn " } })).email).toEqual({ href: "mailto:contact@selma.tn", lisible: "contact@selma.tn" });
  });
  test("l'adresse du siège n'est pas un lieu où venir quand la boutique l'a dit (contact.adresse_visite, N046)", () => {
    const r = { "legal.adresse": "14 rue de l'Olivier" };
    expect(contactDe(cadre({ reglages: { ...r, "contact.adresse_visite": false } })).adresse).toBeNull();
    expect(contactDe(cadre({ reglages: { ...r, "contact.adresse_visite": true } })).adresse).toBe("14 rue de l'Olivier");
    // Le magasin de retrait, lui, se montre toujours.
    expect(contactDe(cadre({ reglages: { ...r, "contact.adresse_visite": false }, retrait: magasin })).magasin).toEqual(magasin);
  });
  test("l'adresse (legal.adresse), le magasin, les horaires et les réseaux sont repris", () => {
    const c = contactDe(cadre({ reglages: { "legal.adresse": "12 rue de Marseille, Tunis" }, retrait: magasin, horaires: "Du lundi au samedi", reseaux: [instagram] }));
    expect(c.adresse).toBe("12 rue de Marseille, Tunis");
    expect(c.magasin).toBe(magasin);
    expect(c.horaires).toBe("Du lundi au samedi");
    expect(c.reseaux).toEqual([instagram]);
    // Où venir : le magasin d'abord, sans autre nom que son adresse.
    expect(c.lieux).toEqual([{ cle: "magasin", texte: "12 avenue Habib Bourguiba, Sfax", carte: "12 avenue Habib Bourguiba, Sfax", horaires: "9 h – 19 h", telephone: null }]);
  });
  test("sans magasin : l'adresse de la boutique", () => {
    expect(contactDe(cadre({ reglages: { "legal.adresse": "12 rue de Marseille, Tunis" } })).lieux)
      .toEqual([{ cle: "adresse", texte: "12 rue de Marseille, Tunis", carte: "12 rue de Marseille, Tunis", horaires: null, telephone: null }]);
  });
  test("plusieurs magasins : chacun son nom, son téléphone ; l'itinéraire ne cherche que l'adresse", () => {
    const gabes: Magasin = { id: "g", nom: "Magasin Gabès", adresse: "Avenue Farhat Hached", ville: "Gabès", horaires: null, telephone: "+21675270110", delai_heures: 4 };
    const c = contactDe(cadre({ retrait: magasin, magasins: [{ ...magasin, id: "s", nom: "Magasin Sfax" }, gabes] }));
    expect(c.lieux.map((l) => l.texte)).toEqual(["Magasin Sfax, 12 avenue Habib Bourguiba, Sfax", "Magasin Gabès, Avenue Farhat Hached, Gabès"]);
    expect(c.lieux[1]).toEqual({ cle: "g", texte: "Magasin Gabès, Avenue Farhat Hached, Gabès", carte: "Avenue Farhat Hached, Gabès", horaires: null,
      telephone: { href: "tel:+21675270110", lisible: "+216 75 270 110" } });
  });
});

describe("aUnContact : la page Contact n'existe que s'il y a un moyen de joindre la boutique", () => {
  test("aucun moyen : pas de page", () => {
    expect(aUnContact(vide)).toBe(false);
  });
  test("chacun des cinq moyens suffit seul", () => {
    expect(aUnContact({ ...vide, telephone: { href: "tel:1", lisible: "1" } })).toBe(true);
    expect(aUnContact({ ...vide, whatsapp: { href: "https://wa.me/1", lisible: "1" } })).toBe(true);
    expect(aUnContact({ ...vide, email: { href: "mailto:a@b.tn", lisible: "a@b.tn" } })).toBe(true);
    expect(aUnContact({ ...vide, adresse: "Tunis" })).toBe(true);
    expect(aUnContact({ ...vide, magasin })).toBe(true);
  });
  test("des horaires seuls ne permettent de joindre personne", () => {
    expect(aUnContact({ ...vide, horaires: "9 h – 18 h" })).toBe(false);
  });
  test("une adresse vide ne compte pas", () => {
    expect(aUnContact({ ...vide, adresse: "" })).toBe(false);
  });
  test("bout à bout : une boutique avec son seul e-mail a une page Contact", () => {
    expect(aUnContact(contactDe(cadre({ reglages: { "legal.email": "contact@selma.tn" } })))).toBe(true);
  });
});

describe("lienItineraire : l'itinéraire Google Maps vers une adresse", () => {
  test("l'adresse est encodée dans la recherche", () => {
    expect(lienItineraire("12 avenue Habib Bourguiba, Sfax")).toBe(
      "https://www.google.com/maps/search/?api=1&query=12%20avenue%20Habib%20Bourguiba%2C%20Sfax",
    );
  });
  test("accents, « & » et « # » ne cassent pas le lien", () => {
    const url = new URL(lienItineraire("Rue d'Alger & rue de Rome #3, Médenine"));
    expect(url.searchParams.get("query")).toBe("Rue d'Alger & rue de Rome #3, Médenine");
    expect(url.searchParams.get("api")).toBe("1");
    expect(url.hash).toBe("");
  });
});

describe("joindreDe : ce qu'une commande propose pour joindre la boutique (N014)", () => {
  const avec = (x: Parameters<typeof cadre>[0], plus: object) => ({ ...cadre(x), livraison: { rappel: true }, formulaire: null, ...plus }) as unknown as Cadre;
  test("tout ce qu'elle donne", () => {
    expect(joindreDe(avec({ whatsapp: "21620123456", reglages: { "contact.telephone": "71 234 567", "legal.email": "contact@selma.tn" } }, { formulaire: { sujets: [] } })))
      .toEqual({ boutique: "Maison Selma", whatsapp: "21620123456", telephone: "tel:71234567", email: "contact@selma.tn", formulaire: true, rappel: true, fermee: null });
  });
  test("rien de réglé : rien que l'appel de confirmation, s'il existe", () => {
    expect(joindreDe(avec({}, { livraison: { rappel: false } }))).toEqual({ boutique: "Maison Selma", whatsapp: null, telephone: null, email: null, formulaire: false, rappel: false, fermee: null });
  });
});
