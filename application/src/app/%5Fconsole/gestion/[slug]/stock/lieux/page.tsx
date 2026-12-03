import type { Metadata } from "next";
import Link from "next/link";
import { EnTetePage } from "@/components/console/Coquille";
import { NavStock } from "@/components/console/NavStock";
import { Confirmation } from "@/components/console/Confirmation";
import { Icone } from "@/components/console/Icone";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_MODIFIER, PEUT_STOCKER } from "@/lib/gestion/catalogue";
import type { EtatLieux } from "@/lib/gestion/stock";

export const metadata: Metadata = { title: "Lieux de stock" };

/* ============================================================================
   LES LIEUX DE STOCK (réglage stock.lieux) — un dépôt et un magasin, deux
   magasins, une réserve : la boutique nomme ses lieux. La vitrine vend
   toujours le total ; les lieux en sont la répartition. L'un sert d'abord
   les commandes, l'un reçoit les arrivages. Le premier lieu créé reçoit tout
   le stock présent. On transfère des pièces d'un lieu à l'autre depuis la
   fiche d'un article (onglet « Prix et stock »).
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
        <NavStock slug={slug} actif="lieux" lieux={e.actif} saisie={PEUT_STOCKER.includes(boutique.role)} />
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        {!e.actif ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="lieu" taille={20} /></span>
            <strong>Un seul stock aujourd&apos;hui</strong>
            <p>Tout votre stock est compté au même endroit. Si vous le rangez en plusieurs lieux, allumez « Plusieurs lieux » dans les réglages : rien ne change pour vos clients.</p>
            {modifie ? <Link className="btn btn-primaire" href={`/gestion/${slug}/reglages/commandes`}>Ouvrir les réglages</Link> : null}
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
                      </span>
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
