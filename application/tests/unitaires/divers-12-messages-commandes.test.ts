import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { formatePrix } from "@/lib/prix";

/* Les messages de commande au client (migration 125400) : un SMS ou un
   message WhatsApp à chaque étape. Le texte (court : deux SMS accentués au
   plus), le détail d'une étape (le montant à préparer, le livreur), le
   modèle WhatsApp validé par Meta, puis un tour de la file. La base est un
   faux client de service, le réseau un faux `fetch` : rien ne sort. Le SMS
   passe par le vrai lib/sms/envoi (fournisseur Twilio, faux réseau). */

const ENV = ["SMS_ENVOI", "WHATSAPP_ENVOI", "NEXT_PUBLIC_SUPABASE_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

const vraiService = { ...(await import("@/lib/console/service")) };

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let reponses: Record<string, (args: Record<string, unknown>) => { data: unknown; error: { message: string } | null }> = {};

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return reponses[nom]?.(args) ?? { data: null, error: null };
    },
  }),
}));

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: Record<string, unknown> | null };
let appels: Appel[] = [];
let repondre: (a: Appel) => Response | Promise<Response> = () => new Response("{}", { status: 200 });
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const b = init?.body;
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: b instanceof URLSearchParams ? Object.fromEntries(b.entries()) : typeof b === "string" ? JSON.parse(b) : null,
  };
  appels.push(a);
  return repondre(a);
}) as typeof fetch;

const { detailMessage, envoyerMessagesCommandes, texteMessage } = await import("@/lib/messages/commandes");
type MessageDu = Parameters<typeof texteMessage>[0];

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  rpcs = [];
  reponses = {};
  appels = [];
  repondre = () => new Response("{}", { status: 200 });
  process.env.SMS_ENVOI = "twilio:AC123:jeton:+21670000000";
  process.env.WHATSAPP_ENVOI = "meta:1098765432:EAAG-jeton";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projet.supabase.co";
});

const message = (p: Partial<Omit<MessageDu, "commande">> & { commande?: Partial<MessageDu["commande"]> } = {}): MessageDu => {
  const { commande, ...reste } = p;
  return {
    id: 7,
    evenement: "recue",
    canal: "sms",
    a: "+21620123456",
    boutique: { id: "b-maymar", slug: "maymar", nom: "Maymar", hote: "maymar.tn" },
    ...reste,
    commande: {
      numero: "CMD-2026-00042", contact_nom: "Amel Ben Salah", total_millimes: 189000, mode_paiement: "cod",
      mode_livraison: "domicile", transporteur: null, numero_suivi: null, ...commande,
    },
  };
};

const ESP = " ";

