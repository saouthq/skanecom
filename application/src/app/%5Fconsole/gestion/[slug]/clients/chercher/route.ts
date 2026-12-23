import { lecture } from "../../lecture";

export const dynamic = "force-dynamic";

/** Les clients du fichier qui répondent à ?q= : leur nom, leur société, leur numéro ou leur e-mail (ChoixClient.tsx). */
export const GET = (req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  return lecture(params, (sb, boutique) => sb.rpc("gestion_chercher_client", { p_boutique_id: boutique, p_recherche: q }));
};
