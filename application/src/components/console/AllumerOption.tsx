import Link from "next/link";
import type { clientSession, Role } from "@/lib/console/session";
import { horsFormule, type Fermes } from "@/lib/gestion/formule";
import { DIRECTION } from "@/lib/gestion/tableau";

/** Ce que la formule de la boutique n'ouvre pas. À lire seulement quand une fonction est éteinte. */
export async function fermesDe(sb: Awaited<ReturnType<typeof clientSession>>, boutiqueId: string): Promise<Fermes> {
  const { data } = await sb.rpc("gestion_formule", { p_boutique_id: boutiqueId });
  return (data as { fermes?: Fermes } | null)?.fermes ?? {};
}

/** Une fonction éteinte : le lien qui l'allume, si la formule l'ouvre ; sinon, la formule qui l'ouvre. */
export function AllumerOption({ slug, role, fermes, droit, reglages, texte }: {
  slug: string; role: Role; fermes: Fermes; droit: string;
  /** L'écran des réglages où elle s'allume : « vitrine ». */
  reglages: string;
  texte: string;
}) {
  const ferme = horsFormule(fermes, droit);
  // La lecture seule voit les réglages et l'abonnement ; elle n'allume rien.
  if (!ferme) return role === "proprietaire" || role === "admin" ? <Link href={`/gestion/${slug}/reglages/${reglages}`}>{texte}</Link> : <>La direction de la boutique peut le changer.</>;
  return <>{ferme}{DIRECTION.includes(role) ? <> <Link href={`/gestion/${slug}/abonnement#droit-${droit}`}>Voir les formules</Link></> : null}</>;
}