describe("detailMessage — ce que le client doit savoir de plus", () => {
  test("commande reçue : le montant, écrit à la tunisienne (189,000 TND)", () => {
    expect(detailMessage(message())).toBe("189,000 TND");
  });
  test("un montant au-delà de mille dinars garde l'espace insécable des milliers", () => {
    expect(detailMessage(message({ commande: { total_millimes: 1249500 } }))).toBe(`1${ESP}249,500 TND`);
  });
  test("une commande réglée avec un avoir : rien à régler, pas « 0,000 TND »", () => {
    expect(detailMessage(message({ commande: { total_millimes: 0 } }))).toBe("rien à régler");
    expect(detailMessage(message({ evenement: "expediee", commande: { total_millimes: 0, transporteur: "Aramex", numero_suivi: null } }))).toBe("Aramex");
  });
  test("expédiée, payée à la livraison : le transporteur, le suivi, puis le montant à préparer", () => {
    const m = message({ evenement: "expediee", commande: { transporteur: "Aramex", numero_suivi: "AX123456" } });
    expect(detailMessage(m)).toBe("Aramex, suivi AX123456, 189,000 TND à la livraison");
  });
  test.each(["cod", "livraison", "a_la_livraison"])("le mode de paiement « %s » se règle à la porte : le montant est rappelé", (mode) => {
    expect(detailMessage(message({ evenement: "expediee", commande: { mode_paiement: mode } }))).toBe("189,000 TND à la livraison");
  });
  test("expédiée, payée en ligne : aucun montant à préparer", () => {
    const m = message({ evenement: "expediee", commande: { mode_paiement: "konnect", transporteur: "Intigo", numero_suivi: null } });
    expect(detailMessage(m)).toBe("Intigo");
  });
  test("expédiée, payée en ligne, sans transporteur ni suivi : rien à ajouter", () => {
    expect(detailMessage(message({ evenement: "expediee", commande: { mode_paiement: "konnect" } }))).toBe("");
  });
  test("une commande à retirer : « prête au retrait », sans montant ni livreur", () => {
    const m = message({ evenement: "expediee", commande: { mode_livraison: "retrait", transporteur: "Aramex" } });
    expect(detailMessage(m)).toBe("prête au retrait");
  });
  test("à retirer dans l'un des magasins : son nom, sinon sa ville", () => {
    const a = (magasin: { nom?: string; ville: string }) => message({ evenement: "expediee", commande: { mode_livraison: "retrait", magasin } });
    expect(detailMessage(a({ nom: "Magasin Gabès", ville: "Gabès" }))).toBe("prête au retrait, Magasin Gabès");
    expect(detailMessage(a({ ville: "Gabès" }))).toBe("prête au retrait, Gabès");
    expect(texteMessage(a({ nom: "Magasin Gabès", ville: "Gabès" }))).toContain("prête. Vous pouvez venir la retirer : Magasin Gabès.");
    expect(texteMessage(a({ ville: "Gabès" }))).toContain("venir la retirer : Gabès.");
  });
  test.each(["confirmee", "livree", "annulee"] as const)("« %s » : aucun détail", (evenement) => {
    expect(detailMessage(message({ evenement }))).toBe("");
  });
});

describe("annulée, ou reçue par quelqu'un d'autre (relecture du 25/12/2026)", () => {
  const sms = (commande: Partial<MessageDu["commande"]>, p: Partial<Omit<MessageDu, "commande">> = {}) => texteMessage(message({ evenement: "annulee", ...p, commande })).replace(/[\u00a0\u202f]/g, " ");
  const enRoute = { par: "boutique", motif: null, partie: true, cause: "jamais_arrivee" } as const;
  test("rien à ajouter : la phrase d'avant", () => {
    expect(sms({})).toBe("Maymar : commande CMD-2026-00042 annulée. Une question ? Répondez-nous.");
    expect(sms({ echange: true })).toBe("Maymar : votre échange CMD-2026-00042 est annulé. Une question ? Répondez-nous.");
  });
  test("le colis peut encore arriver : à refuser, pour une vente comme pour un échange (constats 1 et 13)", () => {
    expect(sms({ annulation: enRoute })).toBe("Maymar : commande CMD-2026-00042 annulée. Si le colis arrive quand même, refusez-le. Une question ? Répondez-nous.");
    expect(sms({ annulation: enRoute, echange: true })).toContain("votre échange CMD-2026-00042 est annulé. Si le colis arrive quand même, refusez-le.");
    expect(sms({ annulation: { ...enRoute, cause: "perdue" } })).not.toContain("refusez-le");
    expect(sms({ annulation: { par: "boutique", motif: null } })).not.toContain("refusez-le");
  });
  test("ce que devient son argent, et son avoir (constats 3 et 12)", () => {
    expect(sms({ payee_en_ligne: true })).toContain("annulée. Nous vous remboursons.");
    expect(sms({ remboursee: true })).toContain("Votre paiement en ligne vous a été remboursé.");
    expect(sms({ reglement: { regle_millimes: 40000 } as unknown as MessageDu["commande"]["reglement"] })).toContain("Nous vous rendons 40,000 TND.");
    expect(sms({ avance_rendue_millimes: 10000, reglement: { regle_millimes: 30000 } as unknown as MessageDu["commande"]["reglement"] })).toContain("Nous vous rendons le reste de votre argent.");
    expect(sms({ avoir_revenu_millimes: 107000 })).toContain("Les 107,000 TND de votre avoir sont revenus dessus.");
    // Passé de date : le SMS n'en dit rien, son e-mail et son compte l'expliquent.
    expect(sms({ avoir_revenu_millimes: 107000, avoir_arrete: true })).toBe("Maymar : commande CMD-2026-00042 annulée. Une question ? Répondez-nous.");
  });
  test("l'essentiel d'abord : « Répondez-nous » saute s'il coûte un SMS de plus", () => {
    const long = sms({ annulation: enRoute, payee_en_ligne: true });
    expect(long).toBe("Maymar : commande CMD-2026-00042 annulée. Si le colis arrive quand même, refusez-le. Nous vous remboursons.");
    expect(long.length).toBeLessThanOrEqual(134);
    // Un autre reçoit le colis : la même chose, et toujours deux SMS.
    const autre = sms({ annulation: enRoute, payee_en_ligne: true, autre_recoit: true });
    expect(autre).toBe("Maymar : commande CMD-2026-00042 annulée. Si le colis arrive quand même, faites-le refuser. Nous vous remboursons.");
    expect(autre.length).toBeLessThanOrEqual(134);
  });
  test("perdu par le livreur : plus rien à refuser", () => {
    expect(sms({ annulation: { ...enRoute, cause: "plus_voulue" }, colis_perdu: true })).toBe("Maymar : commande CMD-2026-00042 annulée. Une question ? Répondez-nous.");
  });
  test("un échange en route : qui rend l'autre pièce", () => {
    expect(sms({ echange: true, total_millimes: 0 }, { evenement: "expediee" })).toEndWith("Rendez-lui l'autre pièce.");
    expect(sms({ echange: true, total_millimes: 0, autre_recoit: true }, { evenement: "expediee" })).toEndWith("L'autre pièce est à lui rendre.");
    expect(sms({ echange: true, total_millimes: 0, autre_recoit: true, a_rendre: false }, { evenement: "expediee" })).not.toContain("pièce");
  });
  test("la personne qui reçoit règle le livreur (constat 9) ; l'avis, seulement à qui a un compte (constat 5)", () => {
    expect(sms({ autre_recoit: true, transporteur: "Aramex" }, { evenement: "expediee" })).toBe("Maymar : commande CMD-2026-00042 remise au livreur (Aramex, 189,000 TND à régler par la personne qui reçoit).");
    expect(sms({ compte: true }, { evenement: "livree", avis: true })).toContain("maymar.tn/compte");
    expect(sms({}, { evenement: "livree", avis: true })).toContain("maymar.tn/compte");
    expect(sms({ compte: false }, { evenement: "livree", avis: true })).not.toContain("/compte");
  });
});

