import { describe, expect, test } from "bun:test";
import { champDuRefus, lignesJournal, refusDe, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";
import { compteColle, refusReseau } from "@/lib/reseaux";
import { MODELE_LEGAL, nomJuridique, versionAffichee } from "@/lib/legal";

/* Les réglages qui comprennent les gens : un lien collé depuis l'application est nettoyé, un refus nomme son champ. */

const tous = () => true;
const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) f.set(cle, valeur);
  return f;
};

describe("compteColle : ce que l'application donne quand on partage son profil", () => {
  test("Instagram : le suivi et la langue tombent, le compte reste", () => {
    for (const lien of [
      "https://www.instagram.com/chez.nadia_?igsh=MXZ1cHZ5&utm_source=qr", "https://www.instagram.com/chez.nadia_/?hl=fr", "instagram.com/chez.nadia_/",
      "http://m.instagram.com/_u/chez.nadia_", "Suivez-moi : https://www.instagram.com/chez.nadia_?igsh=1 .",
    ]) expect(compteColle("instagram", lien)).toBe("@chez.nadia_");
    expect(compteColle("instagram", " @chez.nadia_ ")).toBe("@chez.nadia_");
  });

  test("une photo ou une vidéo n'est pas un profil ; une autre adresse reste telle quelle", () => {
    expect(compteColle("instagram", "https://www.instagram.com/p/C1abc/?igsh=1")).toBe("https://www.instagram.com/p/C1abc/?igsh=1");
    expect(compteColle("instagram", "https://www.instagram.com/")).toBe("https://www.instagram.com/");
    expect(compteColle("instagram", "https://exemple.tn/chez.nadia")).toBe("https://exemple.tn/chez.nadia");
    // Une adresse qu'aucun navigateur n'ouvrirait : rendue telle quelle, sans planter.
    expect(compteColle("instagram", "https://xn--a.com/chez.nadia")).toBe("https://xn--a.com/chez.nadia");
    expect(compteColle("instagram", "http://[instagram.com/x")).toBe("http://[instagram.com/x");
  });

  test("TikTok : le compte, avec son arobase ; un lien court ne le dit pas", () => {
    expect(compteColle("tiktok", "https://www.tiktok.com/@chez.nadia?_t=8xyz&_r=1")).toBe("@chez.nadia");
    expect(compteColle("tiktok", "https://vm.tiktok.com/ZMabc/")).toBe("https://vm.tiktok.com/ZMabc/");
  });

  test("Facebook : la page à son nom, le profil à son numéro, le lien de partage sans son suivi", () => {
    expect(compteColle("facebook", "https://www.facebook.com/chez.nadia?mibextid=ZbWKwL")).toBe("chez.nadia");
    expect(compteColle("facebook", "https://m.facebook.com/profile.php?id=100084&mibextid=1")).toBe("https://www.facebook.com/profile.php?id=100084");
    expect(compteColle("facebook", "https://www.facebook.com/share/1AbCdEf/?mibextid=wwXIfr")).toBe("https://www.facebook.com/share/1AbCdEf");
    expect(compteColle("facebook", "https://fb.com/")).toBe("https://fb.com/");
    expect(compteColle("facebook", "Chez Nadia")).toBe("Chez Nadia");
  });
});

describe("refusReseau : la phrase dit quoi faire", () => {
  test("rien à dire quand tout va", () => {
    expect(refusReseau("instagram", "")).toBeNull();
    expect(refusReseau("instagram", "@chez.nadia_")).toBeNull();
    expect(refusReseau("tiktok", "chez.nadia")).toBeNull();
    expect(refusReseau("facebook", "chez.nadia")).toBeNull();
    expect(refusReseau("facebook", "https://www.facebook.com/share/1AbCdEf")).toBeNull();
  });

  test("sinon, comment trouver le bon", () => {
    expect(refusReseau("facebook", "Chez Nadia")).toContain("Copier le lien");
    expect(refusReseau("tiktok", "https://vm.tiktok.com/ZMabc/")).toContain("lien court");
    expect(refusReseau("instagram", "https://www.instagram.com/p/C1abc/")).toContain("Partager le profil");
    expect(refusReseau("instagram", "chez nadia")).toContain("sans espace");
    expect(refusReseau("tiktok", "chez nadia")).toContain("TikTok");
  });
});

