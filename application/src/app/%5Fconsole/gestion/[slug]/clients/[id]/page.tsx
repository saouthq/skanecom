import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { lieu } from "@/lib/commande";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage } from "@/components/console/Coquille";
import { Icone } from "@/components/console/Icone";
import { AvoirADonner } from "@/components/console/AvoirADonner";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { LIBELLES_ORIGINE_REFUS, libelleStatut, lienAppel, lienWhatsApp, quand, telephoneLisible } from "@/lib/gestion/libelles";
import { LIBELLES_CONFIANCE, NIVEAUX, PEUT_JUGER, nomOuNumero, numeroAAppeler, pastilleConfiance, prenomDe, societeACote, verdictClient, type FicheClient } from "@/lib/gestion/clients";
import { PEUT_PREPARER } from "@/lib/gestion/devis";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { adresseVitrine } from "@/lib/console/libelles";
import { CarteComptePro } from "@/components/console/ComptePro";
import { PEUT_DECIDER_PRO, accesDe, messageCompteOuvert, messageDecisionPro, type FicheComptePro } from "@/lib/gestion/pro";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";

export const metadata: Metadata = { title: "Client" };

/* ============================================================================
   LA FICHE D'UN CLIENT — d'un coup d'œil, la réponse à la question qu'on se
   pose avant d'envoyer un colis payé à la livraison : nouveau, fiable, à
   prendre avec prudence, à risque — puis ses chiffres en une ligne (commandé,
   livré, refusé, encaissé) ; sa confiance (normal, surveillé, bloqué, avec le
   pourquoi), ses commandes, ses adresses, la note de l'équipe.

   L'adresse accepte l'identifiant du client ou son numéro (depuis la fiche
   d'une commande) ; le numéro redirige vers l'identifiant.
   ========================================================================== */
