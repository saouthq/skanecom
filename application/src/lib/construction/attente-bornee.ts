/* ============================================================================
   UN VISITEUR QUI S'EN VA N'ARRÊTE PLUS LA BOUTIQUE — le cache des pages
   (@cloudflare/workers-response-store) partage entre les visites une lecture
   ou une écriture déjà commencée : la suivante attend la première. Quand la
   première est coupée (l'onglet fermé juste après « Confirmer »), elle ne finit
   jamais, et toutes les suivantes attendaient sans fin : catalogue, compte,
   suivi de la boutique entière, jusqu'au redémarrage (trouvé en jouant
   « page fermée après l'envoi », alpha, clients N058).

   Ici, on n'attend l'autre qu'une seconde : après, on l'oublie et on lit (ou
   écrit) soi-même. Appliqué à la construction (vite.config.ts). Si le paquet
   change et ne contient plus ces lignes, la construction s'arrête : à revoir,
   le défaut est peut-être corrigé.
   ========================================================================== */

/** Le fichier du paquet qui porte les deux attentes. */
export const FICHIER_DU_CACHE = /@cloudflare[\\/]workers-response-store[\\/]dist[\\/]binding\.js$/;

export const AIDE = `
const attenteBornee = (attente, oublie, sinon, ms = 1000) => {
	let minuteur;
	const assez = new Promise((rend) => { minuteur = setTimeout(() => { oublie(); rend(sinon); }, ms); });
	return Promise.race([attente, assez]).finally(() => clearTimeout(minuteur));
};
`;

const RETOUCHES: [avant: string, apres: string][] = [
  ["if (existing && !await existing) return { entry: null };",
    "if (existing && !await attenteBornee(existing, () => { if (pendingR2Reads.get(readKey) === existing) pendingR2Reads.delete(readKey); }, true)) return { entry: null };"],
  ["result = await pending;",
    "result = await attenteBornee(pending, () => { if (pendingPuts.get(pendingPutKey) === pending) pendingPuts.delete(pendingPutKey); }, void 0);"],
];

/** Le code du paquet, ses deux attentes bornées. */
export function borneLesAttentes(code: string): string {
  for (const [avant] of RETOUCHES) {
    if (code.split(avant).length !== 2) throw new Error(`workers-response-store/binding.js a changé (« ${avant} ») : revoir src/lib/construction/attente-bornee.ts.`);
  }
  return RETOUCHES.reduce((c, [avant, apres]) => c.replace(avant, () => apres), code) + AIDE;
}
