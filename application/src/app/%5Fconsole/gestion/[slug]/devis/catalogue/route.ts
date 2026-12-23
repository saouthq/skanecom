import { lecture } from "../../lecture";

export const dynamic = "force-dynamic";

/** Les articles d'un devis en cours : chargés quand on en ajoute un, pas à chaque ouverture de la fiche. */
export const GET = (_: Request, { params }: { params: Promise<{ slug: string }> }) =>
  lecture(params, (sb, boutique) => sb.rpc("gestion_devis_catalogue", { p_boutique_id: boutique }));