export default async function FicheClientBackoffice({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ ok?: string; erreur?: string; coordonnees?: string; dire?: string }>;
}) {
  const [{ slug, id }, messages] = await Promise.all([params, searchParams]);
  const cle = decodeURIComponent(id);
  const parId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cle);
  if (!parId && !/^\+?[\d\s]{8,20}$/.test(cle)) notFound();
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_client", { p_boutique_id: boutique.boutique_id, p_cle: cle });
  // La boutique a fermé cet écran au rôle Préparation (réglage equipe.preparation_restreinte).
  if (error?.hint === "role") redirect(`/gestion/${slug}/aujourdhui?reserve=clients`);
  if (error) throw new Error(`Client illisible : ${error.message}`);
  if (!data) notFound();
  const c = data as FicheClient;
  if (!parId) redirect(`/gestion/${slug}/clients/${c.id}`);
  // Le compte professionnel (module comptes_pro) : montré avec le module, ou
  // s'il en existe un d'avant (module coupé depuis).
  const { data: pro } = await sb.rpc("gestion_compte_pro", { p_boutique_id: boutique.boutique_id, p_client_id: c.id });
  const fichePro = pro as FicheComptePro | null;
  const [cadre, hoteConsole] = await Promise.all([cadreDeGestion(sb, boutique.boutique_id), headers().then((h) => h.get("host"))]);
  const hote = cadre?.boutique.hote_principal ?? null;
  const devisActif = Boolean(cadre?.devis);
  // La fidélité (réglage fidelite.actif) : ses bons, ce qui lui manque pour le suivant.
  const { data: fid } = await sb.rpc("gestion_fidelite_client", { p_boutique_id: boutique.boutique_id, p_client_id: c.id });
  const fidelite = fid as { actif: boolean; palier?: number; remise?: number; cumul?: number; reste?: number;
    bons?: { code: string; remise: number; fin: string | null; utilise: boolean; expire: boolean }[] } | null;

  const juge = PEUT_JUGER.includes(boutique.role);
  const action = `/gestion/${slug}/clients/${c.id}/action`;
  const confiance = pastilleConfiance(c.niveau_risque);
  const verdict = verdictClient(c);
  const prenom = prenomDe(c);
  // Son numéro corrigé sur une commande : c'est lui qu'on appelle, l'autre reste écrit (alpha, Nadia N097).
  const appel = numeroAAppeler(c);
  const societe = societeACote(c);
  const maintenant = new Date();
  // Sa demande vient d'être décidée, et rien n'a pu partir : le message WhatsApp, prêt (alpha, clients N033).
  const proADire = messages.dire === "pro" && fichePro?.compte
    ? messageDecisionPro(boutique.nom, prenom, hote ? adresseVitrine(hote, hoteConsole) : null, fichePro.compte) : null;

  return (
    <>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}/clients`}><Icone nom="retour" taille={14} /> Clients</Link>}
        titre={
          <>
            {nomOuNumero(c)}
            {confiance ? <span className={confiance.classe}>{confiance.texte}</span> : null}
          </>
        }
        description={
          <>
            {societe ? `${societe} · ` : ""}
            {c.nom || appel !== c.telephone ? <span className="tabular-nums">{telephoneLisible(appel)}</span> : "Nom pas encore donné"}
            {" · "}{c.compte ? "compte client" : c.nb_commandes ? "commande en invité" : "pas encore de commande"}
            {c.email ? <> · {c.email}</> : null}
            {/* L'autre numéro reste lisible, et dit d'où il vient. */}
            {appel !== c.telephone ? <> · <span className="tabular-nums">{telephoneLisible(c.telephone)}</span> {c.compte ? "sur son compte" : "sur sa fiche"}</>
              : c.telephone_commande ? <> · <span className="tabular-nums">{telephoneLisible(c.telephone_commande.telephone)}</span> sur sa dernière commande</> : null}
            {" · client depuis "}{quand(c.depuis, maintenant).replace(/ à .*/, "")}
          </>
        }
        actions={
          <>
            <a className="btn btn-second" href={lienWhatsApp(appel, prenom ? `Bonjour ${prenom}, ici ${boutique.nom}.` : `Bonjour, ici ${boutique.nom}.`)} target="_blank" rel="noreferrer">
              <Icone nom="message" /> WhatsApp
            </a>
            <a className="btn btn-primaire" href={lienAppel(appel)}><Icone nom="telephone" /> Appeler</a>
            {PEUT_SAISIR.includes(boutique.role) ? (
              <Link className="btn btn-second" href={`/gestion/${slug}/commandes/nouvelle?client=${c.id}`}>
                <Icone nom="plus" /> Nouvelle commande
              </Link>
            ) : null}
            {devisActif && PEUT_PREPARER.includes(boutique.role) ? (
              <Link className="btn btn-second" href={`/gestion/${slug}/devis/nouveau?client=${c.id}`}><Icone nom="fichier" /> Nouveau devis</Link>
            ) : null}
          </>
        }
      />

      <div className="pile">
        {messages.ok ? <p className="message message-succes" role="status">{messages.ok}</p> : null}
        {messages.erreur ? <p className="message message-erreur" role="alert">{messages.erreur}</p> : null}

        {/* La réponse d'abord (peut-on lui envoyer un colis ?), puis ses chiffres, sur une ligne. */}
        <section className="cl-verdict" data-niveau={verdict.niveau} aria-label="Ce qu'on sait de ce client">
          <p className="cl-verdict-texte"><span className="cl-verdict-point" aria-hidden="true" />{verdict.texte}</p>
          <p className="cl-verdict-chiffres">
            <span className="ligne-points">
              <span><b className="tabular-nums">{c.nb_commandes}</b> commande{c.nb_commandes > 1 ? "s" : ""}</span>
              <span><b className="tabular-nums">{c.chiffres.livrees}</b> livrée{c.chiffres.livrees > 1 ? "s" : ""}</span>
              <span><b className="tabular-nums">{c.nb_refus}</b> refus</span>
              <span><b><Prix millimes={c.chiffres.encaisse} /></b> {c.chiffres.rembourse ? <>gardés, <Prix millimes={c.chiffres.rembourse} /> rendus</> : "encaissés"}</span>
              {c.chiffres.avance ? <span><b><Prix millimes={c.chiffres.avance} /></b> payés d&apos;avance</span> : null}
              {c.chiffres.a_rendre ? <span className="cl-du-retard"><b><Prix millimes={c.chiffres.a_rendre} /></b> à lui rendre</span> : null}
              {c.chiffres.deduit ? <span><Prix millimes={c.chiffres.deduit} /> déduits de ce qu&apos;il devait</span> : null}
              {c.chiffres.du ? <span className={c.chiffres.du.retard_millimes ? "cl-du-retard" : undefined}><b><Prix millimes={c.chiffres.du.du_millimes} /></b> à régler{c.chiffres.du.retard_millimes ? <>, dont <Prix millimes={c.chiffres.du.retard_millimes} /> en retard</> : null}</span> : null}
            </span>
          </p>
        </section>

        <div className="grille-2">
          <div className="pile">
            {/* ---------------- Commandes ---------------- */}
            <section className="carte carte-plate" aria-labelledby="t-commandes">
              <div className="carte-tete">
                <div>
                  <h2 id="t-commandes" className="carte-titre-icone"><Icone nom="commandes" /> Commandes</h2>
                  <p>
                    {c.chiffres.en_cours ? `${c.chiffres.en_cours} en cours · ` : ""}
                    {c.chiffres.livrees} livrée{c.chiffres.livrees > 1 ? "s" : ""} · {c.chiffres.refusees} refusée{c.chiffres.refusees > 1 ? "s" : ""} · {c.chiffres.annulees} annulée{c.chiffres.annulees > 1 ? "s" : ""}
                  </p>
                </div>
              </div>
              {c.commandes.length === 0 ? (
                <p className="discret cl-vide">Aucune commande.</p>
              ) : (
                <ul className="cl-commandes" role="list">
                  {c.commandes.map((o) => (
                    <li key={o.numero}>
                      <Link href={`/gestion/${slug}/commandes/${o.numero}`} className="cl-commande">
                        <span className="cl-commande-num">{o.numero}</span>
                        <span className={`bo-statut bo-statut-${o.statut}`}>{libelleStatut(o.statut)}</span>
                        <span className="cl-commande-detail">
                          {quand(o.cree_le, maintenant)} · {o.articles} article{o.articles > 1 ? "s" : ""}
                          {o.ville ? ` · ${o.ville}` : ""}
                          {o.refus_origine ? <span className="cl-commande-refus"> · {LIBELLES_ORIGINE_REFUS[o.refus_origine] ?? o.refus_origine}</span> : null}
                        </span>
                        <span className="cl-commande-total"><Prix millimes={o.total_millimes} /></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {/* ---------------- Ses avoirs ---------------- */}
            {c.avoirs?.length ? (
              <section className="carte" aria-labelledby="t-avoirs">
                <h2 id="t-avoirs" className="carte-titre-icone"><Icone nom="billet" /> {c.avoirs.length > 1 ? "Ses avoirs" : "Son avoir"}</h2>
                <ul className="cl-avoirs" role="list">
                  {c.avoirs.map((x) => (
                    <li key={x.code}>
                      <AvoirADonner avoir={x} a={{ prenom, telephone: appel, boutique: boutique.nom }} commande={x.commande} />
                      <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(x.commande)}`} className="lien">Commande {x.commande}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {/* ---------------- Fidélité ---------------- */}
            {fidelite?.actif ? (
              <section className="carte" aria-labelledby="t-fidelite">
                <div className="carte-tete">
                  <div>
                    <h2 id="t-fidelite" className="carte-titre-icone"><Icone nom="etoile" /> Fidélité</h2>
                    <p>
                      <Prix millimes={fidelite.cumul ?? 0} /> d&apos;achats livrés · encore <Prix millimes={fidelite.reste ?? 0} /> pour
                      le prochain bon de {fidelite.remise} %.
                    </p>
                  </div>
                </div>
                {fidelite.bons?.length ? (
                  <ul className="cl-bons" role="list">
                    {fidelite.bons.map((b) => (
                      <li key={b.code}>
                        <code>{b.code}</code> · {b.remise} %
                        <span className="discret"> · {b.utilise ? "utilisé" : b.expire ? "expiré" : b.fin ? `valable jusqu'au ${new Date(b.fin).toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis" })}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="discret">Aucun bon pour le moment.</p>}
              </section>
            ) : null}
            {/* ---------------- Confiance ---------------- */}
            <section className="carte" aria-labelledby="t-confiance">
              <div className="carte-tete">
                <div>
                  <h2 id="t-confiance" className="carte-titre-icone"><Icone nom="bouclier" /> Confiance</h2>
                  <p>En paiement à la livraison, un refus coûte l&apos;aller-retour du livreur. Signalez les clients à risque ; bloquez ceux qui abusent.</p>
                </div>
              </div>
              {juge ? (
                /* Replié tant que le client est « normal » (le cas courant) : ses commandes passent devant.
                   Surveillé ou bloqué, il reste ouvert : on vient souvent pour le rétablir. */
                <details className="cl-pli" open={c.niveau_risque !== "normal" ? true : undefined}>
                  <summary className="btn btn-second btn-petit">
                    {LIBELLES_CONFIANCE[c.niveau_risque]} · Changer la confiance
                  </summary>
                <form action={action} method="post">
                  <input type="hidden" name="action" value="confiance" />
                  <fieldset className="choix cl-niveaux">
                    <legend className="sr-only">Niveau de confiance</legend>
                    {NIVEAUX.map((n) => (
                      <label key={n.cle} className="choix-carte" data-niveau={n.cle}>
                        <input type="radio" name="niveau" value={n.cle} defaultChecked={c.niveau_risque === n.cle} />
                        <span><b>{n.libelle}</b><span className="aide">{n.aide}</span></span>
                      </label>
                    ))}
                  </fieldset>
                  <div className="champ mt-4">
                    <label htmlFor="motif">Pourquoi <span className="discret">(obligatoire pour surveiller ou bloquer)</span></label>
                    <input id="motif" name="motif" maxLength={300} placeholder="Ex. Deux colis refusés à la porte, ne répond plus" />
                  </div>
                  <div className="carte-pied">
                    <span className="aide">Le changement et son motif restent au journal.</span>
                    <button className="btn btn-primaire">Enregistrer</button>
                  </div>
                </form>
                </details>
              ) : (
                <p className="text-petit">
                  <b className="font-medium">{LIBELLES_CONFIANCE[c.niveau_risque]}</b> — {NIVEAUX.find((n) => n.cle === c.niveau_risque)?.aide}
                  <span className="discret"> La confiance d&apos;un client revient à la relation client.</span>
                </p>
              )}
            </section>

          </div>

          <aside className="pile">
            {fichePro && (fichePro.actif || fichePro.compte) ? (
              <CarteComptePro fiche={{ ...fichePro, compte: fichePro.compte ? { ...fichePro.compte, decide_par: nomDe(fichePro.compte.decide_par) } : fichePro.compte, journal: fichePro.journal.map((j) => ({ ...j, auteur: nomDe(j.auteur) })) }} action={action}
                ouvrir={`/gestion/${slug}/clients/pros/ouvrir?client=${c.id}`} enLigne={c.compte}
                whatsapp={lienWhatsApp(appel, messageCompteOuvert(boutique.nom, prenom, hote ? adresseVitrine(hote, hoteConsole) : null, accesDe(fichePro.verification, fichePro.compte?.acces_email)))}
                aDire={proADire ? lienWhatsApp(appel, proADire) : null}
                decide={PEUT_DECIDER_PRO.includes(boutique.role)} maintenant={maintenant} />
            ) : null}

            {/* ---------------- Adresses ---------------- */}
            <section className="carte" aria-labelledby="t-adresses">
              <h2 id="t-adresses" className="carte-titre-icone"><Icone nom="lieu" /> Adresses</h2>
              {c.adresses.length === 0 && c.livraisons.length === 0 ? (
                <p className="discret mt-3 text-petit">Aucune adresse.</p>
              ) : (
                <ul className="cl-adresses mt-3" role="list">
                  {c.adresses.map((a, i) => (
                    <li key={`a-${i}`}>
                      <span className="font-medium">{a.nom}{a.par_defaut ? <span className="ui-etat cl-defaut">Par défaut</span> : null}</span>
                      <span>{a.ligne1}{a.ligne2 ? `, ${a.ligne2}` : ""}</span>
                      <span className="discret">{[a.code_postal, lieu(a.ville, a.gouvernorat)].filter(Boolean).join(" ")}</span>
                    </li>
                  ))}
                  {c.adresses.length === 0
                    ? c.livraisons.map((l, i) => (
                        <li key={`l-${i}`}>
                          <span>{l.ligne1}</span>
                          <span className="discret">{lieu(l.ville, l.gouvernorat)} · {l.fois > 1 ? `${l.fois} commandes` : "1 commande"} à cette adresse</span>
                        </li>
                      ))
                    : null}
                </ul>
              )}
            </section>

            {/* ---------------- Coordonnées ---------------- */}
            {PEUT_SAISIR.includes(boutique.role) ? (
              <details className="carte carte-pli" aria-labelledby="t-coordonnees" open={messages.coordonnees ? true : undefined}>
                <summary>
                  <h2 id="t-coordonnees" className="carte-titre-icone"><Icone nom="crayon" /> Corriger ses coordonnées</h2>
                  <span className="discret">Un nom mal orthographié, un numéro qui a changé.</span>
                </summary>
                <form action={action} method="post" className="formulaire cl-coordonnees">
                  <input type="hidden" name="action" value="coordonnees" />
                  <div className="champ">
                    <label htmlFor="cl-nom">Nom</label>
                    <input id="cl-nom" name="nom" required={!c.raison_sociale} minLength={2} maxLength={80} defaultValue={c.nom_saisi ?? ""} autoComplete="off" placeholder={c.raison_sociale ? "La personne à appeler" : undefined} />
                  </div>
                  <div className="champ">
                    <label htmlFor="cl-raison">Raison sociale <span className="facultatif">(une entreprise)</span></label>
                    <input id="cl-raison" name="raison_sociale" maxLength={120} defaultValue={c.raison_sociale ?? ""} autoComplete="off" />
                  </div>
                  <div className="champ">
                    <label htmlFor="cl-matricule">Matricule fiscal <span className="facultatif">(facultatif)</span></label>
                    <input id="cl-matricule" name="matricule" maxLength={40} defaultValue={c.matricule_fiscal ?? ""} autoComplete="off" />
                  </div>
                  <div className="champ">
                    <label htmlFor="cl-telephone">Téléphone</label>
                    <input id="cl-telephone" name="telephone" inputMode="tel" defaultValue={telephoneLisible(c.telephone)} readOnly={c.compte} aria-describedby={c.compte ? "cl-compte-aide" : undefined} autoComplete="off" />
                  </div>
                  <div className="champ">
                    <label htmlFor="cl-email">E-mail <span className="facultatif">(facultatif)</span></label>
                    <input id="cl-email" name="email" type="email" maxLength={254} defaultValue={c.email ?? ""} readOnly={c.compte} aria-describedby={c.compte ? "cl-compte-aide" : undefined} autoComplete="off" />
                  </div>
                  {c.compte ? (
                    <p className="aide" id="cl-compte-aide">Ce client a un compte sur votre vitrine : il se connecte avec ce numéro, et change lui-même son numéro et son e-mail dans « Mon compte ». Vous corrigez son nom.</p>
                  ) : (
                    <p className="aide">Ses commandes déjà passées gardent les coordonnées de leur jour.</p>
                  )}
                  <div className="carte-pied"><button type="submit" className="btn btn-primaire">Enregistrer</button></div>
                </form>
              </details>
            ) : null}

            {/* ---------------- Note ---------------- */}
            <section className="carte" aria-labelledby="t-note">
              <h2 id="t-note" className="carte-titre-icone"><Icone nom="note" /> Note de l&apos;équipe</h2>
              {juge ? (
                <form action={action} method="post" className="pile mt-3" style={{ gap: ".75rem" }}>
                  <input type="hidden" name="action" value="note" />
                  <label htmlFor="note" className="sr-only">Note interne</label>
                  <textarea id="note" name="note" rows={4} maxLength={2000} defaultValue={c.note_interne ?? ""}
                    placeholder="Ex. Préfère être appelé après 18 h ; sonner deux fois." />
                  <div className="flex items-center justify-between gap-3">
                    <span className="aide">Jamais montrée au client.</span>
                    <button className="btn btn-second btn-petit">Enregistrer la note</button>
                  </div>
                </form>
              ) : (
                <p className="mt-3 text-petit">{c.note_interne ?? <span className="discret">Aucune note.</span>}</p>
              )}
            </section>

            {/* ---------------- Journal ---------------- */}
            <section className="carte" aria-labelledby="t-journal">
              <h2 id="t-journal" className="carte-titre-icone"><Icone nom="journal" /> Journal de confiance</h2>
              {c.journal.length === 0 ? (
                <p className="discret mt-3 text-petit">Jamais signalé.</p>
              ) : (
                <ol className="bo-journal mt-3">
                  {c.journal.map((j, i) => (
                    <li key={`${j.le}-${i}`}>
                      <span className="bo-journal-point" aria-hidden="true" />
                      <span className="bo-journal-texte">
                        {LIBELLES_CONFIANCE[j.avant?.niveau ?? "normal"]} → {LIBELLES_CONFIANCE[j.apres?.niveau ?? "normal"]}
                        {j.apres?.motif ? <span className="bo-journal-detail"> — {j.apres.motif}</span> : null}
                      </span>
                      <span className="bo-journal-meta">{nomDe(j.auteur) ?? "SkanEcom"} · {quand(j.le, maintenant)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