describe("texteMessage — le SMS de chaque étape", () => {
  test("un appel manqué (clients N063b) : qui a appelé, pour quoi, où rappeler", () => {
    const boutique = { id: "b", slug: "khelil", nom: "Khelil Électricité", hote: null };
    const m = message({ evenement: "appel_manque", boutique: { ...boutique, telephone: "+21671234567" } });
    expect(detailMessage(m)).toBe("+216 71 234 567");
    expect(texteMessage(m)).toBe("Khelil Électricité vous a appelé pour la commande CMD-2026-00042, sans vous joindre. Rappelez-nous au +216 71 234 567.");
    expect(texteMessage(m).length).toBeLessThanOrEqual(134);
    // Sans téléphone dans ses réglages : on n'invente pas de numéro.
    expect(texteMessage(message({ evenement: "appel_manque", boutique }))).toBe("Khelil Électricité vous a appelé pour la commande CMD-2026-00042, sans vous joindre. Gardez votre téléphone près de vous.");
    expect(texteMessage(message({ evenement: "appel_manque", boutique, commande: { echange: true } }))).toContain("pour votre échange CMD-2026-00042");
  });
  test("reçue : le montant entre parenthèses et l'appel de confirmation annoncé", () => {
    expect(texteMessage(message())).toBe("Maymar : commande CMD-2026-00042 reçue (189,000 TND). Nous vous appelons pour la confirmer.");
  });
  test("confirmée", () => {
    expect(texteMessage(message({ evenement: "confirmee" }))).toBe("Maymar : commande CMD-2026-00042 confirmée. Nous la préparons.");
    // Un cadeau qu'il paie lui-même : sans e-mail, ce SMS est le seul à le lui rappeler.
    const cadeau = message({ evenement: "confirmee", commande: { je_paie: true } });
    expect(texteMessage(cadeau)).toBe("Maymar : commande CMD-2026-00042 confirmée. Vous payez 189,000 TND avant l'envoi.");
    expect(detailMessage(cadeau)).toBe("189,000 TND à payer avant l'envoi");
    expect(detailMessage(message({ evenement: "confirmee" }))).toBe("");
  });
  test("expédiée : remise au livreur, avec le détail entre parenthèses", () => {
    const m = message({ evenement: "expediee", commande: { transporteur: "First Delivery", numero_suivi: "FD-778899" } });
    expect(texteMessage(m)).toBe("Maymar : commande CMD-2026-00042 remise au livreur (First Delivery, suivi FD-778899, 189,000 TND à la livraison).");
  });
  test("expédiée sans rien à ajouter : pas de parenthèses vides", () => {
    expect(texteMessage(message({ evenement: "expediee", commande: { mode_paiement: "konnect" } }))).toBe("Maymar : commande CMD-2026-00042 remise au livreur.");
  });
  test("à retirer : prête, le client peut venir", () => {
    expect(texteMessage(message({ evenement: "expediee", commande: { mode_livraison: "retrait" } }))).toBe("Maymar : commande CMD-2026-00042 prête. Vous pouvez venir la retirer.");
  });
  test("livrée, avec l'invitation à l'avis : le lien vers le compte, sur le domaine de la boutique", () => {
    expect(texteMessage(message({ evenement: "livree", avis: true }))).toBe("Maymar : commande CMD-2026-00042 livrée. Merci. Votre avis nous aide : https://maymar.tn/compte");
  });
  test("livrée, sans invitation : le remerciement seul", () => {
    expect(texteMessage(message({ evenement: "livree" }))).toBe("Maymar : commande CMD-2026-00042 livrée. Merci de votre confiance.");
  });
  test("livrée avec invitation mais sans domaine : pas de lien cassé, le remerciement seul", () => {
    const m = message({ evenement: "livree", avis: true, boutique: { id: "b", slug: "b", nom: "Maymar", hote: null } });
    expect(texteMessage(m)).toBe("Maymar : commande CMD-2026-00042 livrée. Merci de votre confiance.");
  });
  test("une commande retirée au magasin : « retirée », jamais « livrée » (comme partout ailleurs pour un retrait)", () => {
    const m = message({ evenement: "livree", commande: { mode_livraison: "retrait" } });
    expect(texteMessage(m)).toBe("Maymar : commande CMD-2026-00042 retirée. Merci de votre confiance.");
    expect(texteMessage(m)).not.toContain("livrée");
    expect(texteMessage({ ...m, avis: true })).toBe("Maymar : commande CMD-2026-00042 retirée. Merci. Votre avis nous aide : https://maymar.tn/compte");
  });
  test("aucun point d'exclamation dans les SMS (charte §4, en tête de fr.ts)", () => {
    const etapes = ["recue", "confirmee", "expediee", "livree", "annulee"] as const;
    for (const evenement of etapes) {
      for (const mode_livraison of ["domicile", "retrait"]) {
        for (const avis of [false, true]) expect(texteMessage(message({ evenement, avis, commande: { mode_livraison } }))).not.toContain("!");
      }
    }
  });
  test("annulée", () => {
    expect(texteMessage(message({ evenement: "annulee" }))).toBe("Maymar : commande CMD-2026-00042 annulée. Une question ? Répondez-nous.");
  });
  test("un nom de boutique de plus de 24 caractères est coupé à 23, sans espace avant « … »", () => {
    const m = message({ evenement: "confirmee", boutique: { id: "b", slug: "b", nom: "Maroquinerie et Bagages de Sousse", hote: null } });
    expect(texteMessage(m)).toStartWith("Maroquinerie et Bagages… : commande");
    const m2 = message({ evenement: "confirmee", boutique: { id: "b", slug: "b", nom: "Maison du Voyage Tunis  Centre", hote: null } });
    expect(texteMessage(m2)).toStartWith("Maison du Voyage Tunis… :");
  });
  test("un nom de 24 caractères est gardé entier", () => {
    const m = message({ evenement: "confirmee", boutique: { id: "b", slug: "b", nom: "Bagagerie de la Médina A", hote: null } });
    expect(texteMessage(m)).toStartWith("Bagagerie de la Médina A : commande");
  });
  test("chaque étape tient en deux SMS accentués (2 × 67 caractères) pour une commande ordinaire", () => {
    const boutique = { id: "b", slug: "b", nom: "Maroquinerie et Bagages de Sousse", hote: "maroquinerie-sousse.tn" };
    const cas: MessageDu[] = [
      message({ boutique, commande: { total_millimes: 1249000 } }),
      message({ boutique, evenement: "confirmee" }),
      message({ boutique, evenement: "expediee", commande: { transporteur: "Aramex", numero_suivi: "AX12345678" } }),
      message({ boutique, evenement: "expediee", commande: { mode_livraison: "retrait" } }),
      message({ boutique, evenement: "livree", avis: true }),
      message({ boutique, evenement: "livree", avis: true, commande: { mode_livraison: "retrait" } }),
      message({ boutique, evenement: "annulee" }),
    ];
    for (const m of cas) expect(texteMessage(m).length).toBeLessThanOrEqual(134);
  });
});

