import { acces } from "@/lib/console/session";
import { reponseModele } from "@/lib/console/import-ecran";
import { vers } from "@/lib/console/http";

export async function GET() {
  return (await acces()).etat === "ok" ? reponseModele() : vers("/connexion");
}
