"use client";

import { useRouter } from "next/navigation";
import { CorrigerCommande } from "./CorrigerCommande";
import type { ChampsCorrection } from "@/lib/correction";

/** Sur la page qui suit la commande : la faute qu'on voit en se relisant se corrige là, les champs déjà remplis
 *  (bêta, Hajer H006 : renvoyée au suivi, elle retapait tout). La page se relit ensuite avec le bon texte. */
export function CorrigerApresAchat({ numero, adresse, retrait, convenu, luiPaie }: { numero: string; adresse: ChampsCorrection; retrait: boolean; convenu: boolean; luiPaie?: boolean }) {
  const router = useRouter();
  return <CorrigerCommande numero={numero} passee adresse={adresse} retrait={retrait} livrable convenu={convenu} luiPaie={luiPaie} surCorrection={() => router.refresh()} />;
}
