import { ecriture, messageBase } from "@/lib/console/http";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { clientService } from "@/lib/console/service";
import { dechiffrer } from "@/lib/gestion/chiffre";
import { PIECES, contexteIdentite, type GenrePiece } from "@/lib/identite";

/* Lire la pièce d'identité d'un commerçant, pour sa facture. Super-administrateur
   (la base le vérifie), chaque lecture au journal, que le propriétaire voit. Le
   numéro revient dans la réponse, jamais dans une adresse ni dans la page. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const rendre = (corps: Record<string, unknown>, status = 200) => Response.json(corps, { status, headers: { "cache-control": "private, no-store" } });
  return ecriture(req, async ({ user, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return rendre({ erreur: "Boutique introuvable." }, 404);
    const { data, error } = await clientService(ip).rpc("console_lire_identite", { p_acteur: user.id, p_boutique_id: b.id });
    if (error) return rendre({ erreur: error.hint === "identite" ? "Aucune pièce donnée." : messageBase(error) }, 403);
    const p = data as { genre: GenrePiece; nom: string; chiffre: string };
    const numero = await dechiffrer(p.chiffre, contexteIdentite(b.id));
    if (!numero) return rendre({ erreur: "Ce numéro ne se déchiffre pas : la clé du serveur a changé. Demandez au propriétaire de le redonner." }, 500);
    return rendre({ genre: PIECES[p.genre].court, nom: p.nom, numero });
  });
}