describe("envoyerMessagesCommandes — un tour de la file", () => {
  const file = (messages: MessageDu[]) => { reponses.messages_commandes_file = () => ({ data: messages, error: null }); };
  const notes = () => rpcs.filter((r) => r.nom === "messages_commandes_noter").map((r) => r.args);

  test("la file est lue pour la boutique donnée, dix messages au plus", async () => {
    file([]);
    expect(await envoyerMessagesCommandes("b-maymar")).toBe(0);
    expect(rpcs[0]).toEqual({ nom: "messages_commandes_file", args: { p_boutique_id: "b-maymar", p_limite: 10 } });
  });

  test("sans boutique (ou null) : toute la file", async () => {
    file([]);
    await envoyerMessagesCommandes();
    await envoyerMessagesCommandes(null);
    expect(rpcs.map((r) => r.args.p_boutique_id)).toEqual([null, null]);
  });

  test("une file illisible (erreur, ou autre chose qu'une liste) : zéro envoi, rien ne part", async () => {
    reponses.messages_commandes_file = () => ({ data: null, error: { message: "permission denied" } });
    expect(await envoyerMessagesCommandes()).toBe(0);
    reponses.messages_commandes_file = () => ({ data: { pas: "une liste" }, error: null });
    expect(await envoyerMessagesCommandes()).toBe(0);
    expect(appels).toHaveLength(0);
  });

  test("un SMS part par le fournisseur de SMS, au numéro du client, et il est noté parti", async () => {
    file([message()]);
    expect(await envoyerMessagesCommandes()).toBe(1);
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toStartWith("https://api.twilio.com/");
    expect(appels[0].corps).toMatchObject({ To: "+21620123456", Body: texteMessage(message()) });
    expect(notes()).toEqual([{ p_id: 7, p_ok: true, p_erreur: null }]);
  });

  test("le SMS est journalisé au nom de la boutique, sujet « Commande <numéro> : <étape> »", async () => {
    file([message({ evenement: "confirmee" })]);
    await envoyerMessagesCommandes();
    expect(rpcs.find((r) => r.nom === "console_noter_envoi")?.args).toMatchObject({
      p_expediteur: "Maymar", p_boutique_id: "b-maymar", p_sujet: "Commande CMD-2026-00042 : confirmee", p_nature: "commande",
    });
  });

  test("la boutique répond encore pendant l'envoi : un tour de plus, aussitôt", async () => {
    let tours = 0;
    reponses.messages_commandes_file = () => ({ data: tours++ < 2 ? [message()] : [], error: null });
    reponses.messages_commandes_noter = () => ({ data: tours === 1, error: null });
    expect(await envoyerMessagesCommandes()).toBe(2);
    expect(tours).toBe(2);
  });

  test("un SMS manqué reste dans la file, avec sa raison ; il n'est pas compté", async () => {
    file([message()]);
    repondre = () => new Response("", { status: 503 });
    expect(await envoyerMessagesCommandes()).toBe(0);
    expect(notes()).toEqual([{ p_id: 7, p_ok: false, p_erreur: "Twilio : HTTP 503" }]);
  });

  test("WhatsApp : le modèle validé de l'étape, en français, avec la boutique, le numéro et le détail", async () => {
    file([message({ canal: "whatsapp", a: "+216 20 123 456" })]);
    expect(await envoyerMessagesCommandes()).toBe(1);
    expect(appels[0].url).toBe("https://graph.facebook.com/v21.0/1098765432/messages");
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].entetes.authorization).toBe("Bearer EAAG-jeton");
    expect(appels[0].corps).toEqual({
      messaging_product: "whatsapp",
      to: "21620123456",
      type: "template",
      template: {
        name: "commande_recue",
        language: { code: "fr" },
        components: [{ type: "body", parameters: [
          { type: "text", text: "Maymar" }, { type: "text", text: "CMD-2026-00042" }, { type: "text", text: "189,000 TND" },
        ] }],
      },
    });
    expect(notes()).toEqual([{ p_id: 7, p_ok: true, p_erreur: null }]);
  });

  test("WhatsApp sans détail à donner : un tiret, jamais un paramètre vide (Meta le refuse)", async () => {
    file([message({ canal: "whatsapp", evenement: "annulee" })]);
    await envoyerMessagesCommandes();
    const corps = appels[0].corps as { template: { name: string; components: { parameters: { text: string }[] }[] } };
    expect(corps.template.name).toBe("commande_annulee");
    expect(corps.template.components[0].parameters[2].text).toBe("—");
  });

  test("WhatsApp : le nom entier de la boutique part dans le modèle (pas de coupe à 24)", async () => {
    const boutique = { id: "b", slug: "b", nom: "Maroquinerie et Bagages de Sousse", hote: null };
    file([message({ canal: "whatsapp", evenement: "confirmee", boutique })]);
    await envoyerMessagesCommandes();
    const corps = appels[0].corps as { template: { components: { parameters: { text: string }[] }[] } };
    expect(corps.template.components[0].parameters[0].text).toBe("Maroquinerie et Bagages de Sousse");
  });

  test("le jeton peut contenir des « : » : tout ce qui suit l'identifiant du numéro est le jeton", async () => {
    process.env.WHATSAPP_ENVOI = "  meta:1098765432:EAAG:avec:deux-points ";
    file([message({ canal: "whatsapp" })]);
    await envoyerMessagesCommandes();
    expect(appels[0].entetes.authorization).toBe("Bearer EAAG:avec:deux-points");
  });

  test("l'identifiant du numéro est encodé dans l'adresse", async () => {
    process.env.WHATSAPP_ENVOI = "meta:12/34:jeton";
    file([message({ canal: "whatsapp" })]);
    await envoyerMessagesCommandes();
    expect(appels[0].url).toBe("https://graph.facebook.com/v21.0/12%2F34/messages");
  });

  test.each([
    ["absent", undefined],
    ["vide", ""],
    ["un autre fournisseur", "twilio:1098765432:jeton"],
    ["sans jeton", "meta:1098765432"],
    ["sans identifiant", "meta::jeton"],
  ])("WhatsApp sans clé valable (%s) : rien ne part, la file note pourquoi", async (_cas, valeur) => {
    if (valeur === undefined) delete process.env.WHATSAPP_ENVOI;
    else process.env.WHATSAPP_ENVOI = valeur;
    file([message({ canal: "whatsapp" })]);
    expect(await envoyerMessagesCommandes()).toBe(0);
    expect(appels).toHaveLength(0);
    expect(notes()).toEqual([{ p_id: 7, p_ok: false, p_erreur: "WhatsApp : pas de clé (WHATSAPP_ENVOI « meta:<id du numéro>:<jeton> »)" }]);
  });

  test("Meta refuse : « WhatsApp : HTTP 400 » est noté", async () => {
    file([message({ canal: "whatsapp" })]);
    repondre = () => new Response("{}", { status: 400 });
    expect(await envoyerMessagesCommandes()).toBe(0);
    expect(notes()).toEqual([{ p_id: 7, p_ok: false, p_erreur: "WhatsApp : HTTP 400" }]);
  });

  test("une panne réseau pendant un envoi ne lève pas : le message est noté manqué (300 caractères au plus) et la file continue", async () => {
    file([message({ id: 1, canal: "whatsapp" }), message({ id: 2 })]);
    let n = 0;
    repondre = () => {
      n += 1;
      if (n === 1) throw new Error(`réseau coupé ${"x".repeat(500)}`);
      return new Response("{}", { status: 201 });
    };
    expect(await envoyerMessagesCommandes()).toBe(1);
    const [premier, second] = notes();
    expect(premier.p_id).toBe(1);
    expect(premier.p_ok).toBe(false);
    expect(String(premier.p_erreur)).toStartWith("Error: réseau coupé");
    expect(String(premier.p_erreur)).toHaveLength(300);
    expect(second).toEqual({ p_id: 2, p_ok: true, p_erreur: null });
  });

  test("livrée : l'invitation à l'avis est demandée une fois par boutique, et le lien part dans le SMS", async () => {
    reponses.avis_invitation = () => ({ data: true, error: null });
    file([message({ id: 1, evenement: "livree" }), message({ id: 2, evenement: "livree", commande: { numero: "CMD-2026-00043" } })]);
    expect(await envoyerMessagesCommandes()).toBe(2);
    expect(rpcs.filter((r) => r.nom === "avis_invitation")).toEqual([{ nom: "avis_invitation", args: { p_boutique_id: "b-maymar" } }]);
    expect(appels.map((a) => a.corps?.Body)).toEqual([
      "Maymar : commande CMD-2026-00042 livrée. Merci. Votre avis nous aide : https://maymar.tn/compte",
      "Maymar : commande CMD-2026-00043 livrée. Merci. Votre avis nous aide : https://maymar.tn/compte",
    ]);
  });

  test("livrée, invitation coupée (ou réponse autre que true) : le remerciement seul", async () => {
    reponses.avis_invitation = () => ({ data: "oui", error: null });
    file([message({ evenement: "livree" })]);
    await envoyerMessagesCommandes();
    expect(appels[0].corps?.Body).toBe("Maymar : commande CMD-2026-00042 livrée. Merci de votre confiance.");
  });

  test("deux boutiques dans le même tour : chacune son réglage d'invitation", async () => {
    reponses.avis_invitation = (args) => ({ data: args.p_boutique_id === "b-maymar", error: null });
    const autre = { id: "b-autre", slug: "autre", nom: "Dar Alia", hote: "daralia.tn" };
    file([message({ id: 1, evenement: "livree" }), message({ id: 2, evenement: "livree", boutique: autre })]);
    await envoyerMessagesCommandes();
    expect(rpcs.filter((r) => r.nom === "avis_invitation").map((r) => r.args.p_boutique_id)).toEqual(["b-maymar", "b-autre"]);
    expect(appels[0].corps?.Body).toContain("https://maymar.tn/compte");
    expect(appels[1].corps?.Body).toBe("Dar Alia : commande CMD-2026-00042 livrée. Merci de votre confiance.");
  });

  test("les autres étapes ne demandent pas le réglage d'invitation", async () => {
    file([message({ evenement: "recue" }), message({ evenement: "annulee" })]);
    await envoyerMessagesCommandes();
    expect(rpcs.some((r) => r.nom === "avis_invitation")).toBe(false);
  });

  test("les messages partent dans l'ordre de la file, et le compte dit combien sont partis", async () => {
    file([message({ id: 1 }), message({ id: 2, canal: "whatsapp", evenement: "confirmee" }), message({ id: 3, evenement: "annulee" })]);
    expect(await envoyerMessagesCommandes()).toBe(3);
    expect(notes().map((n) => n.p_id)).toEqual([1, 2, 3]);
    expect(appels.map((a) => new URL(a.url).hostname)).toEqual(["api.twilio.com", "graph.facebook.com", "api.twilio.com"]);
  });
});

