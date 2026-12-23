import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "@/components/ImageFichier";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { NavStock } from "@/components/console/NavStock";
import { PucesLieux } from "@/components/console/PucesLieux";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import type { ArticleAPrendre, Envois } from "@/lib/gestion/envois";
import { quand } from "@/lib/gestion/libelles";
import { lieuDemande } from "@/lib/gestion/lieux";
import { nomsEquipe } from "@/lib/gestion/noms";
import { urlFichier } from "@/lib/photos";

export const metadata: Metadata = { title: "Entre magasins" };

/* ============================================================================
   ENTRE MAGASINS (deux lieux de stock au moins) — une commande se retire à
   Gabès, ses gants sont à Sfax : à Sfax, une ligne « à envoyer » ; à Gabès, une
   ligne « à recevoir ». Deux gestes, tout coché d'avance ; un clic de trop se
   défait. La commande n'est « prête » qu'une fois ses pièces reçues.
   Quelqu'un qui ne travaille qu'à un lieu n'agit que pour le sien ; la
   direction voit et fait les deux bouts. (…_envois_entre_magasins.sql)
   ========================================================================== */

function Article({ a, quantite, children }: { a: ArticleAPrendre; quantite: number; children: React.ReactNode }) {
  return (
    <>
      <span className="ss-vignette" aria-hidden="true">{a.photo ? <Image src={urlFichier(a.photo)} alt="" width={44} height={44} /> : <Icone nom="colis" taille={18} />}</span>
      <b className="em-qte tabular-nums">{quantite} ×</b>
      <span className="em-quoi">
        <span><b>{a.nom}</b>{a.libelle ? ` · ${a.libelle}` : ""}</span>
        <span className="discret">{a.sku ? <span className="em-ref">{a.sku}</span> : null}{a.sku ? " · " : ""}{children}</span>
      </span>
    </>
  );
}

