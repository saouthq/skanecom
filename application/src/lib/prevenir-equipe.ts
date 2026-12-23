/** Une demande vient d'être enregistrée, une commande annulée : la boutique est prévenue tout de suite
 *  (compte/prevenir). Un échec ne gêne personne : l'e-mail et la notification restent dans leur file et
 *  partent au passage suivant. */
export function previensEquipe(): void {
  void fetch("/compte/prevenir", { method: "POST", keepalive: true }).catch(() => undefined);
}
