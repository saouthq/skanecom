"use client";

import { useRouter } from "next/navigation";
import { ScanCode } from "./ScanCode";

/** Le catalogue : un code scanné ouvre la fiche de l'article (?code=, la page cherche). */
export function ScanVersFiche({ base }: { base: string }) {
  const routeur = useRouter();
  return <ScanCode libelle="Scanner" onCode={(code) => routeur.push(`${base}?${new URLSearchParams({ code, q: code })}`)} />;
}
