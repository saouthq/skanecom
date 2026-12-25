import { describe, expect, test } from "bun:test";
import { ETAPES, SUPPORTS, motCampagne, nomPage, nomSource, plusGrandePerte, tauxQuiParle, tropPeuPourUnTaux, type Parcours, type ResumeVisites } from "@/lib/gestion/visites";

/* Les visites de la vitrine : le nom d'une source (un site, ou le mot d'un
   lien de campagne), le nom d'une page, le mot d'une campagne (le même que
   private.mot_campagne) et l'étape de l'entonnoir où l'on perd le plus. */

describe("nomSource : d'où viennent les visiteurs", () => {
  test("sans source : l'accès direct ou un lien partagé", () => {
    expect(nomSource(null)).toBe("Direct ou lien partagé");
    expect(nomSource("")).toBe("Direct ou lien partagé");
  });

  test("les réseaux, par leur site ou leurs sous-domaines", () => {
    expect(nomSource("instagram.com")).toBe("Instagram");
    expect(nomSource("l.instagram.com")).toBe("Instagram");
    expect(nomSource("www.instagram.com")).toBe("Instagram");
    expect(nomSource("m.facebook.com")).toBe("Facebook");
    expect(nomSource("lm.facebook.com")).toBe("Facebook");
    expect(nomSource("fb.me")).toBe("Facebook");
    expect(nomSource("www.tiktok.com")).toBe("TikTok");
    expect(nomSource("wa.me")).toBe("WhatsApp");
    expect(nomSource("web.whatsapp.com")).toBe("WhatsApp");
  });

  test("les moteurs : Google sous tous ses domaines (.com, .tn, .com.tn), Bing", () => {
    expect(nomSource("www.google.com")).toBe("Google");
    expect(nomSource("google.tn")).toBe("Google");
    expect(nomSource("www.google.com.tn")).toBe("Google");
    expect(nomSource("www.bing.com")).toBe("Bing");
  });

  test("YouTube, X (Twitter), Linktree", () => {
    expect(nomSource("youtube.com")).toBe("YouTube");
    expect(nomSource("youtu.be")).toBe("YouTube");
    expect(nomSource("t.co")).toBe("X (Twitter)");
    expect(nomSource("x.com")).toBe("X (Twitter)");
    expect(nomSource("twitter.com")).toBe("X (Twitter)");
    expect(nomSource("linktr.ee")).toBe("Linktree");
  });

  test("le mot d'un lien de campagne (utm_source) : instagram, fb, email, lettre, sms, affiche", () => {
    expect(nomSource("instagram")).toBe("Instagram");
    expect(nomSource("fb")).toBe("Facebook");
    expect(nomSource("facebook")).toBe("Facebook");
    expect(nomSource("tiktok")).toBe("TikTok");
    expect(nomSource("whatsapp")).toBe("WhatsApp");
    expect(nomSource("email")).toBe("E-mail");
    expect(nomSource("e-mail")).toBe("E-mail");
    expect(nomSource("lettre")).toBe("E-mail");
    expect(nomSource("newsletter")).toBe("E-mail");
    expect(nomSource("sms")).toBe("SMS");
    expect(nomSource("affiche")).toBe("Affiche, flyer");
  });

  test("chaque support proposé pour un lien de campagne a un nom lisible", () => {
    for (const s of SUPPORTS) expect(nomSource(s.cle)).not.toBe(s.cle);
  });

  test("un site qui ressemble sans l'être n'est pas confondu", () => {
    expect(nomSource("notinstagram.com")).toBe("notinstagram.com");
    expect(nomSource("instagram.com.exemple.tn")).toBe("instagram.com.exemple.tn");
    expect(nomSource("mybing.com")).toBe("mybing.com");
  });

  test("un autre site : son nom de domaine, sans « www. »", () => {
    expect(nomSource("www.jumia.com.tn")).toBe("jumia.com.tn");
    expect(nomSource("tayara.tn")).toBe("tayara.tn");
  });
});

