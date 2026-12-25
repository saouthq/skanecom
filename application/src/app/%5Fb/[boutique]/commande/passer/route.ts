import { cookies } from "next/headers";
import { chargeCadre } from "@/lib/boutique";
import { refusFermee } from "@/lib/boutique-non-servie";
import { clientAcheteur } from "@/lib/supabase-acheteur";
import { memeOrigine } from "@/lib/origine";
import { cookieDeCommande, origineDeLEnvoi, renvoiFerme } from "@/lib/commande-envoyee";
import { COOKIE_COMMANDE, NUMERO_DEVIS, SAISIE_CODE, raisonDe, type Raison, type ReponsePasser } from "@/lib/commande";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { enFond } from "@/lib/gestion/skanfact";
import { ouvrirPourCommande, regleAEcheance } from "@/lib/paiement/commande";
import { clientService } from "@/lib/console/service";
import { ipDuVisiteur, verifierTurnstile } from "@/lib/turnstile";
import { empreinteVisiteur } from "@/lib/empreinte";
import { tourNotifications } from "@/lib/notifications";
import { t } from "@/lib/i18n";

/* ============================================================================
   PASSER COMMANDE — la page envoie le panier, le contact, l'adresse et le
   total qu'elle a affiché ; public.passer_commande recalcule tout et décide.

   · Même origine exigée : un site tiers ne fait pas commander à votre place.
   · La session de l'acheteur (connexion par code SMS) est lue dans ses
     cookies : la base sait alors à quel compte rattacher la commande. Sans
     session, la commande part en invité — si la boutique l'autorise.
   · Réussite : « numéro.jeton » dans un cookie HttpOnly, limité à
     /commande, pour la page de fin. Le jeton n'apparaît dans aucune adresse.
   · Contre les robots (audit du 07/12, …_audit_abus) : Turnstile quand la
     plateforme a ses clés, puis un passage demandé à la base avec
     l'empreinte du visiteur (son adresse signée, jamais l'adresse). La base
     exige ce passage de tout appel par l'API : appeler passer_commande en
     direct ne contourne ni l'anti-robots ni la limite de commandes par
     visiteur (réglage commande.max_par_visiteur). L'acceptation d'un devis,
     rédigé par l'équipe pour ce client, n'en a pas besoin.
   ========================================================================== */

export const dynamic = "force-dynamic";

const STATUTS: Partial<Record<Raison, number>> = {
  compte: 401, bloque: 403, en_attente: 429, stock: 409, total: 409, cle: 409,
  devis: 404, expire: 410, deja: 409, module: 404, code: 409,
  essais: 429, passage: 403, quantite: 422, robot: 422,
};

function reponse(corps: ReponsePasser, statut = 200): Response {
  return Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });
}