describe("refusDe : tous les champs en cause, d'un coup", () => {
  test("Instagram, Facebook et le téléphone à la fois, chacun sa phrase", () => {
    const f = formulaire({ "contact.whatsapp": "22 418 305", "contact.telephone": "22 418", "contact.instagram": "chez nadia", "contact.facebook": "Chez Nadia", "contact.tiktok": "" });
    expect(refusDe("contact", f, tous).map((x) => x.cle)).toEqual(["contact.telephone", "contact.instagram", "contact.facebook"]);
    expect(valeursDe("contact", f, tous)).toContain("huit chiffres");
  });

  test("rien d'illisible : rien ; un champ absent ou fermé n'est pas jugé ; une section inconnue non plus", () => {
    expect(refusDe("contact", formulaire({ "contact.instagram": "https://www.instagram.com/x.y?igsh=1" }), tous)).toEqual([]);
    expect(refusDe("contact", formulaire({ "contact.instagram": "chez nadia" }), () => false)).toEqual([]);
    expect(refusDe("ailleurs", formulaire({}), tous)).toEqual([]);
    expect(valeursDe("contact", formulaire({ "contact.instagram": "https://www.instagram.com/x.y?igsh=1" }), tous)).toEqual({ "contact.instagram": "@x.y" });
  });
});

describe("champDuRefus : de quel champ parle la base", () => {
  const reglages = [{ cle: "contact.whatsapp", libelle: "WhatsApp" }, { cle: "commande.max_pieces", libelle: "Pièces par commande" }];
  test("le réglage que la phrase cite", () => {
    expect(champDuRefus("Valeur hors limites pour Pièces par commande", { "commande.max_pieces": 1 }, reglages)).toBe("commande.max_pieces");
    expect(champDuRefus("Valeur hors limites pour Pièces par commande", { "legal.email": "x" }, reglages)).toBeNull();
  });
  test("deux réglages reconnus dans la phrase : le nom le plus précis l'emporte", () => {
    const proches = [{ cle: "contact.whatsapp", libelle: "WhatsApp" }, { cle: "vitrine.whatsapp_flottant", libelle: "Bouton WhatsApp" }];
    expect(champDuRefus("Valeur illisible pour Bouton WhatsApp", { "contact.whatsapp": "1", "vitrine.whatsapp_flottant": "x" }, proches)).toBe("vitrine.whatsapp_flottant");
  });
  test("le texte trop long", () => {
    expect(champDuRefus("Texte trop long (80 caractères au plus)", { "retrait.adresse": "court", "retrait.ville": "v".repeat(81) }, [])).toBe("retrait.ville");
    expect(champDuRefus("Texte trop long (80 caractères au plus)", { "retrait.ville": "court" }, [])).toBeNull();
  });
  test("ce que la phrase reconnaît, parmi les champs envoyés", () => {
    expect(champDuRefus("L'adresse électronique légale est illisible", { "legal.email": "x@" }, [])).toBe("legal.email");
    expect(champDuRefus("Le matricule fiscal : sept chiffres", { "legal.matricule_fiscal": "x" }, [])).toBe("legal.matricule_fiscal");
    expect(champDuRefus("Une phrase qui ne dit rien", { "legal.email": "x@" }, [])).toBeNull();
  });
});

describe("le journal et les pages légales", () => {
  test("l'alerte de stock bas, en mots", () => {
    const ligne = (avant: number, apres: number) => lignesJournal(
      { le: "", action: "reglages.modifier", cible: null, avant: { "stock.seuil_alerte": avant }, apres: { "stock.seuil_alerte": apres }, auteur: null } as EtatReglages["journal"][number], new Map(), new Map());
    expect(ligne(2, 0)).toEqual(["Alerte de stock bas : à 2 pièces → seulement quand il n'y en a plus"]);
    expect(ligne(1, 3)).toEqual(["Alerte de stock bas : à 1 pièce → à 3 pièces"]);
  });
  test("« Khelil Matériaux SARL » ne redit pas « SARL »", () => {
    expect(nomJuridique({ raisonSociale: "Khelil Matériaux SARL", forme: "SARL" })).toBe("Khelil Matériaux SARL");
    expect(nomJuridique({ raisonSociale: "Khelil Matériaux S.A.R.L.", forme: "sarl" })).toBe("Khelil Matériaux S.A.R.L.");
    expect(nomJuridique({ raisonSociale: "Khelil Matériaux", forme: "SARL" })).toBe("Khelil Matériaux, SARL");
    expect(nomJuridique({ raisonSociale: "Sarlat Décor", forme: "SARL" })).toBe("Sarlat Décor, SARL");
    expect(nomJuridique({ raisonSociale: "Khelil", forme: null })).toBe("Khelil");
    expect(nomJuridique({ raisonSociale: null, forme: "SARL" })).toBeNull();
  });
  test("la date affichée : le dernier changement, jamais avant le modèle", () => {
    expect(versionAffichee("2026-12-23")).toBe("2026-12-23");
    expect(versionAffichee("2026-01-01")).toBe(MODELE_LEGAL);
    expect(versionAffichee(null)).toBe(MODELE_LEGAL);
  });
});
