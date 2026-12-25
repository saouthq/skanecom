import Link from "next/link";
import { Icone } from "./Icone";
import type { clientSession } from "@/lib/console/session";
import { CHAMPS_LEGAUX } from "@/lib/legal";
import { SUJET_OUVERTURE } from "@/lib/console/ouverture";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { etatTva } from "@/lib/tva";

/* ============================================================================
   LES PREMIERS PAS — en tête d'« Aujourd'hui » tant que la boutique est en
   préparation (revue de Luna n° 2, P7) : le commerçant neuf arrivait sur
   « Commandes : rien ici », la liste de ce qui restait à faire rangée dans
   Réglages. Ici, dans l'ordre où on les fait : chaque étape cochée d'elle-même
   quand elle est faite, chacune à un geste. Le plaisir d'abord (un article,
   une photo, voir sa vitrine), les papiers à la fin : une commerçante de
   l'alpha serait partie sur « RNE et matricule fiscal », la première étape
   d'alors (23/12). « Voir ma vitrine » l'ouvre à l'équipe d'un geste
   (public.gestion_ouvrir_pour_equipe) ; la dernière demande à SkanEcom
   d'ouvrir au public. La liste reste tant que ce n'est pas fait.
   ========================================================================== */

type Client = Awaited<ReturnType<typeof clientSession>>;
/** `envoi` : le geste s'envoie (POST) au lieu d'ouvrir une page. */
export type Etape = { cle: string; titre: string; detail: string; fait: boolean; href: string; geste: string; envoi?: boolean };

/** L'adresse du ticket « Demander l'ouverture », prérempli : catégorie, sujet, ce qui est demandé. */
export function demandeOuverture(slug: string): string {
  return `/gestion/${slug}/assistance/nouveau?${new URLSearchParams({
    categorie: "question",
    sujet: SUJET_OUVERTURE,
    texte: "Bonjour, ma boutique est prête : pouvez-vous la regarder, puis l'ouvrir au public ? Merci.",
    depuis: `/gestion/${slug}/aujourdhui`,
  })}`;
}

/** L'envoi qui ouvre la vitrine à l'équipe de la boutique, tant qu'elle est en préparation. */
export const ouvrirPourEquipe = (slug: string) => `/gestion/${slug}/apparence/ouvrir`;

