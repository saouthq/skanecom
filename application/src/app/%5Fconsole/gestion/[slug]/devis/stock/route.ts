import { lecture } from "../../lecture";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Où sont les pièces des versions ?v=a,b, et ce qui en est attendu : demandé pour les lignes qui manquent de stock. */
export const GET = (req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const versions = (new URL(req.url).searchParams.get("v") ?? "").split(",").filter((v) => UUID.test(v)).slice(0, 60);
  return lecture(params, (sb, boutique) => sb.rpc("gestion_devis_stock", { p_boutique_id: boutique, p_variantes: versions }));
};
