import { lecture } from "../../../lecture";

export const dynamic = "force-dynamic";

/** Quand a-t-on enregistré un comptage ici pour la dernière fois : l'écran d'inventaire le demande de temps en temps,
 *  et se relit si un collègue vient d'enregistrer le sien (SaisieInventaire.tsx). */
export const GET = (req: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const lieu = new URL(req.url).searchParams.get("lieu") ?? "";
  return lecture(params, async (sb, boutique) => {
    const { data, error } = await sb.rpc("gestion_dernier_comptage", { p_boutique_id: boutique, p_lieu_id: /^[0-9a-f-]{36}$/.test(lieu) ? lieu : null });
    return { data: { dernier: (data ?? null) as string | null }, error };
  });
};