export async function etapesPremiersPas(sb: Client, boutiqueId: string, slug: string, visible: boolean): Promise<Etape[]> {
  const [{ data: reglages }, { count: produits }, { count: rayons }, { data: theme }, { data: tickets }, { data: aChoisir }, { count: tauxPoses }] = await Promise.all([
    sb.from("reglages").select("cle, valeur").eq("boutique_id", boutiqueId),
    sb.from("produits").select("id", { count: "exact", head: true }).eq("boutique_id", boutiqueId).eq("publie", true),
    sb.from("categories").select("id", { count: "exact", head: true }).eq("boutique_id", boutiqueId),
    sb.from("themes").select("sections").eq("boutique_id", boutiqueId).maybeSingle(),
    sb.rpc("gestion_tickets", { p_boutique_id: boutiqueId, p_vue: "en_cours", p_limite: 200, p_decalage: 0 }),
    // Les rayons posés par le métier, pas encore choisis (« Homme › Chemises » chez qui ne vend que pour femmes).
    sb.rpc("gestion_rayons_a_choisir", { p_boutique_id: boutiqueId }),
    // Des articles qui portent déjà leur taux répondent à la question de la TVA (private.tva_dite).
    sb.from("produits").select("id", { count: "exact", head: true }).eq("boutique_id", boutiqueId).not("tva", "is", null),
  ]);
  const choisir = Array.isArray(aChoisir) && (aChoisir as { produits?: number }[]).some((c) => !c.produits);
  const r = new Map(((reglages ?? []) as { cle: string; valeur: unknown }[]).map((x) => [x.cle, x.valeur]));
  const texte = (cle: string) => { const v = r.get(cle); return typeof v === "string" && v.trim() !== "" ? v : null; };
  const manquants = CHAMPS_LEGAUX.filter((c) => !texte(c.cle)).map((c) => c.libelle);
  const sections = ((theme as { sections?: unknown } | null)?.sections ?? []) as { type?: string; image?: { chemin?: string } }[];
  const ouverture = Array.isArray(sections) && sections.some((s) => s?.type === "hero" && Boolean(s.image?.chemin));
  // « Peut-on ouvrir le colis ? » est sa propre question : y répondre ne règle pas les frais.
  const livraison = [...r.keys()].some((c) => c.startsWith("livraison.") && c !== "livraison.ouvrir_colis");
  // Elle ne se pose qu'à qui se fait payer au livreur, et ne se repose pas à qui a choisi de se taire (…_ne_pas_en_parler_est_une_reponse).
  const auLivreur = r.get("paiement.cod_actif") !== false && r.get("vitrine.site_vitrine") !== true;
  const ouvrirColis = r.get("livraison.ouvrir_colis");
  const demandee = (((tickets as { tickets?: { sujet: string }[] } | null)?.tickets) ?? []).some((t) => t.sujet === SUJET_OUVERTURE);
  const tva = r.get("catalogue.tva_defaut");
  const reponseTva = typeof tva === "string" ? tva : null;
  const tvaDite = reponseTva !== null || (tauxPoses ?? 0) > 0;
  const base = `/gestion/${slug}`;
  return [
    { cle: "produit", titre: "Votre premier article", fait: (produits ?? 0) > 0, href: `${base}/produits/nouveau`, geste: "Ajouter un article",
      detail: (produits ?? 0) ? `${produits} en vitrine.` : "Une photo, un nom, un prix : une minute suffit." },
    { cle: "apercu", titre: "Voir votre vitrine", fait: visible, href: ouvrirPourEquipe(slug), geste: "Voir ma vitrine", envoi: true,
      detail: visible ? "Ouverte à votre équipe : vous la voyez dans l'éditeur, vos visiteurs ont une page d'attente." : "Votre équipe et vous serez seuls à la voir ; vos visiteurs auront une page « Ouverture prochaine »." },
    { cle: "ouverture", titre: "La photo d'ouverture de l'accueil", fait: ouverture, href: `${base}/apparence?panneau=accueil`, geste: "La choisir",
      detail: "La première chose que voit un visiteur : une vraie photo de vos articles." },
    { cle: "rayons", titre: choisir ? "Ce que vous vendez" : "Deux rayons, au moins", fait: (rayons ?? 0) >= 2 && !choisir, href: `${base}/produits/rayons${choisir ? "#choisir" : ""}`,
      geste: choisir ? "Choisir mes rayons" : "Créer les rayons",
      detail: choisir ? "Vos rayons de départ vous attendent : gardez les vôtres, les autres s'en vont d'un geste."
        : (rayons ?? 0) >= 2 ? `${rayons} rayons : le menu de la vitrine et l'accueil s'en servent.`
        : rayons ? "Un seul pour l'instant : le menu de la vitrine et l'accueil s'en servent." : "Le menu de la vitrine et l'accueil s'en servent." },
    { cle: "contact", titre: "Un numéro pour vous joindre", fait: Boolean(texte("contact.whatsapp") || texte("contact.telephone")), href: `${base}/reglages/contact`, geste: "L'ajouter",
      detail: "WhatsApp ou téléphone : vos clients vous écrivent, le livreur vous appelle." },
    { cle: "livraison", titre: "Vos frais de livraison", fait: livraison, href: `${base}/reglages/livraison`, geste: "Les régler",
      detail: livraison ? "Réglés." : "Ce que paie le client, et votre délai : un prix pour toute la Tunisie, ou par région." },
    // La première question de qui n'a jamais acheté en ligne ; au bas du formulaire des tarifs, personne n'y répondait (clients N077).
    ...(auLivreur ? [{ cle: "colis", titre: "Peut-on ouvrir le colis avant de payer ?", fait: typeof ouvrirColis === "string", href: lienReglages(slug, "colis"), geste: "Répondre",
      detail: ouvrirColis === "oui" ? "Oui, devant le livreur : votre vitrine le dit." : ouvrirColis === "non" ? "Non, une fois payé : votre vitrine le dit."
        : typeof ouvrirColis === "string" ? "Vous n'en parlez pas sur la vitrine."
        : "Vos clients se le demandent avant leur première commande. Voyez avec votre livreur, puis dites oui, non, ou rien." }] : []),
    { cle: "legal", titre: "Vos informations légales", fait: manquants.length === 0, href: `${base}/reglages/legal`, geste: "Les remplir",
      detail: manquants.length ? `À la fin, avant d'ouvrir. Il manque : ${manquants.join(", ")}. Vous n'avez pas encore de matricule fiscal ou de RNE ? Dites-le à SkanEcom, on regarde avec vous.`
        : "Raison sociale, adresse, RNE, matricule fiscal, e-mail." },
    // Personne ne prévenait avant la première facture, partie sans TVA et qui ne se corrige plus (console N100).
    { cle: "tva", titre: "Facturez-vous la TVA ?", fait: tvaDite, href: lienReglages(slug, "tva"), geste: "Répondre",
      detail: tvaDite ? `${etatTva(reponseTva, tauxPoses ?? 0)}.`
        : "Oui ou non, à dire avant votre première facture : une facture faite ne se corrige plus. Votre comptable le sait." },
    { cle: "ouvrir", titre: "Ouvrir au public", fait: demandee, href: demandeOuverture(slug), geste: "Demander l'ouverture",
      detail: demandee ? "Demandé : SkanEcom regarde votre boutique, puis l'ouvre." : "SkanEcom regarde votre boutique avec vous, puis l'ouvre à tout le monde." },
  ];
}