describe("nomPage : le nom d'une page de la vitrine", () => {
  test("« / » : l'accueil", () => {
    expect(nomPage("/")).toBe("Accueil");
    expect(nomPage("/", "Peu importe")).toBe("Accueil");
  });

  test("une fiche produit : le nom que donne la base", () => {
    expect(nomPage("/produit/valise-cabine-55", "Valise cabine 55 cm")).toBe("Valise cabine 55 cm");
  });

  test("un rayon : « Rayon : » et le nom que donne la base", () => {
    expect(nomPage("/categorie/robes", "Robes")).toBe("Rayon : Robes");
  });

  test("sans nom : l'adresse, tirets changés en espaces", () => {
    expect(nomPage("/produit/valise-cabine-55")).toBe("Fiche valise cabine 55");
    expect(nomPage("/categorie/robes-de-soiree")).toBe("Rayon robes de soiree");
  });

  test("l'adresse encodée est décodée (accents)", () => {
    expect(nomPage("/categorie/r%C3%A9cepteurs")).toBe("Rayon récepteurs");
  });

  test("les pages du tunnel de commande", () => {
    expect(nomPage("/commande")).toBe("Commande (tunnel)");
    expect(nomPage("/commande/merci")).toBe("Commande passée (merci)");
    expect(nomPage("/panier")).toBe("Panier repris");
  });

  test("les pages fixes de la vitrine", () => {
    expect(nomPage("/catalogue")).toBe("Tout le catalogue");
    expect(nomPage("/recherche")).toBe("Recherche");
    expect(nomPage("/compte")).toBe("Mon compte");
    expect(nomPage("/compte/commandes")).toBe("Mon compte");
    expect(nomPage("/favoris")).toBe("Mes favoris");
    expect(nomPage("/suivi/CMD-1042")).toBe("Suivi de commande");
    expect(nomPage("/contact")).toBe("Contact");
  });

  test("une autre page : son adresse lisible, avec une capitale (« /garantie-et-sav » → « Garantie et sav »)", () => {
    expect(nomPage("/garantie-et-sav")).toBe("Garantie et sav");
    expect(nomPage("/conditions-generales")).toBe("Conditions generales");
  });

  test("un nom donné hors fiche et hors rayon est ignoré (l'adresse fait foi)", () => {
    expect(nomPage("/contact", "Nous écrire")).toBe("Contact");
  });

  test("un chemin mal encodé (« /%E0 », ou coupé au milieu d'un « %C3%A9 ») ne fait pas tomber l'écran : la partie illisible reste écrite telle quelle", () => {
    expect(() => nomPage("/%E0")).not.toThrow();
    expect(nomPage("/%E0")).toBe("%E0");
    expect(nomPage("/%")).toBe("%");
    expect(nomPage("/categorie/%zz")).toBe("Rayon %zz");
    // Coupé à 200 signes par compter_vue : ce qui est entier reste décodé.
    expect(nomPage("/produit/caf%C3%A9-cr%C3")).toBe("Fiche café cr%C3");
    expect(nomPage("/categorie/r%C3%A9cepteurs-%C3%A9%C3")).toBe("Rayon récepteurs é%C3");
    expect(nomPage("/garantie-%E0-vie")).toBe("Garantie %E0 vie");
  });

  test("un caractère encodé hors UTF-8 valide (surrogat « %ED%A0%80 », forme trop longue « %C0%AF ») reste écrit tel quel", () => {
    expect(nomPage("/produit/a%ED%A0%80b")).toBe("Fiche a%ED%A0%80b");
    expect(nomPage("/produit/a%C0%AFb")).toBe("Fiche a%C0%AFb");
  });

  test("l'arabe, les caractères sur quatre octets et le « % » encodé sont décodés", () => {
    expect(nomPage("/produit/%D8%AD%D9%82%D9%8A%D8%A8%D8%A9")).toBe("Fiche حقيبة");
    expect(nomPage("/produit/valise-%F0%9F%A7%B3")).toBe("Fiche valise 🧳");
    expect(nomPage("/produit/50%25-cuir")).toBe("Fiche 50% cuir");
  });
});

describe("motCampagne : le mot d'une campagne, comme l'écrit la base", () => {
  test("« Soldes d'Été 2026 ! » → « soldes-d-ete-2026 »", () => {
    expect(motCampagne("Soldes d'Été 2026 !")).toBe("soldes-d-ete-2026");
  });

  test("les accents français sont retirés, la casse abaissée", () => {
    expect(motCampagne("Fête des Mères")).toBe("fete-des-meres");
    expect(motCampagne("Ça Déménage À Sfax")).toBe("ca-demenage-a-sfax");
    expect(motCampagne("Noël")).toBe("noel");
  });

  test("le tiret bas et les chiffres sont gardés ; les autres signes deviennent un seul tiret", () => {
    expect(motCampagne("black_friday 2026")).toBe("black_friday-2026");
    expect(motCampagne("Ramadan   --  Karim")).toBe("ramadan-karim");
  });

  test("pas de tiret au début ni à la fin", () => {
    expect(motCampagne("  -- Aïd !! -- ")).toBe("aid");
  });

  test("ce qui n'a aucune lettre latine donne un mot vide", () => {
    expect(motCampagne("")).toBe("");
    expect(motCampagne("!!! ???")).toBe("");
    expect(motCampagne("رمضان كريم")).toBe("");
  });

  test("60 signes au plus, jamais terminé par un tiret coupé", () => {
    const long = "Grande vente de la rentrée scolaire avec des remises exceptionnelles sur tout";
    const mot = motCampagne(long);
    expect(mot.length).toBeLessThanOrEqual(60);
    expect(mot.endsWith("-")).toBe(false);
    expect(mot.startsWith("grande-vente-de-la-rentree-scolaire")).toBe(true);
    expect(motCampagne(`${"a".repeat(59)} b`)).toBe("a".repeat(59));
  });

  test("idempotent : le mot déjà écrit ne change plus (la base le relit pareil)", () => {
    for (const t of ["Soldes d'Été 2026 !", "black_friday", "Fête des Mères", "x".repeat(80)]) {
      const mot = motCampagne(t);
      expect(motCampagne(mot)).toBe(mot);
    }
  });
});

