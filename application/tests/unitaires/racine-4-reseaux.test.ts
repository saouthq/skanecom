import { describe, expect, test } from "bun:test";
import { reseauxDe } from "@/lib/reseaux";

/* Les réseaux de la boutique (réglages contact.instagram, contact.facebook,
   contact.tiktok), tels que le commerçant les a tapés : chacun devient une
   adresse sûre et le compte qu'on affiche. */

describe("reseauxDe : un nom de compte devient l'adresse du profil", () => {
  test("Instagram « @maison.selma » → https://www.instagram.com/maison.selma/ et « @maison.selma »", () => {
    expect(reseauxDe({ "contact.instagram": "@maison.selma" })).toEqual([
      { reseau: "instagram", url: "https://www.instagram.com/maison.selma/", compte: "@maison.selma" },
    ]);
  });

  test("Instagram sans arobase donne la même chose qu'avec", () => {
    expect(reseauxDe({ "contact.instagram": "maison.selma" })).toEqual(reseauxDe({ "contact.instagram": "@maison.selma" }));
  });

  test("Facebook « maison.selma » → https://www.facebook.com/maison.selma (sans barre finale)", () => {
    expect(reseauxDe({ "contact.facebook": "maison.selma" })).toEqual([
      { reseau: "facebook", url: "https://www.facebook.com/maison.selma", compte: "@maison.selma" },
    ]);
  });

  test("TikTok « maison.selma » → https://www.tiktok.com/@maison.selma (l'arobase est dans l'adresse)", () => {
    expect(reseauxDe({ "contact.tiktok": "maison.selma" })).toEqual([
      { reseau: "tiktok", url: "https://www.tiktok.com/@maison.selma", compte: "@maison.selma" },
    ]);
  });

  test("les espaces autour sont ôtés", () => {
    expect(reseauxDe({ "contact.instagram": "   @dar_alia  " })[0]).toEqual({
      reseau: "instagram", url: "https://www.instagram.com/dar_alia/", compte: "@dar_alia",
    });
  });

  test("les tirets, points et soulignés sont admis ; 80 signes au plus", () => {
    const long = "a".repeat(80);
    expect(reseauxDe({ "contact.facebook": "maison-selma_tn.officiel" })[0].url).toBe("https://www.facebook.com/maison-selma_tn.officiel");
    expect(reseauxDe({ "contact.facebook": long })[0].compte).toBe(`@${long}`);
    expect(reseauxDe({ "contact.facebook": "a".repeat(81) })).toEqual([]);
  });

  test("un nom avec une espace, un accent ou un signe d'adresse est refusé (rien d'affiché)", () => {
    expect(reseauxDe({ "contact.instagram": "maison selma" })).toEqual([]);
    expect(reseauxDe({ "contact.instagram": "maisonséléma" })).toEqual([]);
    expect(reseauxDe({ "contact.instagram": "javascript:alert(1)" })).toEqual([]);
    expect(reseauxDe({ "contact.facebook": "maison/selma" })).toEqual([]);
    expect(reseauxDe({ "contact.tiktok": "@" })).toEqual([]);
  });
});

