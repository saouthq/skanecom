import { ICONES_APPLICATION, reponseIcone } from "@/lib/gestion/icones-application";

/* Les icônes de l'application de la console (lib/gestion/application.ts) : ?t=192, 512, masque ou apple. */

export function GET(req: Request) {
  return reponseIcone(ICONES_APPLICATION.console, req);
}
