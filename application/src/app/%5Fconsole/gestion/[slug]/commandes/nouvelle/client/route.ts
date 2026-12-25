import { nomsEquipe } from "@/lib/gestion/noms";
import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { messageSaisie } from "@/lib/gestion/saisie";

/* ============================================================================
   LE CLIENT D'UN NUMÉRO — pendant la saisie d'une commande, le numéro tapé
   retrouve le client que la boutique connaît : son nom, son historique, son
   compte pro, l'adresse de sa dernière livraison (gestion_saisie_client,
   avec la session du membre : la base revérifie ses droits).
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: unknown, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

/** « C'est lui » : l'équipe reconnaît le numéro qu'un compte a déclaré (…_numero_reconnu) ; l'écran relit ensuite le client. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return reponse({ erreur: "Origine refusée" }, 403);
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return reponse({ erreur: "Session terminée : reconnectez-vous." }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return reponse({ erreur: "Boutique introuvable" }, 404);
  const corps = (await req.json().catch(() => null)) as { id?: string; telephone?: string; reconnu?: boolean } | null;
  if (!corps || !/^[0-9a-f-]{36}$/i.test(String(corps.id ?? ""))) return reponse({ erreur: "Client introuvable" }, 422);
  const sb = await clientSession();
  const { error } = await sb.rpc("gestion_reconnaitre_client", {
    p_boutique_id: boutique.boutique_id, p_client_id: corps.id, p_telephone: String(corps.telephone ?? "").slice(0, 30), p_reconnu: corps.reconnu !== false,
  });
  return error ? reponse({ erreur: messageSaisie(error.hint, error.message) }, 422) : reponse({ ok: true });
}

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return reponse({ client: null }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return reponse({ client: null }, 404);
  const telephone = (new URL(req.url).searchParams.get("tel") ?? "").slice(0, 30);

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_saisie_client", { p_boutique_id: boutique.boutique_id, p_telephone: telephone });
  if (error) return reponse({ client: null, erreur: error.message }, error.code === "42501" ? 403 : 500);
  // Une commande du même client pas encore partie : au téléphone, on l'ajoute plutôt à celle-ci
  // (un colis, un passage du livreur) — joué le 30/11 : deux colis pour la même cliente.
  const c = data as { connu?: boolean; id?: string; vigilance?: { auteur: string | null } | null } | null;
  // Qui l'a signalé : son nom, comme sur la fiche du client.
  if (c?.vigilance?.auteur) c.vigilance = { ...c.vigilance, auteur: (await nomsEquipe(boutique.boutique_id))(c.vigilance.auteur) };
  if (c?.connu && c.id) {
    const { data: en } = await sb.from("commandes").select("numero, statut, total_millimes, created_at")
      .eq("boutique_id", boutique.boutique_id).eq("client_id", c.id).in("statut", ["a_arbitrer", "recue", "confirmee"])
      .order("created_at", { ascending: false }).limit(3);
    return reponse({ client: { ...c, en_attente: en ?? [] } });
  }
  return reponse({ client: c });
}
