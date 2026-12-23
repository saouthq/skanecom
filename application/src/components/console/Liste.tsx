import type { ComponentProps } from "react";

/* Une liste déroulante préremplie (<select defaultValue>) du backoffice et de la
   console. React ne suit pas `defaultValue` d'un <select> après le premier rendu :
   un geste en place enregistré (Retours.tsx, form.reset()) remettait la liste à son
   ANCIENNE valeur, et un second envoi réenregistrait l'ancien choix (vu par une
   commerçante de l'alpha, le 23/12 : les gouvernorats et leur zone). Ici la liste
   renaît quand le serveur rend une autre valeur. ESLint interdit <select defaultValue>
   dans ces dossiers. */
export function Liste(props: ComponentProps<"select">) {
  return <select key={String(props.defaultValue ?? "")} {...props} />;
}