export function PremiersPas({ etapes }: { etapes: Etape[] }) {
  const faites = etapes.filter((e) => e.fait).length;
  const suivante = etapes.find((e) => !e.fait);
  return (
    <section className="carte pp" aria-labelledby="pp-titre">
      <div className="pp-tete">
        <div>
          <h2 id="pp-titre">Vos premiers pas</h2>
          <p className="aide">Votre boutique se prépare : ses visiteurs ne la voient pas encore, vous ne pouvez rien casser. Voici ce qui la rend prête.</p>
        </div>
        <p className="pp-compte" aria-label={`${faites} étapes faites sur ${etapes.length}`}><b>{faites}</b>/{etapes.length}</p>
      </div>
      <div className="pp-jauge" aria-hidden="true"><span style={{ inlineSize: `${Math.round((faites / etapes.length) * 100)}%` }} /></div>
      <ol className="pp-etapes" role="list">
        {etapes.map((e) => (
          <li key={e.cle} className="pp-etape" data-fait={e.fait ? "" : undefined} data-suivante={e === suivante ? "" : undefined}>
            <span className="pp-coche" aria-hidden="true">{e.fait ? <Icone nom="coche" taille={14} /> : null}</span>
            <span className="pp-texte">
              <b>{e.titre}</b>
              <span className="aide">{e.detail}</span>
            </span>
            {e.fait ? <span className="sr-only">fait</span> : e.envoi ? (
              <form action={e.href} method="post">
                <button type="submit" className={e === suivante ? "btn btn-primaire btn-petit" : "btn btn-second btn-petit"}>{e.geste}</button>
              </form>
            ) : (
              <Link className={e === suivante ? "btn btn-primaire btn-petit" : "btn btn-second btn-petit"} href={e.href}>{e.geste}</Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
