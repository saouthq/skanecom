import { Fragment } from "react";

/** Ce qu'une ligne de liste dit sous son titre, séparé par des points ; un numéro (« AV-2026-0001 ») ne se coupe
 *  jamais au tiret, en fin de ligne. */
export function Dits({ dits }: { dits: (string | null | undefined)[] }) {
  return dits.filter((d): d is string => Boolean(d)).map((d, i) => (
    <Fragment key={i}>{i ? " · " : ""}{d.split(/((?:[A-Z]{2,5}-)\d{4}-\d+)/).map((x, j) => (j % 2 ? <span key={j} className="dit-numero">{x}</span> : x))}</Fragment>
  ));
}
