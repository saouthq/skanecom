"use client";

import { useCallback, useEffect, useRef } from "react";

/* ============================================================================
   RETROUVER UN ARTICLE PAR SON CODE LU — partagé par tous les écrans du
   backoffice qui scannent (saisie d'une commande, sa modification, commande
   fournisseur…). Les codes-barres de la boutique sont lus une fois, à
   l'ouverture de l'écran (…/produits/code) ; un code lu donne la déclinaison
   qui le porte, sinon celle dont c'est la référence.
   ========================================================================== */

/** L'adresse des codes de la boutique, depuis n'importe quelle adresse de son backoffice
 *  (« /gestion/<identifiant>/… » → « /gestion/<identifiant>/produits/code »). */
export function adresseDesCodes(chemin: string): string {
  return `${chemin.split("/").slice(0, 3).join("/")}/produits/code`;
}

/** L'article d'un code que l'écran n'a pas dans sa liste : son nom, son rayon ; null, personne ne porte ce code ;
 *  undefined, on n'a pas pu demander. */
export async function articleDuCode(chemin: string, code: string): Promise<{ nom: string; rayon: string | null } | null | undefined> {
  try {
    const r = await fetch(`${adresseDesCodes(chemin)}?${new URLSearchParams({ code })}`, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return undefined;
    const d = (await r.json()) as { ok: boolean; article?: { nom: string; rayon: string | null } | null };
    return d.ok ? d.article ?? null : undefined;
  } catch { return undefined; }
}

/** `codeUrl` : l'adresse des codes de la boutique (/gestion/<slug>/produits/code).
 *  `references` : les références que l'écran connaît déjà ({ RÉFÉRENCE: variante_id }).
 *  Rend la fonction qui donne la déclinaison d'un code lu, ou null. */
export function useArticleDuCode(codeUrl: string, references: Map<string, string>): (code: string) => string | null {
  const codes = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    let vivant = true;
    fetch(codeUrl, { headers: { accept: "application/json" }, credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { codes?: Record<string, string> } | null) => {
        if (!vivant || !d?.codes) return;
        codes.current = new Map(Object.entries(d.codes).map(([vid, c]) => [c.toUpperCase(), vid]));
      })
      .catch(() => { /* sans les codes : les références restent lues */ });
    return () => { vivant = false; };
  }, [codeUrl]);
  return useCallback((code: string) => {
    const c = code.trim().toUpperCase();
    return codes.current.get(c) ?? references.get(c) ?? null;
  }, [references]);
}