describe("l'entonnoir", () => {
  const entonnoir = (autres: Partial<Parcours["entonnoir"]> = {}): Parcours["entonnoir"] => ({
    visiteurs: 1000, fiche: 600, panier: 120, commande: 60, commandee: 30, ...autres,
  });

  test("ETAPES : de la visite à la commande, dans l'ordre", () => {
    expect(ETAPES.map((e) => e.cle)).toEqual(["visiteurs", "fiche", "panier", "commande", "commandee"]);
    expect(ETAPES[4].nom).toBe("Ont commandé");
  });

  test("la plus grande perte : de la fiche au panier (80 % s'arrêtent)", () => {
    const p = plusGrandePerte(entonnoir());
    expect(p?.de).toBe("Ont vu une fiche");
    expect(p?.a).toBe("Ont ajouté au panier");
    expect(p?.part).toBeCloseTo(0.8, 10);
  });

  test("une étape de moins de 10 personnes n'est pas jugée (trop peu pour conclure)", () => {
    // panier → commande perdrait 100 %, mais le panier n'a que 9 personnes.
    const p = plusGrandePerte(entonnoir({ visiteurs: 100, fiche: 50, panier: 9, commande: 0, commandee: 0 }));
    expect(p).toEqual({ de: "Ont vu une fiche", a: "Ont ajouté au panier", part: 1 - 9 / 50 });
  });

  test("à égalité, la première étape l'emporte", () => {
    const p = plusGrandePerte({ visiteurs: 100, fiche: 50, panier: 25, commande: 20, commandee: 10 });
    expect(p).toEqual({ de: "Visiteurs", a: "Ont vu une fiche", part: 0.5 });
  });

  test("la dernière marche peut être la pire", () => {
    const p = plusGrandePerte({ visiteurs: 100, fiche: 90, panier: 80, commande: 70, commandee: 7 });
    expect(p).toEqual({ de: "Ont ouvert la commande", a: "Ont commandé", part: 0.9 });
  });

  test("moins de 10 visiteurs partout : rien à dire", () => {
    expect(plusGrandePerte({ visiteurs: 9, fiche: 5, panier: 2, commande: 1, commandee: 0 })).toBeNull();
    expect(plusGrandePerte({ visiteurs: 0, fiche: 0, panier: 0, commande: 0, commandee: 0 })).toBeNull();
  });

  test("personne ne s'arrête : la perte est nulle, pas négative", () => {
    const p = plusGrandePerte({ visiteurs: 10, fiche: 10, panier: 10, commande: 10, commandee: 10 });
    expect(p).toEqual({ de: "Visiteurs", a: "Ont vu une fiche", part: 0 });
  });
});

describe("la conversion : un taux seulement quand il veut dire quelque chose", () => {
  const r = (x: Partial<ResumeVisites>): ResumeVisites => ({ visiteurs: 800, vues: 2400, commandes: 39, pages_par_visite: 3, conversion: 0.0038, ...x });

  test("trois commandes suivies sur 39 : pas de « 0,4 % » en grand, et l'écran dit pourquoi", () => {
    expect(tauxQuiParle(r({}))).toBeNull();
    expect(tropPeuPourUnTaux(r({}))).toBe("3 visiteurs suivis jusqu'à la commande : trop peu pour un taux");
    expect(tropPeuPourUnTaux(r({ conversion: 0.0013 }))).toBe("1 visiteur suivi jusqu'à la commande : trop peu pour un taux");
    expect(tropPeuPourUnTaux(r({ conversion: 0 }))).toBe("aucune commande suivie par la mesure : pas de taux");
  });
  test("moins de cent visiteurs : trop tôt, même s'ils commandent", () => {
    expect(tauxQuiParle(r({ visiteurs: 40, conversion: 0.3 }))).toBeNull();
    expect(tropPeuPourUnTaux(r({ visiteurs: 40, conversion: 0.3 }))).toBe("trop peu de visiteurs pour un taux : il en faut 100");
    expect(tauxQuiParle(r({ visiteurs: 0, commandes: 0, conversion: null }))).toBeNull();
  });
  test("dix commandes suivies : le taux ; du monde et aucune commande : zéro, et c'est vrai", () => {
    expect(tauxQuiParle(r({ conversion: 0.0125 }))).toBe(0.0125);
    expect(tauxQuiParle(r({ commandes: 0, conversion: 0 }))).toBe(0);
  });
});
