import Link from "next/link";
import { Icone } from "./Icone";
import type { clientSession } from "@/lib/console/session";
import { CHAMPS_LEGAUX } from "@/lib/legal";

/* ============================================================================
   LES PREMIERS PAS — en tête d'« Aujourd'hui » tant que la boutique est en
   préparation (revue de Luna n° 2, P7) : le commerçant neuf arrivait sur
   « Commandes : rien ici », la liste de ce qui restait à faire rangée dans
   Réglages. Ici, dans l'ordre où on les fait : chaque étape cochée d'elle-même
   quand elle est faite, chacune à un geste. La dernière demande à SkanEcom
   d'ouvrir la vitrine à l'équipe (l'aperçu en direct de l'éditeur, P3).
   ========================================================================== */

type Client = Awaited<ReturnType<typeof clientSession>>;
export type Etape = { cle: string; titre: string; detail: string; fait: boolean; href: string; geste: string };

/** Le sujet du ticket « Demander l'aperçu » : un ticket ouvert de ce nom coche l'étape. */
export const SUJET_APERCU = "Ouvrir ma vitrine à l'équipe (aperçu)";

/** L'adresse du ticket « Demander l'aperçu », prérempli : catégorie, sujet, ce qui est demandé. */
export function demandeApercu(slug: string): string {
  return `/gestion/${slug}/assistance/nouveau?${new URLSearchParams({
    categorie: "question",
    sujet: SUJET_APERCU,
    texte: "Bonjour, je prépare ma boutique et j'aimerais voir ma vitrine dans l'éditeur pendant que je la règle : pouvez-vous l'ouvrir pour l'équipe seulement (les visiteurs gardent la page d'attente) ? Merci.",
    depuis: `/gestion/${slug}/apparence`,
  })}`;
}

/** La demande d'aperçu est-elle déjà partie (un ticket en cours de ce nom) ? */
export async function apercuDemande(sb: Client, boutiqueId: string): Promise<boolean> {
  const { data } = await sb.rpc("gestion_tickets", { p_boutique_id: boutiqueId, p_vue: "en_cours", p_limite: 200, p_decalage: 0 });
  return (((data as { tickets?: { sujet: string }[] } | null)?.tickets) ?? []).some((t) => t.sujet === SUJET_APERCU);
}

export async function etapesPremiersPas(sb: Client, boutiqueId: string, slug: string): Promise<Etape[]> {
  const [{ data: reglages }, { count: produits }, { count: rayons }, { data: theme }, { data: tickets }] = await Promise.all([
    sb.from("reglages").select("cle, valeur").eq("boutique_id", boutiqueId),
    sb.from("produits").select("id", { count: "exact", head: true }).eq("boutique_id", boutiqueId).eq("publie", true),
    sb.from("categories").select("id", { count: "exact", head: true }).eq("boutique_id", boutiqueId),
    sb.from("themes").select("sections").eq("boutique_id", boutiqueId).maybeSingle(),
    sb.rpc("gestion_tickets", { p_boutique_id: boutiqueId, p_vue: "en_cours", p_limite: 200, p_decalage: 0 }),
  ]);
  const r = new Map(((reglages ?? []) as { cle: string; valeur: unknown }[]).map((x) => [x.cle, x.valeur]));
  const texte = (cle: string) => { const v = r.get(cle); return typeof v === "string" && v.trim() !== "" ? v : null; };
  const manquants = CHAMPS_LEGAUX.filter((c) => !texte(c.cle)).map((c) => c.libelle);
  const sections = ((theme as { sections?: unknown } | null)?.sections ?? []) as { type?: string; image?: { chemin?: string } }[];
  const ouverture = Array.isArray(sections) && sections.some((s) => s?.type === "hero" && Boolean(s.image?.chemin));
  const fonctions = [...r.entries()].filter(([c, v]) => (c.startsWith("catalogue.") || c.startsWith("vitrine.")) && v === true).length;
  const apercu = (((tickets as { tickets?: { sujet: string }[] } | null)?.tickets) ?? []).some((t) => t.sujet === SUJET_APERCU);
  const base = `/gestion/${slug}`;
  return [
    { cle: "legal", titre: "Vos informations légales", fait: manquants.length === 0, href: `${base}/reglages/legal`, geste: "Les remplir",
      detail: manquants.length ? `Il manque : ${manquants.join(", ")}. Elles s'affichent sur vos pages légales.` : "Raison sociale, adresse, RNE, matricule fiscal, e-mail." },
    { cle: "contact", titre: "Un numéro pour vous joindre", fait: Boolean(texte("contact.whatsapp") || texte("contact.telephone")), href: `${base}/reglages/contact`, geste: "L'ajouter",
      detail: "WhatsApp ou téléphone : vos clients vous écrivent, le livreur vous appelle." },
    { cle: "rayons", titre: "Deux rayons, au moins", fait: (rayons ?? 0) >= 2, href: `${base}/produits/rayons`, geste: "Créer les rayons",
      detail: (rayons ?? 0) >= 2 ? `${rayons} rayons : le menu de la vitrine et l'accueil s'en servent.`
        : rayons ? "Un seul pour l'instant : le menu de la vitrine et l'accueil s'en servent." : "Le menu de la vitrine et l'accueil s'en servent." },
    { cle: "produit", titre: "Votre premier produit en vitrine", fait: (produits ?? 0) > 0, href: `${base}/produits/nouveau`, geste: "Ajouter un produit",
      detail: (produits ?? 0) ? `${produits} en vitrine.` : "Son nom, son prix, une photo ; puis « Mettre en vitrine » sur sa fiche." },
    { cle: "ouverture", titre: "La photo d'ouverture de l'accueil", fait: ouverture, href: `${base}/apparence?panneau=accueil`, geste: "La choisir",
      detail: "La première chose que voit un visiteur : une vraie photo de vos produits." },
    { cle: "fonctions", titre: "Les fonctions de votre vitrine", fait: fonctions > 0, href: `${base}/reglages/vitrine`, geste: "Les choisir",
      detail: fonctions ? `${fonctions} allumée${fonctions > 1 ? "s" : ""}.` : "Aucune allumée : favoris, prix barrés, partage… choisissez celles qui servent votre métier." },
    { cle: "apercu", titre: "Voir votre vitrine en vrai", fait: apercu, href: demandeApercu(slug), geste: "Demander l'aperçu",
      detail: apercu ? "Demandé : SkanEcom l'ouvre à votre équipe, l'éditeur la montrera en direct." : "SkanEcom l'ouvre à votre équipe seulement : vous la voyez dans l'éditeur, vos visiteurs gardent la page d'attente." },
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
          <p className="aide">Votre boutique est en préparation : ses visiteurs ne la voient pas encore. Dans l&apos;ordre, ce qui la rend prête.</p>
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
            {e.fait ? <span className="sr-only">fait</span> : (
              <Link className={e === suivante ? "btn btn-primaire btn-petit" : "btn btn-second btn-petit"} href={e.href}>{e.geste}</Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