test("le montant du message est celui de lib/prix (une seule façon d'écrire un prix)", () => {
  expect(detailMessage(message({ commande: { total_millimes: 75500 } }))).toBe(formatePrix(75500));
});

describe("un échange, une commande changée", () => {
  const e = (evenement: MessageDu["evenement"], c: Partial<MessageDu["commande"]> = {}, hote: string | null = "maymar.tn") =>
    texteMessage(message({ evenement, boutique: { id: "b", slug: "maymar", nom: "Maymar", hote }, commande: { echange: true, total_millimes: 0, ...c } }));
  test("chaque étape de l'échange se dit échange, et l'autre pièce se rend au livreur", () => {
    expect(e("confirmee")).toBe("Maymar : votre échange CMD-2026-00042 est enregistré. La nouvelle pièce vous est réservée.");
    expect(e("expediee")).toBe("Maymar : votre échange CMD-2026-00042 est remis au livreur. Rendez-lui l'autre pièce.");
    expect(e("expediee", { a_rendre: true })).toEndWith("Rendez-lui l'autre pièce.");
    // Gardée, ou déjà rapportée : il n'a rien à rendre (dernière relecture de la facture simple).
    expect(e("expediee", { a_rendre: false })).toBe("Maymar : votre échange CMD-2026-00042 est remis au livreur.");
    expect(e("expediee", { transporteur: "Aramex" })).toContain("(Aramex)");
    expect(e("expediee", { mode_livraison: "retrait" })).toContain("est prêt. Vous pouvez venir le chercher.");
    expect(e("livree")).toContain("est fait. Merci.");
    expect(e("annulee")).toContain("est annulé");
    expect(e("modifiee")).toBe("Maymar : votre échange CMD-2026-00042 a changé. Détail : https://maymar.tn/suivi");
    expect(e("modifiee", {}, null)).toContain("Répondez-nous.");
  });
  test("changée par la boutique : le nouveau total, et où le lire", () => {
    expect(texteMessage(message({ evenement: "modifiee" }))).toBe("Maymar : nous avons modifié votre commande CMD-2026-00042 (total 189,000 TND). Détail : https://maymar.tn/suivi");
    expect(texteMessage(message({ evenement: "modifiee", boutique: { id: "b", slug: "m", nom: "Maymar", hote: null } }))).toContain("Une question ? Répondez-nous.");
  });
});