describe("reseauxDe : une adresse de profil collée", () => {
  test("l'adresse Instagram complète est gardée, le compte en est tiré", () => {
    expect(reseauxDe({ "contact.instagram": "https://www.instagram.com/maison.selma/" })).toEqual([
      { reseau: "instagram", url: "https://www.instagram.com/maison.selma/", compte: "@maison.selma" },
    ]);
  });

  test("les barres finales répétées n'empêchent pas de lire le compte", () => {
    expect(reseauxDe({ "contact.instagram": "https://instagram.com/maison.selma///" })[0].compte).toBe("@maison.selma");
  });

  test("le compte TikTok d'une adresse « /@compte » s'affiche avec une seule arobase", () => {
    expect(reseauxDe({ "contact.tiktok": "https://www.tiktok.com/@maison.selma" })).toEqual([
      { reseau: "tiktok", url: "https://www.tiktok.com/@maison.selma", compte: "@maison.selma" },
    ]);
  });

  test("les sous-domaines du réseau sont admis (m.facebook.com, web.facebook.com)", () => {
    expect(reseauxDe({ "contact.facebook": "https://m.facebook.com/maison.selma" })[0].compte).toBe("@maison.selma");
    expect(reseauxDe({ "contact.facebook": "https://web.facebook.com/maison.selma" })[0].url).toBe("https://web.facebook.com/maison.selma");
  });

  test("« HTTPS:// » en capitales est reconnu ; l'hôte est remis en minuscules", () => {
    const [r] = reseauxDe({ "contact.instagram": "HTTPS://WWW.INSTAGRAM.COM/Selma" });
    expect(r.url).toBe("https://www.instagram.com/Selma");
    expect(r.compte).toBe("@Selma");
  });

  test("une adresse sans chemin affiche le nom du réseau faute de compte", () => {
    expect(reseauxDe({ "contact.instagram": "https://www.instagram.com" })[0]).toEqual({
      reseau: "instagram", url: "https://www.instagram.com/", compte: "Instagram",
    });
  });

  test("une adresse d'un autre site est refusée, même si elle contient le nom du réseau", () => {
    expect(reseauxDe({ "contact.instagram": "https://evil.com/instagram.com/selma" })).toEqual([]);
    expect(reseauxDe({ "contact.instagram": "https://instagram.com.evil.com/selma" })).toEqual([]);
    expect(reseauxDe({ "contact.instagram": "https://notinstagram.com/selma" })).toEqual([]);
  });

  test("l'adresse d'un réseau n'est pas acceptée pour un autre (Facebook dans le champ Instagram)", () => {
    expect(reseauxDe({ "contact.instagram": "https://www.facebook.com/maison.selma" })).toEqual([]);
  });

  test("une adresse en http:// (non chiffrée) est refusée", () => {
    expect(reseauxDe({ "contact.instagram": "http://www.instagram.com/maison.selma" })).toEqual([]);
  });

  test("une adresse https illisible est refusée sans exception", () => {
    expect(reseauxDe({ "contact.facebook": "https://" })).toEqual([]);
    expect(reseauxDe({ "contact.facebook": "https://exa mple.com/x" })).toEqual([]);
  });

  test("un profil Facebook « profile.php?id=… » (admis par la base) n'a pas de compte : « Facebook », jamais « @profile.php »", () => {
    const [r] = reseauxDe({ "contact.facebook": "https://www.facebook.com/profile.php?id=100083123456789" });
    expect(r).toEqual({ reseau: "facebook", url: "https://www.facebook.com/profile.php?id=100083123456789", compte: "Facebook" });
    expect(reseauxDe({ "contact.facebook": "https://m.facebook.com/profile.php?id=100012345678" })[0].compte).toBe("Facebook");
  });

  test("le lien donné par « Copier le lien » est un code de partage : « Facebook », jamais « @1Abc2defGh »", () => {
    for (const x of ["share/1Abc2defGh/", "share/p/1Abc2defGh", "people/Chez-Nadia/100083123456789/", "p/Chez-Nadia-100083123456789"]) {
      expect(reseauxDe({ "contact.facebook": `https://www.facebook.com/${x}` })[0]).toEqual({ reseau: "facebook", url: `https://www.facebook.com/${x}`, compte: "Facebook" });
    }
  });

  test("une page du profil garde le compte du profil ; un lien court TikTok n'en a pas", () => {
    expect(reseauxDe({ "contact.instagram": "https://www.instagram.com/maison.selma/reels/" })[0].compte).toBe("@maison.selma");
    expect(reseauxDe({ "contact.tiktok": "https://www.tiktok.com/@maison.selma/video/12" })[0].compte).toBe("@maison.selma");
    expect(reseauxDe({ "contact.tiktok": "https://vm.tiktok.com/ZM1abc/" })[0].compte).toBe("TikTok");
  });
});

describe("reseauxDe : l'ensemble des réglages", () => {
  test("aucun réglage : aucune pastille", () => {
    expect(reseauxDe({})).toEqual([]);
  });

  test("toujours dans l'ordre Instagram, Facebook, TikTok, quel que soit l'ordre des réglages", () => {
    const r = reseauxDe({ "contact.tiktok": "c", "contact.facebook": "b", "contact.instagram": "a" });
    expect(r.map((x) => x.reseau)).toEqual(["instagram", "facebook", "tiktok"]);
  });

  test("un réglage vide, blanc, nul ou qui n'est pas du texte est ignoré", () => {
    expect(reseauxDe({ "contact.instagram": "", "contact.facebook": "   ", "contact.tiktok": null })).toEqual([]);
    expect(reseauxDe({ "contact.instagram": 42, "contact.facebook": true, "contact.tiktok": ["a"] })).toEqual([]);
  });

  test("un réseau refusé n'empêche pas les autres de paraître", () => {
    const r = reseauxDe({ "contact.instagram": "https://evil.com/x", "contact.facebook": "maison.selma", "contact.tiktok": "" });
    expect(r).toHaveLength(1);
    expect(r[0].reseau).toBe("facebook");
  });

  test("les autres réglages de la boutique sont ignorés", () => {
    expect(reseauxDe({ "contact.whatsapp": "21612345678", "contact.youtube": "maison" })).toEqual([]);
  });
});
