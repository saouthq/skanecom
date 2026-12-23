import { Fragment } from "react";
import { moyensDeJoindre, type ContactSkanEcom } from "@/lib/console/joindre";

/** Où joindre SkanEcom, dans une phrase : « au +216 71 000 000 ou à bonjour@skanecom.tn », chaque moyen à toucher. */
export function Joindre({ contact }: { contact: ContactSkanEcom }) {
  const moyens = moyensDeJoindre(contact);
  return moyens.map((m, i) => (
    <Fragment key={m.cle}>
      {i === 0 ? "" : i === moyens.length - 1 ? " ou " : ", "}{m.avant}
      <a className="lien whitespace-nowrap" href={m.href} {...(m.cle === "whatsapp" ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{m.texte}</a>
    </Fragment>
  ));
}