type Corps = {
  cle?: unknown;
  lignes?: unknown;
  contact?: unknown;
  livraison?: unknown;
  total?: unknown;
  note?: unknown;
  /** Accepter un devis (module devis) : la commande aux prix du devis. */
  devis?: unknown;
  /** « express » : l'achat express d'une fiche (le panier n'est pas vidé). */
  origine?: unknown;
  /** Le code promo tapé (module promotions). */
  code?: unknown;
  /** « konnect » : payer en ligne (module paiement_en_ligne, migration …_konnect). */
  paiement?: unknown;
  /** La facture au nom d'une société (réglage commande.facture_societe, migration …_facturation_commande). */
  facturation?: unknown;
  /** Le jeton de Turnstile (lib/turnstile-navigateur.ts), quand la plateforme a ses clés. */
  turnstile?: unknown;
};

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "inconnue", message: "Origine refusée" }, 403);
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  const corps = (await req.json().catch(() => null)) as Corps | null;
  // Elle ne prend plus de commandes. Celle-ci est peut-être déjà passée (réponse perdue, la même clé revient) : on le dit alors,
  // jamais « rien n'a été commandé ». 503 quand on ne sait pas : la page garde sa clé et redemande.
  const ferme = async () => {
    const passee = await renvoiFerme(boutique, corps);
    if (!passee || passee === "panne") return reponse(await refusFermee(boutique, true), passee ? 503 : 409);
    (await cookies()).set(cookieDeCommande(req, passee, origineDeLEnvoi(corps, true)));
    return reponse({ ok: true, numero: passee.numero });
  };
  if (!cadre) return ferme();

  if (!corps || typeof corps.cle !== "string" || typeof corps.total !== "number") {
    return reponse({ ok: false, raison: "panier", message: "Commande illisible" }, 400);
  }

  const magasin = await cookies();
  const sb = await clientAcheteur();

  const devis = typeof corps.devis === "string" && NUMERO_DEVIS.test(corps.devis) ? corps.devis : null;
  // Turnstile (les clés de la plateforme posées) : un acheteur que Cloudflare n'a pas vérifié ne commande pas.
  if (!devis && !(await verifierTurnstile(corps.turnstile, ipDuVisiteur(req)))) {
    return reponse({ ok: false, raison: "robot", message: t.commande.robot }, 422);
  }
  // La facture demandée : relue par la base avant la commande (un champ mal
  // rempli se corrige sans qu'une commande soit déjà passée).
  const facturation = cadre.factureSociete && corps.facturation && typeof corps.facturation === "object" ? corps.facturation : null;
  if (facturation) {
    const { error: illisible } = await sb.rpc("facturation_lisible", { p_facturation: facturation });
    if (illisible) return reponse({ ok: false, raison: "facturation", message: illisible.message }, 422);
  }
  // Le passage de cette commande, qui porte l'empreinte du visiteur (la base y compte ses commandes de l'heure).
  let passage: string | null = null;
  if (!devis) {
    const { data: p, error: refus } = await clientService().rpc("commande_passage", {
      p_boutique_id: cadre.boutique.id, p_empreinte: await empreinteVisiteur(req, "commande"),
    });
    if (refus?.hint === "boutique") return ferme();
    if (refus || typeof p !== "string") {
      console.error(`commande_passage (${boutique}) : ${refus?.code ?? ""} ${refus?.message ?? "passage absent"}`);
      return reponse({ ok: false, raison: "inconnue", message: "Erreur du serveur" }, 500);
    }
    passage = p;
  }
  const { data, error } = devis
    ? await sb.rpc("accepter_devis", {
        p_boutique_id: cadre.boutique.id,
        p_numero: devis,
        p_cle_idempotence: corps.cle,
        p_contact: corps.contact ?? {},
        p_livraison: corps.livraison ?? {},
      })
    : await sb.rpc("passer_commande", {
        p_boutique_id: cadre.boutique.id,
        p_cle_idempotence: corps.cle,
        p_lignes: corps.lignes ?? [],
        p_contact: corps.contact ?? {},
        p_livraison: corps.livraison ?? {},
        p_total_attendu_millimes: Math.round(corps.total),
        p_note: typeof corps.note === "string" ? corps.note : null,
        p_code: typeof corps.code === "string" && SAISIE_CODE.test(corps.code) ? corps.code : null,
        p_passage: passage,
      });
  if (error) {
    const raison = raisonDe(error.hint);
    // Suspendue ou fermée pendant qu'elle commandait : la page le dit, et qui joindre (alpha, console N126).
    if (raison === "boutique") return ferme();
    // Un refus prévu porte un message écrit pour l'acheteur (la base le
    // rédige) ; une erreur imprévue reste dans le journal du serveur.
    if (raison === "inconnue") {
      console.error(`${devis ? "accepter_devis" : "passer_commande"} (${boutique}) : ${error.code} ${error.message}`);
      return reponse({ ok: false, raison, message: "Erreur du serveur" }, 500);
    }
    return reponse({ ok: false, raison, message: error.message }, STATUTS[raison] ?? 422);
  }

  const resultat = data as { numero: string; jeton: string; rejouee?: boolean };
  if (facturation && !resultat.rejouee) {
    const { error: refus } = await sb.rpc("vitrine_demander_facture", {
      p_boutique_id: cadre.boutique.id, p_numero: resultat.numero, p_jeton: resultat.jeton, p_facturation: facturation,
    });
    // Relue juste avant : un refus ici ne défait pas la commande, l'équipe peut la noter.
    if (refus) console.error(`vitrine_demander_facture (${boutique}, ${resultat.numero}) : ${refus.message}`);
  }
  // Les e-mails de la commande (au client, à l'équipe), si la boutique les a réglés : en fond.
  if (!resultat.rejouee && cadre) enFond(envoyerCourrielsCommandes(cadre.boutique.id));
  if (!resultat.rejouee && cadre) enFond(envoyerMessagesCommandes(cadre.boutique.id));
  if (!resultat.rejouee && cadre) enFond(tourNotifications(cadre.boutique.id));
  const securise = (req.headers.get("origin") ?? "").startsWith("https:");
  const origine = devis ? ".devis" : corps.origine === "express" ? ".express" : "";
  magasin.set(COOKIE_COMMANDE, `${resultat.numero}.${resultat.jeton}${origine}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: securise,
    path: "/commande",
    maxAge: 60 * 60 * 24 * 30,
  });
  // Payer en ligne : le paiement s'ouvre chez Konnect, l'acheteur y part.
  // Konnect muet : la commande reste passée, à la livraison (D14). Une
  // boutique sans paiement à la livraison ouvre toujours le paiement en ligne,
  // sauf à qui règle à échéance (il peut le choisir, il n'y est pas forcé).
  if (cadre.konnectActif && ((corps.paiement === "konnect" && !devis)
    || (!cadre.livraison.cod && !(await regleAEcheance(cadre.boutique.id, resultat.numero, resultat.jeton))))) {
    const origineVitrine = req.headers.get("origin") ?? new URL(req.url).origin;
    const o = await ouvrirPourCommande({
      boutiqueId: cadre.boutique.id, nomBoutique: cadre.boutique.nom, numero: resultat.numero, jeton: resultat.jeton, origine: origineVitrine,
    });
    return reponse(o.ok ? { ok: true, numero: resultat.numero, payer: o.adresse } : { ok: true, numero: resultat.numero, paiement: "indisponible" });
  }
  return reponse({ ok: true, numero: resultat.numero });
}
