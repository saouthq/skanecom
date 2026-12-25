import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { NavStock } from "@/components/console/NavStock";
import { Confirmation } from "@/components/console/Confirmation";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER, PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { lieuDesReglages, type EtatLieux, type Lieu } from "@/lib/gestion/stock";
import type { Magasin } from "@/lib/commande";
import { etatDe, type PeriodeHoraires } from "@/lib/horaires";
import { jourLisible } from "@/lib/jours";
import { numeroLisible } from "@/lib/legal";
import { typographie } from "@/lib/typographie";
import { Liste } from "@/components/console/Liste";

export const metadata: Metadata = { title: "Lieux de stock" };

/** Les livraisons qui partent d'abord de ce lieu (…_lieu_des_commandes ; …_lieu_qui_a_tout). Un gouvernorat n'a qu'un lieu : le cocher
 *  ici le retire à l'autre, qui le dit à côté de la case. */
function FormDesserte({ l, lieux, action, gouvernorats }: { l: Lieu; lieux: Lieu[]; action: string; gouvernorats: { code: string; nom_fr: string }[] }) {
  const ailleurs = new Map(lieux.filter((x) => x.id !== l.id).flatMap((x) => x.dessert.map((c) => [c, x.nom] as const)));
  return (
    <form action={action} method="post" className="lx-form lx-desserte">
      <input type="hidden" name="action" value="desserte" />
      <input type="hidden" name="lieu" value={l.id} />
      <fieldset>
        <legend>Les livraisons qui partent d&apos;ici</legend>
        <p className="aide">{typographie(`Une commande livrée dans ces gouvernorats part de « ${l.nom} », sauf s'il lui manque une pièce et qu'un autre lieu a tout. Quand aucun n'a tout, elle part de « ${l.nom} », et le reste vient des autres lieux. Ailleurs, c'est le lieu qui sert les commandes, à la même condition.`)}</p>
        <div className="lx-gouvernorats">
          {gouvernorats.map((g) => (
            <label key={g.code} className="lx-case">
              <input type="checkbox" name="g" value={g.code} defaultChecked={l.dessert.includes(g.code)} /> <span>{g.nom_fr}{ailleurs.has(g.code) ? <span className="discret"> ({ailleurs.get(g.code)})</span> : null}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="lx-gestes"><button type="submit" className="btn btn-primaire btn-petit">Enregistrer les livraisons</button></div>
    </form>
  );
}

/** Le retrait des commandes dans ce lieu (…_magasins_retrait) : ce que l'acheteur lira avant de choisir où venir. */
function FormRetrait({ l, lieux, action, reglages, gouvernorats, periode, contact }: {
  l: Lieu; lieux: Lieu[]; action: string;
  /** L'adresse de retrait des réglages, tant que c'est là que les clients retirent (aucun lieu ouvert). */
  reglages: Magasin | null; gouvernorats: { code: string; nom_fr: string }[];
  /** Les horaires d'une période posés pour toute la boutique, en cours ou à venir, et l'écran où ils s'écrivent. */
  periode: PeriodeHoraires | null; contact: string;
}) {
  const id = `r-${l.id}`;
  const seul = lieux.length === 1;
  // Cette adresse est celle d'un des lieux : elle ne se propose qu'à lui (l'écran donnait celle de Sfax à Gabès).
  const sien = lieuDesReglages(lieux, reglages?.ville);
  const depart = reglages && !l.adresse && sien === l.id ? reglages : null;
  // Ouvrir un autre lieu la ferait disparaître de la vitrine : on demande duquel elle est, il s'ouvre avec.
  const aGarder = reglages && sien !== l.id ? lieux.filter((x) => x.id !== l.id) : [];
  return (
    <form action={action} method="post" className="lx-form lx-retrait">
      <input type="hidden" name="action" value="retrait" />
      <input type="hidden" name="lieu" value={l.id} />
      <label className="lx-case lx-retrait-ouvert"><input type="checkbox" name="ouvert" defaultChecked={l.retrait} /> Les clients peuvent y retirer leur commande</label>
      <div className="lx-retrait-champs">
        <p className="aide">Ils lisent le nom du lieu, « {l.nom} », et ce qui suit.</p>
        {aGarder.length && reglages ? (
          <div className="message lx-garder">
            <div className="champ">
              <label htmlFor={`${id}-garder`}>Aujourd&apos;hui, vos clients retirent à « {reglages.adresse}, {reglages.ville} ». Quel lieu est-ce ?</label>
              <Liste id={`${id}-garder`} name="garder" defaultValue={sien ?? ""}>
                {sien ? null : <option value="">Choisir…</option>}
                {aGarder.map((x) => <option key={x.id} value={x.id}>{x.nom} : il reste ouvert au retrait</option>)}
                <option value="aucun">Aucun : cette adresse ne sera plus proposée</option>
              </Liste>
              <span className="aide">Vos clients choisiront ensuite entre vos magasins ouverts.</span>
            </div>
          </div>
        ) : null}
        <div className="grille-champs">
          <div className="champ">
            <label htmlFor={`${id}-adresse`}>Adresse</label>
            <input id={`${id}-adresse`} name="adresse" defaultValue={l.adresse ?? depart?.adresse ?? ""} maxLength={200} placeholder="Ex. Avenue Farhat Hached, n° 12" />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-ville`}>Ville</label>
            <input id={`${id}-ville`} name="ville" defaultValue={l.ville ?? depart?.ville ?? ""} maxLength={80} placeholder="Ex. Gabès" />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-gouvernorat`}>Gouvernorat <span className="facultatif">(facultatif)</span></label>
            <Liste id={`${id}-gouvernorat`} name="gouvernorat" defaultValue={l.gouvernorat ?? ""}>
              <option value="">Non précisé</option>
              {gouvernorats.map((g) => <option key={g.code} value={g.code}>{g.nom_fr}</option>)}
            </Liste>
          </div>
          <div className="champ">
            <label htmlFor={`${id}-telephone`}>Téléphone du magasin <span className="facultatif">(facultatif)</span></label>
            <input id={`${id}-telephone`} name="telephone" type="tel" inputMode="tel" defaultValue={l.telephone ? numeroLisible(l.telephone) : ""} maxLength={20} placeholder="75 270 110" />
          </div>
        </div>
        <div className="champ lx-large">
          <label htmlFor={`${id}-horaires`}>Horaires <span className="facultatif">(facultatif)</span></label>
          <input id={`${id}-horaires`} name="horaires" defaultValue={l.horaires ?? depart?.horaires ?? ""} maxLength={200} placeholder="Du lundi au samedi, de 8 h à 18 h" />
          {periode ? null : <span className="aide">Tous les jours de l&apos;année. Pour le ramadan ou l&apos;été, une seule fois pour tous vos magasins : <Link href={contact}>Réglages, Contact</Link>.</span>}
        </div>
        {periode ? (
          <div className="champ lx-large">
            <label htmlFor={`${id}-periode`}>Pendant la période du {jourLisible(periode.du)} au {jourLisible(periode.au)} <span className="facultatif">(facultatif)</span></label>
            <input id={`${id}-periode`} name="horaires_periode" defaultValue={l.horaires_periode ?? ""} maxLength={160} placeholder={periode.texte} />
            <span className="aide">Vide : comme toute la boutique, « {periode.texte} » (<Link href={contact}>Réglages, Contact</Link>). Ensuite, les horaires de tous les jours reviennent seuls.</span>
          </div>
        ) : null}
        <div className="grille-champs">
          <div className="champ">
            <label htmlFor={`${id}-delai`}>Prête en</label>
            <span className="rg-unite"><input id={`${id}-delai`} name="delai_heures" type="number" min={1} max={720} inputMode="numeric" defaultValue={l.adresse ? l.delai_heures : depart?.delai_heures ?? l.delai_heures} /> <span>heures</span></span>
            <span className="aide">Quand tous les articles sont sur place.</span>
          </div>
          {seul ? null : (
            <div className="champ">
              <label htmlFor={`${id}-transfert`}>S&apos;il faut faire venir un article</label>
              <span className="rg-unite"><input id={`${id}-transfert`} name="delai_transfert_heures" type="number" min={1} max={720} inputMode="numeric" defaultValue={l.delai_transfert_heures} /> <span>heures</span></span>
              <span className="aide">Quand il est dans un autre de vos lieux.</span>
            </div>
          )}
        </div>
      </div>
      <div className="lx-gestes"><button type="submit" className="btn btn-primaire btn-petit">Enregistrer le retrait</button></div>
    </form>
  );
}

/* ============================================================================
   LES LIEUX DE STOCK (réglage stock.lieux) — un dépôt et un magasin, deux
   magasins, une réserve : la boutique nomme ses lieux. La vitrine vend
   toujours le total ; les lieux en sont la répartition. L'un sert d'abord
   les commandes, l'un reçoit les arrivages. Le premier lieu créé reçoit tout
   le stock présent. On transfère des pièces d'un lieu à l'autre depuis la
   fiche d'un article (onglet « Prix et stock »). Un lieu peut être un magasin
   où les clients retirent leur commande (module retrait_magasin).
   ========================================================================== */
export default async function Lieux({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const modifie = PEUT_MODIFIER.includes(boutique.role);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_lieux", { p_boutique_id: boutique.boutique_id });
  if (error) throw new Error(`Lieux de stock illisibles : ${error.message}`);
  const e = data as EtatLieux;
  const { data: gv } = e.lieux.length ? await sb.from("gouvernorats").select("code, nom_fr").eq("actif", true).order("position") : { data: null };
  const gouvernorats = (gv ?? []) as { code: string; nom_fr: string }[];
  // Aucun lieu ouvert au retrait : les clients retirent encore à l'adresse des réglages.
  const reglages = e.lieux.some((l) => l.retrait) ? null : e.retrait_reglages;
  const action = `/gestion/${slug}/stock/lieux/action`;
  const pl = (n: number, un: string, plusieurs: string) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/stock`}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre="Lieux de stock"
        description="Où sont rangées vos pièces : un dépôt, un magasin, une réserve. La vitrine vend toujours le total ; vous savez, vous, où chaque pièce se trouve."
        actions={e.actif && e.lieux.length > 1 && PEUT_STOCKER.includes(boutique.role)
          ? <Link className="btn btn-primaire" href={`/gestion/${slug}/stock/transfert`}><Icone nom="echange" taille={15} /> Transférer des pièces</Link>
          : undefined}
      />
      <div className="pile">
        <NavStock slug={slug} actif="lieux" lieux={e.actif} plusieurs={boutique.plusieurs_lieux} saisie={PEUT_STOCKER.includes(boutique.role)} />
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        {!e.actif ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="lieu" taille={20} /></span>
            <strong>Un seul stock aujourd&apos;hui</strong>
            <p>Tout votre stock est compté au même endroit. Si vous le rangez en plusieurs lieux, allumez « Plusieurs lieux » dans les réglages : rien ne change pour vos clients.</p>
            {modifie ? <Link className="btn btn-primaire" href={`/gestion/${slug}/reglages/stock`}>Ouvrir les réglages</Link> : null}
          </div>
        ) : (
          <>
            {e.lieux.length === 0 ? (
              <p className="message">Nommez votre premier lieu, celui où se trouve votre stock aujourd&apos;hui : <b>toutes vos pièces y seront rangées</b>. Vous ajouterez les autres ensuite, et vous y transférerez ce qui s&apos;y trouve.</p>
            ) : (
              <ul className="carte lx-liste" role="list">
                {e.lieux.map((l) => (
                  <li key={l.id} className="lx-lieu">
                    <span className="lx-icone" aria-hidden="true"><Icone nom="lieu" taille={18} /></span>
                    <div className="lx-quoi">
                      <b>{l.nom}</b>
                      <span className="discret tabular-nums">{pl(l.pieces, "pièce à vendre", "pièces à vendre")} · {pl(l.references, "référence", "références")}</span>
                      <span className="lx-roles">
                        {l.sert_les_commandes ? <span className="ui-etat ui-etat-point ui-etat-vert">Sert les commandes</span> : null}
                        {l.recoit_les_arrivages ? <span className="ui-etat ui-etat-point">Reçoit les arrivages</span> : null}
                        {l.retrait && e.retrait_module ? <span className="ui-etat ui-etat-violet"><Icone nom="boutique" taille={12} /> Retrait des commandes</span> : null}
                      </span>
                      {l.dessert.length ? (
                        <span className="discret">Livre d&apos;abord : {l.dessert.map((c) => gouvernorats.find((g) => g.code === c)?.nom_fr ?? c).join(", ")}</span>
                      ) : null}
                      {l.retrait && e.retrait_module ? <span className="discret">{l.adresse}, {l.ville}{l.horaires ? ` · ${l.horaires}` : ""}</span> : null}
                      {l.retrait && e.retrait_module && l.horaires_periode && e.periode && etatDe(e.periode) !== "finie"
                        ? <span className="discret">Du {jourLisible(e.periode.du)} au {jourLisible(e.periode.au)} : {l.horaires_periode}</span> : null}
                    </div>
                    {modifie ? (
                      <details className="lx-pli">
                        <summary className="btn btn-second btn-petit">Régler</summary>
                        <form action={action} method="post" className="lx-form">
                          <input type="hidden" name="action" value="enregistrer" />
                          <input type="hidden" name="lieu" value={l.id} />
                          <label className="champ">
                            <span>Nom</span>
                            <input name="nom" defaultValue={l.nom} maxLength={40} required />
                          </label>
                          <label className="lx-case"><input type="checkbox" name="sert" defaultChecked={l.sert_les_commandes} disabled={l.sert_les_commandes} /> Les commandes partent d&apos;abord d&apos;ici</label>
                          <label className="lx-case"><input type="checkbox" name="recoit" defaultChecked={l.recoit_les_arrivages} disabled={l.recoit_les_arrivages} /> Les arrivages entrent ici</label>
                          {/* Une case grisée ne se décoche pas ici : le rôle se donne à un autre lieu. */}
                          {l.sert_les_commandes || l.recoit_les_arrivages ? (
                            <p className="aide lx-role-aide">Une case grisée : ce lieu tient ce rôle. Pour le changer, cochez-la sur un autre lieu.</p>
                          ) : null}
                          <div className="lx-gestes">
                            <button type="submit" className="btn btn-primaire btn-petit">Enregistrer</button>
                          </div>
                        </form>
                        {e.retrait_module ? (
                          <FormRetrait l={l} lieux={e.lieux} action={action} reglages={reglages} gouvernorats={gouvernorats}
                            periode={e.periode && etatDe(e.periode) !== "finie" ? e.periode : null} contact={`/gestion/${slug}/reglages/contact#t-contact`} />
                        ) : null}
                        {e.lieux.length > 1 ? <FormDesserte l={l} lieux={e.lieux} action={action} gouvernorats={gouvernorats} /> : null}
                        {!l.sert_les_commandes && !l.recoit_les_arrivages && l.pieces === 0 ? (
                          <Confirmation
                            id={`retirer-${l.id}`}
                            declencheur="Retirer ce lieu"
                            classeDeclencheur="btn btn-danger btn-petit"
                            titre={`Retirer « ${l.nom} » ?`}
                            texte="Il est vide : il quitte la liste. Le journal garde ses mouvements passés."
                            action={action}
                            champs={{ action: "retirer", lieu: l.id }}
                            bouton="Retirer le lieu"
                          />
                        ) : (
                          <p className="aide">
                            {l.pieces > 0 ? "Pour le retirer, transférez d'abord ses pièces vers un autre lieu." : "Pour le retirer, confiez d'abord son rôle (commandes, arrivages) à un autre lieu."}
                          </p>
                        )}
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {modifie && e.lieux.length < 12 ? (
              <form action={action} method="post" className="carte lx-nouveau">
                <input type="hidden" name="action" value="enregistrer" />
                <label className="champ lx-nouveau-nom">
                  <span>{e.lieux.length ? "Un autre lieu" : "Votre premier lieu"}</span>
                  <input name="nom" maxLength={40} required placeholder={e.lieux.length ? "Dépôt, Réserve, Magasin de Sfax…" : "Magasin, Boutique, Dépôt…"} autoComplete="off" />
                </label>
                <button type="submit" className="btn btn-primaire"><Icone nom="plus" taille={15} /> {e.lieux.length ? "Ajouter le lieu" : "Créer le lieu"}</button>
              </form>
            ) : null}

            {e.lieux.length > 1 ? (
              <p className="discret lx-aide">
                « Transférer des pièces » déplace plusieurs articles en un envoi ; la fiche d&apos;un article (onglet « Prix et stock ») en déplace un seul. Une réception, un inventaire ou une casse se saisissent dans le lieu choisi.{" "}
                <Link className="lien" href={`/gestion/${slug}/stock/etat`}>Voir tout le stock, lieu par lieu</Link>
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
