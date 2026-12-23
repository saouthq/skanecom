import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

/* ============================================================================
   TOUTE AUTRE ADRESSE DU SITE DE SKANECOM — celles qu'on tape de tête mènent
   au bon endroit de l'accueil (« /tarifs », alpha, Nadia N093 : elle tombait
   sur la page introuvable de la console) ; le reste, sur la page introuvable
   du site (not-found.tsx), avec ses sorties.
   ========================================================================== */

const VERS: Record<string, string | undefined> = {
  tarifs: "/#formules", tarif: "/#formules", prix: "/#formules", formules: "/#formules", abonnement: "/#formules",
  contact: "/#demander", demander: "/#demander", inscription: "/#demander",
  boutiques: "/#modeles", modeles: "/#modeles", questions: "/#questions", faq: "/#questions", google: "/#google",
};

export const metadata: Metadata = { title: { absolute: "Page introuvable — SkanEcom" }, robots: { index: false, follow: false } };

export default async function AdresseInconnue({ params }: { params: Promise<{ inconnue: string[] }> }) {
  const { inconnue } = await params;
  const vers = inconnue.length === 1 ? VERS[inconnue[0].toLowerCase()] : undefined;
  if (vers) redirect(vers);
  notFound();
}
