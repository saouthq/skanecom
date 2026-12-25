import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { FormReception } from "@/components/console/FormReception";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import type { ProduitReception } from "@/lib/gestion/reception";
import { boutiqueSansTva, etatAchats, ventesHt } from "@/lib/gestion/achats";
import { enNombre } from "@/lib/gestion/mots";
import { lieuxDe } from "@/lib/gestion/stock";
import { lieuxDuMembre } from "@/lib/gestion/roles";

export const metadata: Metadata = { title: "Réception d'un arrivage" };

/* ============================================================================
   LA RÉCEPTION D'UN ARRIVAGE — Catalogue → Réception : le bon de livraison
   du fournisseur à la main, on tape la quantité reçue de chaque déclinaison,
   et tout passe au journal du stock en une fois. Propriétaire,
   administrateur, préparation ; la base revérifie (…_reception_arrivage.sql).
   ========================================================================== */

export default async function Reception({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ recues?: string; declinaisons?: string; erreur?: string; q?: string; produit?: string; prevenir?: string; code?: string; prix?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const catalogue = `/gestion/${slug}/produits`;
  if (!PEUT_STOCKER.includes(boutique.role)) redirect(`${catalogue}?reserve=reception`);
  const sb = await clientSession();
  const lieux = lieuxDuMembre(boutique, await lieuxDe(sb, boutique.boutique_id));
  const { data, error } = await sb.rpc("gestion_reception_catalogue", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  const produits = data as ProduitReception[];
  // Les codes-barres : un code scanné (caméra ou douchette) compte une pièce.
  const { data: lusCodes } = await sb.rpc("gestion_codes_barres", { p_boutique_id: boutique.boutique_id });
  const codes = (lusCodes ?? {}) as Record<string, string>;
  // Le suivi des achats : le prix du bon se tape à côté de la quantité (propriétaire, administrateur).
  const { lisible } = await etatAchats(sb, boutique.boutique_id);
  const [{ data: lusCouts }, horsTva, ventes] = lisible
    ? await Promise.all([sb.rpc("gestion_couts", { p_boutique_id: boutique.boutique_id }), boutiqueSansTva(sb, boutique.boutique_id), ventesHt(sb, boutique.boutique_id)])
    : [{ data: null }, false, {}];
  const n = Number(messages.recues ?? 0);
  const changes = Number(messages.prix ?? 0);
  // Venu de la fiche d'un produit : la réception faite, y revenir (un brouillon s'y met en vitrine).
  const origine = messages.produit ? produits.find((p) => p.id === messages.produit) ?? null : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={catalogue}><Icone nom="retour" taille={14} /> Catalogue</Link>}
        titre="Réception d'un arrivage"
        description="Le bon de livraison à la main : la quantité reçue de chaque version. Tout passe au journal du stock en une fois, avec votre note."
      />
      <div className="pile">
        {n > 0 ? (
          <p className="message message-succes" role="status">
            Réception enregistrée : {n} pièce{n > 1 ? "s" : ""} sur {messages.declinaisons} version{Number(messages.declinaisons) > 1 ? "s" : ""}, au journal du stock.{changes > 0 ? (changes > 1 ? ` ${enNombre(changes)} prix d'achat ont changé : la marge suit.` : " Un prix d'achat a changé : la marge suit.") : ""}
            {Number(messages.prevenir) > 0 ? (
              <>{" "}<Link href={`/gestion/${slug}/reassort`}>
                {Number(messages.prevenir) > 1 ? `${messages.prevenir} clients attendaient ces produits : les prévenir` : "Un client attendait ce produit : le prévenir"}
              </Link></>
            ) : null}
            {origine ? (
              <>{" "}<Link href={`${catalogue}/${origine.id}${origine.publie ? "#t-fiche" : ""}`} autoFocus>{origine.publie ? `Retour à la fiche « ${origine.nom} »` : `« ${origine.nom} » : le mettre en vitrine`}</Link></>
            ) : null}
          </p>
        ) : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        {produits.length === 0 ? (
          <div className="vide bo-vide">
            <span className="vide-icone"><Icone nom="colis" taille={20} /></span>
            <strong>Rien à recevoir</strong>
            <p>Aucune version en vente pour le moment : créez d&apos;abord un produit.</p>
          </div>
        ) : (
          // ?q= : venu de la fiche d'un produit, la réception s'ouvre filtrée sur lui.
          <FormReception action={`${catalogue}/reception/action`} produits={produits} filtreInitial={(messages.q ?? "").slice(0, 120)} produit={origine?.id ?? null} codes={codes}
            lieux={lieux} achats={lisible ? { couts: (lusCouts ?? {}) as Record<string, number | null>, ventes, sans_tva: horsTva } : undefined}
            associer={`${catalogue}/code`}
            // ?code= : un code-barres inconnu, venu de la recherche du catalogue — on le rattache ici.
            codeInconnu={/^[0-9A-Za-z.-]{4,40}$/.test(messages.code ?? "") && !Object.values(codes).some((c) => c.toUpperCase() === (messages.code ?? "").toUpperCase()) ? messages.code : ""} />
        )}
      </div>
    </>
  );
}
