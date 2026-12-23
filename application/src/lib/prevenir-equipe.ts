/** Une demande vient d'être enregistrée : la boutique est prévenue tout de suite (compte/prevenir). Un échec ne
 *  gêne personne : l'e-mail reste dans sa file et part au passage suivant. */
export function previensEquipe(): void {
  void fetch("/compte/prevenir", { method: "POST", keepalive: true }).catch(() => undefined);
}
