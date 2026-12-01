import { ICONES_APPLICATION, reponseIcone } from "@/lib/gestion/icones-application";

/* Les icônes de l'application du backoffice : ?t=192, 512, masque (Android, bords rognés) ou apple. */

export function GET(req: Request) {
  return reponseIcone(ICONES_APPLICATION.gestion, req);
}