/* Trois réglages éteints d'office (…_messages_en_plus ; alpha, clients N063, N071). */
describe("ce que le téléphone n'apprenait pas : un retard, un colis revenu, une réponse", () => {
  const an = new Date().getUTCFullYear();
  const avecTel = { id: "b-maymar", slug: "maymar", nom: "Maymar", hote: "maymar.tn", telephone: "+21671000000" };
  const lit = (p: Parameters<typeof message>[0]) => texteMessage(message(p)).replace(/[\u00a0\u202f]/g, " ");
  test("en retard : la date annoncée, où joindre la boutique, et rien à craindre s'il l'a déjà", () => {
    expect(lit({ evenement: "retard", detail: { arrivee: `${an}-01-22` }, boutique: avecTel })).toBe("Maymar : votre colis CMD-2026-00042, prévu le 22 janvier, est en retard. Nous joindre : +216 71 000 000. Déjà reçu ? Oubliez ce message.");
    expect(lit({ evenement: "retard" })).toBe("Maymar : votre colis CMD-2026-00042 est en retard. Déjà reçu ? Oubliez ce message.");
  });
  test("revenu sans avoir été livré, ou perdu", () => {
    expect(lit({ evenement: "refusee", boutique: avecTel })).toBe("Maymar : votre colis CMD-2026-00042 n'a pas pu être livré, il revient chez nous. Appelez-nous au +216 71 000 000 pour la suite.");
    expect(lit({ evenement: "refusee", commande: { colis_perdu: true } })).toBe("Maymar : le livreur a perdu votre colis CMD-2026-00042. Une question ? Répondez-nous.");
  });
  test("la réponse, telle qu'écrite ; trop longue, coupée, et où entendre la suite", () => {
    expect(lit({ evenement: "reponse", detail: { reponse: "Il passe demain.\nMerci de votre patience." }, boutique: avecTel })).toBe("Maymar, commande CMD-2026-00042 : Il passe demain. Merci de votre patience.");
    const long = lit({ evenement: "reponse", detail: { reponse: "Bonjour, ".repeat(60) }, boutique: avecTel });
    expect(long).toEndWith("… La suite au +216 71 000 000.");
    expect(long.length).toBeLessThan(270);
    expect(lit({ evenement: "reponse", detail: { reponse: "Bonjour, ".repeat(60) } })).toEndWith("…");
    expect(lit({ evenement: "reponse" })).toBe("Maymar, commande CMD-2026-00042 : ");
  });
});