export default async function EntreMagasins({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lieu?: string; ok?: string; erreur?: string }>;
}) {
  const [{ slug }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const ici = lieuDemande(messages.lieu);
  const { data, error } = await sb.rpc("gestion_envois", { p_boutique_id: boutique.boutique_id, p_lieu: ici });
  if (error) throw new Error(`Envois illisibles : ${error.message}`);
  const e = data as Envois;
  // Un seul lieu : cet écran n'existe pas.
  if (!e.actif) notFound();
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const agit = PEUT_STOCKER.includes(boutique.role);
  const base = `/gestion/${slug}/stock/envois`;
  const maintenant = new Date();
  const pl = (n: number) => `${n} pièce${n > 1 ? "s" : ""}`;
  const commande = (l: { numero: string; visible: boolean; retrait?: boolean }) => (
    <>pour {l.visible ? <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(l.numero)}`}>{l.numero}</Link> : <span className="em-numero">{l.numero}</span>}{l.retrait === undefined ? "" : l.retrait ? ", à retirer" : ", à livrer"}</>
  );
  const rien = !e.a_envoyer.length && !e.en_route.length;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/stock`}><Icone nom="retour" taille={14} /> Stock</Link>}
        titre="Entre magasins"
        description="Une commande a des pièces dans un autre magasin que le sien : celui qui les a les envoie, celui qui la prépare les reçoit. Elle est prête quand tout est arrivé."
      />
      <div className="pile">
        <NavStock slug={slug} actif="envois" lieux plusieurs saisie={agit} />
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}
        <PucesLieux lieux={e.lieux} ici={ici} lien={(l) => (l ? `${base}?lieu=${l}` : base)} />

        {rien ? (
          <div className="vide">
            <span className="vide-icone"><Icone nom="succes" taille={20} /></span>
            <strong>Rien à envoyer, rien à recevoir</strong>
            <p>Quand une commande confirmée a besoin d&apos;une pièce rangée ailleurs, elle paraît ici, dans le magasin qui l&apos;a.</p>
          </div>
        ) : null}

        {e.a_envoyer.map((t) => (
          <section key={`${t.de.id}-${t.vers.id}`} className="carte em-trajet" aria-labelledby={`t-${t.de.id}-${t.vers.id}`}>
            <div className="carte-tete">
              <div>
                <h2 id={`t-${t.de.id}-${t.vers.id}`} className="carte-titre-icone"><Icone nom="camion" /> {t.ici ? `À envoyer à ${t.vers.nom}` : `Attendu de ${t.de.nom}`}</h2>
                <p>{t.ici
                  ? <>{pl(t.pieces)}, à prendre à <b>{t.de.nom}</b>. Cochez ce qui part.</>
                  : <>{pl(t.pieces)}, pas encore {t.pieces > 1 ? "envoyées" : "envoyée"}. Déjà là quand même ? Ouvrez la commande et touchez « Tout est arrivé ».</>}</p>
              </div>
            </div>
            <form action={`${base}/action`} method="post">
              <input type="hidden" name="geste" value="envoyer" />
              <input type="hidden" name="de" value={t.de.id} />
              {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
              <ul className="em-liste" role="list">
                {t.lignes.map((l) => {
                  const contenu = <Article a={l} quantite={l.quantite}>{commande(l)}</Article>;
                  return (
                    <li key={`${l.numero}-${l.variante_id}`}>
                      {t.ici && agit ? <label className="em-ligne"><input type="checkbox" name="p" value={`${l.numero}|${l.variante_id}`} defaultChecked /> {contenu}</label> : <div className="em-ligne">{contenu}</div>}
                    </li>
                  );
                })}
              </ul>
              {t.ici && agit ? <div className="bo-boutons"><button type="submit" className="btn btn-primaire"><Icone nom="camion" taille={15} /> C&apos;est envoyé à {t.vers.nom}</button></div> : null}
            </form>
          </section>
        ))}

        {e.en_route.map((t) => (
          <section key={`${t.de.id}-${t.vers.id}`} className="carte em-trajet" aria-labelledby={`r-${t.de.id}-${t.vers.id}`}>
            <div className="carte-tete">
              <div>
                <h2 id={`r-${t.de.id}-${t.vers.id}`} className="carte-titre-icone"><Icone nom="colis" /> En route vers {t.vers.nom}</h2>
                <p>{t.ici ? <>{pl(t.pieces)} de <b>{t.de.nom}</b>. À l&apos;arrivée, cochez ce qui est là.</> : <>{pl(t.pieces)}, {t.pieces > 1 ? "envoyées" : "envoyée"} par <b>{t.de.nom}</b>.</>}</p>
              </div>
            </div>
            <form action={`${base}/action`} method="post">
              <input type="hidden" name="geste" value="recevoir" />
              {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
              <ul className="em-liste" role="list">
                {t.lignes.map((l) => {
                  const contenu = (
                    <Article a={l} quantite={l.quantite}>
                      {l.en_rayon ? <b className="em-rayon">{l.numero} est annulée : à ranger en rayon</b> : commande(l)} · {quand(l.envoye_le, maintenant)}{l.envoye_par ? `, ${nomDe(l.envoye_par)}` : ""}
                    </Article>
                  );
                  // L'envoi se défait par qui l'a fait partir : le lieu de départ (ou la direction).
                  const annule = agit && !l.en_rayon && (!boutique.lieu_id || boutique.lieu_id === t.de.id);
                  return (
                    <li key={l.envoi_id}>
                      {t.ici && agit ? <label className="em-ligne"><input type="checkbox" name="e" value={l.envoi_id} defaultChecked /> {contenu}</label> : <div className="em-ligne">{contenu}</div>}
                      {annule ? <button type="submit" name="defaire" value={l.envoi_id} className="btn btn-fantome btn-petit em-defaire" aria-label={`${l.nom}, ${l.numero} : pas encore partie`}>Pas encore partie</button> : null}
                    </li>
                  );
                })}
              </ul>
              {t.ici && agit ? <div className="bo-boutons"><button type="submit" className="btn btn-primaire"><Icone nom="coche" taille={15} /> C&apos;est arrivé à {t.vers.nom}</button></div> : null}
            </form>
          </section>
        ))}

        {e.recus.length ? (
          <section className="carte em-trajet" aria-labelledby="em-recus">
            <div className="carte-tete"><div><h2 id="em-recus" className="carte-titre-icone"><Icone nom="succes" /> Arrivées ces sept derniers jours</h2></div></div>
            <form action={`${base}/action`} method="post">
              {ici ? <input type="hidden" name="lieu" value={ici} /> : null}
              <ul className="em-liste em-recues" role="list">
                {e.recus.map((l) => (
                  <li key={l.envoi_id}>
                    <div className="em-ligne"><Article a={l} quantite={l.quantite}>{commande(l)} · {l.de} → {l.vers} · {quand(l.recu_le, maintenant)}{l.recu_par ? `, ${nomDe(l.recu_par)}` : ""}</Article></div>
                    {agit && l.defaisable ? <button type="submit" name="defaire" value={l.envoi_id} className="btn btn-fantome btn-petit em-defaire" aria-label={`${l.nom}, ${l.numero} : pas encore arrivée`}>Pas encore arrivée</button> : null}
                  </li>
                ))}
              </ul>
            </form>
          </section>
        ) : null}
      </div>
    </>
  );
}
