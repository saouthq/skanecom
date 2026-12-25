import { nomsEquipe } from "@/lib/gestion/noms";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { EnTetePage } from "@/components/console/Coquille";
import { Compteur } from "@/components/console/Compteur";
import { Icone } from "@/components/console/Icone";
import { AllumerOption, fermesDe } from "@/components/console/AllumerOption";
import { BoutonCopier } from "@/components/console/BoutonCopier";
import { Pagination } from "@/components/console/Pagination";
import { RaccourciRecherche } from "@/components/console/Raccourcis";
import { clientSession, exigeMembre } from "@/lib/console/session";
import { DIRECTION } from "@/lib/gestion/tableau";
import { PEUT_ECRIRE_LETTRE, PEUT_RETIRER, type EcranCampagnes, type EcranLettre } from "@/lib/gestion/lettre";
import { Confirmation } from "@/components/console/Confirmation";
import { cadre as chargeCadre } from "@/lib/boutique";
import { adresseHote } from "@/lib/courriels/commandes";
import { courrielCampagne } from "@/lib/courriels/lettre";
import { marqueDeBoutique } from "@/lib/courriels/messages";
import { quand } from "@/lib/gestion/libelles";
import { nomPage } from "@/lib/gestion/visites";
import { dateFr } from "@/lib/dates";

export const metadata: Metadata = { title: "Lettre" };

/* ============================================================================
   LA LETTRE D'INFORMATION (réglage vitrine.lettre) — ceux qui ont coché
   l'accord au pied de la vitrine puis confirmé par le lien reçu : combien,
   depuis quand, semaine par semaine ; la liste, une recherche ; les
   adresses à copier, l'export (avec la preuve de l'accord) ; retirer une
   adresse à la demande de la personne (elle est effacée). Et leur écrire :
   la lettre (un sujet, un texte, un bouton vers une page de la vitrine),
   son aperçu tel qu'il arrivera, un essai à soi, puis l'envoi à tous, suivi
   ici. Pour la direction ; la base revérifie le rôle.
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Tunis" });
const SEMAINE = dateFr({ day: "numeric", month: "short", timeZone: "UTC" });
/** Une page de la liste (la base en rend cinquante : …_listes_paginees.sql). */
const PAR_PAGE = 50;

/** « Semaine du 2 nov. : 1 inscription, 2 départs » — la bulle et les lecteurs d'écran disent la même chose. */
const semaine = (s: { semaine: string; inscrits: number; desinscrits: number }) =>
  `Semaine du ${SEMAINE.format(new Date(s.semaine))} : ${s.inscrits} inscription${s.inscrits > 1 ? "s" : ""}${s.desinscrits ? `, ${s.desinscrits} départ${s.desinscrits > 1 ? "s" : ""}` : ""}`;

export default async function PageLettre({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; page?: string; ok?: string; erreur?: string; carte?: string; brouillon?: string;
                          sujet?: string; texte?: string; lien?: string; lien_libelle?: string; champ?: string }>;
}) {
  const [{ slug }, recherche] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const nomDe = await nomsEquipe(boutique.boutique_id);
  if (!DIRECTION.includes(boutique.role)) {
    // La fonction d'abord : coupée (sans inscrit), l'écran n'existe pour aucun rôle, le même « introuvable »
    // que la direction ; allumée, il est réservé à la direction, et l'avis le dit.
    const { data: etat } = await sb.rpc("gestion_lettre_etat", { p_boutique_id: boutique.boutique_id });
    const e = etat as { actif: boolean; inscrits: number } | null;
    if (e && !e.actif && !e.inscrits) notFound();
    redirect(`/gestion/${slug}?reserve=lettre`);
  }
  const q = (recherche.q ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number.parseInt(recherche.page ?? "1", 10) || 1);
  const [{ data, error }, { data: dc }] = await Promise.all([
    sb.rpc("gestion_lettre", { p_boutique_id: boutique.boutique_id, p_recherche: q || null, p_decalage: (page - 1) * PAR_PAGE }),
    sb.rpc("gestion_lettre_campagnes", { p_boutique_id: boutique.boutique_id }),
  ]);
  if (error) throw new Error(`Lettre illisible : ${error.message}`);
  // Écrire aux inscrits : les lettres, ce que le mois permet encore.
  const ec = (dc ?? null) as EcranCampagnes | null;
  const peutEcrire = PEUT_ECRIRE_LETTRE.includes(boutique.role);
  const enCours = ec?.campagnes.find((x) => x.statut === "en_cours") ?? null;
  const brouillons = ec?.campagnes.filter((x) => x.statut === "brouillon") ?? [];
  const passees = ec?.campagnes.filter((x) => x.statut === "envoyee" || x.statut === "arretee") ?? [];
  // Le brouillon ouvert : celui de l'adresse, sinon le dernier touché ; « nouvelle » : une page blanche.
  const brouillon = recherche.brouillon === "nouvelle" ? null : brouillons.find((x) => x.id === recherche.brouillon) ?? brouillons[0] ?? null;
  // Ce qui était saisi revient après un refus (sinon : le brouillon tel qu'enregistré).
  const saisi = {
    sujet: recherche.sujet ?? brouillon?.sujet ?? "", texte: recherche.texte ?? brouillon?.texte ?? "",
    lien: recherche.lien ?? brouillon?.lien ?? "", lien_libelle: recherche.lien_libelle ?? brouillon?.lien_libelle ?? "",
  };
  // L'aperçu : l'e-mail lui-même, aux couleurs de la boutique, tel qu'un inscrit le recevra.
  let apercu: string | null = null;
  if (brouillon && peutEcrire) {
    try {
      const cadre = await chargeCadre(slug);
      const site = adresseHote(cadre.boutique.hote_principal);
      apercu = courrielCampagne(marqueDeBoutique(cadre, site), brouillon, site, site).html;
    } catch { /* pas d'aperçu : le formulaire reste */ }
  }
  const maintenant = new Date();
  const manque = ec && ec.reste !== null && ec.inscrits > ec.reste;
  const messageCarte = (carte: string | null) => (recherche.carte ?? null) === carte;
  const l = data as EcranLettre;
  const c = l.compteurs;
  if (!l.actif && c.inscrits === 0) notFound();
  const fermes = l.actif ? {} : await fermesDe(sb, boutique.boutique_id);
  const peutRetirer = PEUT_RETIRER.includes(boutique.role);
  const base = `/gestion/${slug}/lettre`;
  const action = `${base}/action`;
  const max = Math.max(1, ...l.semaines.map((s) => s.inscrits));
  const pages = Math.max(1, Math.ceil(l.trouves / PAR_PAGE));
  const lien = (n: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;

  return (
    <>
      <EnTetePage
        titre="Lettre"
        description="Ceux qui ont accepté de recevoir la lettre de la boutique, au pied de la vitrine, et l'ont confirmé par le lien reçu par e-mail. Écrivez-leur d'ici : chaque e-mail porte son lien de désinscription."
        actions={
          <form role="search" method="get" action={base} className="bo-recherche">
            <label htmlFor="q" className="sr-only">Chercher une adresse</label>
            <span className="bo-recherche-champ">
              <Icone nom="recherche" />
              <input id="q" name="q" type="search" className="entree" defaultValue={q} placeholder="Une adresse e-mail" autoComplete="off" />
              <kbd className="bo-recherche-touche" aria-hidden="true">/</kbd>
            </span>
            <RaccourciRecherche cible="q" />
            <button type="submit" className="btn btn-second">Chercher</button>
          </form>
        }
      />

      {recherche.ok && messageCarte(null) ? <p className="message message-succes mb-4" role="status">{recherche.ok}</p> : null}
      {recherche.erreur && messageCarte(null) ? <p className="message message-erreur mb-4" role="alert">{recherche.erreur}</p> : null}
      {!l.actif ? (
        <p className="message mb-4">
          La lettre est coupée : le pied de page ne propose plus l&apos;inscription. Les inscrits restent ici.{" "}
          <AllumerOption slug={slug} role={boutique.role} fermes={fermes} droit="vitrine.lettre" reglages="vitrine" texte="La rallumer" />
        </p>
      ) : null}

      <div className="pile">
        {/* ---------------- Les quatre chiffres ---------------- */}
        <section className="tb-chiffres tb-chiffres-courts" aria-label="Les inscrits">
          <article className="carte tb-chiffre tb-chiffre-fort">
            <p className="tb-libelle">Inscrits</p>
            <p className="tb-valeur"><Compteur valeur={c.inscrits} /></p>
            <p className="tb-detail">accord coché, puis confirmé par e-mail</p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Nouveaux</p>
            <p className="tb-valeur"><Compteur valeur={c.nouveaux_30j} /></p>
            <p className="tb-detail">ces 30 derniers jours</p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">À confirmer</p>
            <p className="tb-valeur"><Compteur valeur={c.a_confirmer} /></p>
            <p className="tb-detail">l&apos;e-mail est parti ; effacés après 7 jours sans clic</p>
          </article>
          <article className="carte tb-chiffre">
            <p className="tb-libelle">Désinscrits</p>
            <p className="tb-valeur"><Compteur valeur={c.desinscrits_30j} /></p>
            <p className="tb-detail">ces 30 derniers jours, adresses effacées</p>
          </article>
        </section>

        {/* ---------------- Écrire à ses inscrits ---------------- */}
        {ec && peutEcrire ? (
          <section className="carte lt-ecrire" aria-labelledby="t-ecrire" id="ecrire">
            <div className="carte-tete">
              <div>
                <h2 id="t-ecrire" className="carte-titre-icone"><Icone nom="crayon" /> Écrire à vos inscrits</h2>
                <p>
                  {ec.inscrits === 0 ? "Personne n'est encore inscrit : préparez votre lettre, elle partira quand il y aura quelqu'un pour la lire."
                    : `Votre lettre partira à ${ec.inscrits} inscrit${ec.inscrits > 1 ? "s" : ""}, à vos couleurs, chacun avec son lien pour se désinscrire.`}
                  {ec.quota !== null ? ` Ce mois-ci : ${ec.envoyes} e-mail${ec.envoyes > 1 ? "s" : ""} parti${ec.envoyes > 1 ? "s" : ""} sur les ${ec.quota} de votre formule.` : ""}
                </p>
              </div>
              {brouillon ? <Link className="btn btn-second btn-petit" href={`${base}?brouillon=nouvelle#ecrire`}><Icone nom="plus" taille={14} /> Nouvelle lettre</Link> : null}
            </div>
            {recherche.ok && messageCarte("ecrire") ? <p className="message message-succes" role="status">{recherche.ok}</p> : null}
            {recherche.erreur && messageCarte("ecrire") ? <p className="message message-erreur" role="alert">{recherche.erreur}</p> : null}

            {enCours ? (
              <div className="lt-envoi" role="status">
                <p className="lt-envoi-titre"><strong>« {enCours.sujet} »</strong> s&apos;envoie : {enCours.partis} sur {enCours.destinataires} parti{enCours.partis > 1 ? "s" : ""}{enCours.echecs ? `, ${enCours.echecs} en échec` : ""}.</p>
                <progress className="lt-avancement" max={Math.max(1, enCours.destinataires)} value={enCours.partis + enCours.echecs} aria-label="Avancement de l'envoi" />
                <p className="discret text-petit">
                  Lancée {enCours.lancee_le ? quand(enCours.lancee_le, maintenant) : ""}{enCours.par ? ` par ${nomDe(enCours.par)}` : ""}. L&apos;envoi se fait par lots, en fond : vous pouvez quitter cette page.{" "}
                  <Link href={`${base}#ecrire`}>Actualiser</Link>
                </p>
                <Confirmation
                  id="arreter-lettre"
                  declencheur="Arrêter l'envoi"
                  titre="Arrêter l'envoi de cette lettre ?"
                  texte={`Les ${enCours.partis} e-mails déjà partis le restent ; les ${Math.max(0, enCours.destinataires - enCours.partis - enCours.echecs)} autres ne partiront pas.`}
                  action={`${base}/campagne`}
                  champs={{ geste: "arreter", id: enCours.id }}
                  bouton="Oui, arrêter l'envoi"
                />
              </div>
            ) : null}

            <form action={`${base}/campagne`} method="post" className="formulaire lt-lettre">
              {brouillon ? <input type="hidden" name="id" value={brouillon.id} /> : null}
              <div className="champ">
                <label htmlFor="lt-sujet">Sujet</label>
                <input id="lt-sujet" name="sujet" required minLength={3} maxLength={120} defaultValue={saisi.sujet} autoComplete="off"
                       aria-invalid={recherche.champ === "sujet" || undefined} placeholder="Les nouveautés de la semaine" aria-describedby="lt-sujet-aide" />
                <span className="aide" id="lt-sujet-aide">La ligne que l&apos;inscrit voit dans sa boîte, avant d&apos;ouvrir.</span>
              </div>
              <div className="champ">
                <label htmlFor="lt-texte">Votre lettre</label>
                <textarea id="lt-texte" name="texte" required minLength={20} maxLength={5000} rows={9} defaultValue={saisi.texte}
                          aria-invalid={recherche.champ === "texte" || undefined} aria-describedby="lt-texte-aide"
                          placeholder={"Bonjour,\n\nCette semaine en boutique…"} />
                <span className="aide" id="lt-texte-aide">Écrivez comme à un client. Une ligne vide sépare deux paragraphes.</span>
              </div>
              <div className="grille-champs lt-bouton">
                <div className="champ">
                  <label htmlFor="lt-libelle">Un bouton <span className="facultatif">(facultatif)</span></label>
                  <input id="lt-libelle" name="lien_libelle" maxLength={40} defaultValue={saisi.lien_libelle} autoComplete="off" placeholder="Voir les nouveautés"
                         aria-invalid={recherche.champ === "lien_libelle" || undefined} />
                </div>
                <div className="champ">
                  <label htmlFor="lt-lien">La page de votre vitrine où il mène</label>
                  <input id="lt-lien" name="lien" maxLength={300} defaultValue={saisi.lien} autoComplete="off" placeholder="/categorie/nouveautes" inputMode="url"
                         aria-invalid={recherche.champ === "lien" || undefined} aria-describedby="lt-lien-aide" />
                  <span className="aide" id="lt-lien-aide">Ce qui suit le nom de votre site, à partir de « / ». « / » seul : l&apos;accueil.</span>
                </div>
              </div>
              <div className="carte-pied lt-gestes">
                <button type="submit" name="geste" value="essai" className="btn btn-second"><Icone nom="courriel" taille={15} /> Enregistrer et m&apos;envoyer un essai</button>
                <button type="submit" name="geste" value="enregistrer" className="btn btn-primaire">Enregistrer le brouillon</button>
              </div>
            </form>

            {brouillon ? (
              <div className="lt-pret">
                {apercu ? (
                  <details className="lt-apercu" open={messageCarte("ecrire") || undefined}>
                    <summary><Icone nom="oeil" taille={15} /> L&apos;aperçu : ce que l&apos;inscrit recevra</summary>
                    <iframe className="lt-apercu-cadre" title="Aperçu de la lettre" sandbox="" srcDoc={apercu} loading="lazy" />
                  </details>
                ) : null}
                <p className="lt-a-enregistrer message message-attention">Vous avez changé la lettre : enregistrez le brouillon avant de l&apos;envoyer.</p>
                <div className="lt-envoyer">
                  {enCours ? <p className="discret">Une lettre est en cours d&apos;envoi : la suivante partira ensuite.</p>
                    : ec.prochaine_le ? <p className="discret">Une lettre par jour au plus : la prochaine pourra partir {quand(ec.prochaine_le, maintenant)}.</p>
                    : ec.inscrits === 0 ? <p className="discret">Personne à qui l&apos;envoyer pour l&apos;instant.</p>
                    : manque ? <p className="message message-attention">Il reste {ec.reste} e-mail{(ec.reste ?? 0) > 1 ? "s" : ""} ce mois-ci dans votre formule, pour {ec.inscrits} inscrits. Écrivez à SkanEcom depuis <Link href={`/gestion/${slug}/assistance/nouveau?categorie=abonnement`}>Assistance</Link> pour en ajouter.</p>
                    : (
                      <Confirmation
                        id="envoyer-lettre"
                        declencheur={<><Icone nom="courriel" taille={15} /> Envoyer à {ec.inscrits} inscrit{ec.inscrits > 1 ? "s" : ""}</>}
                        classeDeclencheur="btn btn-primaire"
                        titre={`Envoyer « ${brouillon.sujet} » à ${ec.inscrits} inscrit${ec.inscrits > 1 ? "s" : ""} ?`}
                        texte="Une lettre partie ne se rattrape pas : relisez l'aperçu, envoyez-vous un essai. Vous pourrez arrêter l'envoi en cours, pas rappeler ce qui est parti."
                        action={`${base}/campagne`}
                        champs={{ geste: "envoyer", id: brouillon.id }}
                        bouton={`Oui, envoyer à ${ec.inscrits} inscrit${ec.inscrits > 1 ? "s" : ""}`}
                      />
                    )}
                  <Confirmation
                    id="supprimer-brouillon"
                    declencheur={<><Icone nom="corbeille" taille={14} /> Supprimer le brouillon</>}
                    titre="Supprimer ce brouillon ?"
                    texte="La lettre est effacée ; rien n'est parti."
                    action={`${base}/campagne`}
                    champs={{ geste: "supprimer", id: brouillon.id }}
                    bouton="Oui, supprimer le brouillon"
                  />
                </div>
              </div>
            ) : null}

            {brouillons.length > 1 ? (
              <p className="lt-brouillons discret text-petit">
                Vos autres brouillons :{" "}
                {brouillons.filter((x) => x.id !== brouillon?.id).map((x, i) => (
                  <span key={x.id}>{i ? " · " : ""}<Link href={`${base}?brouillon=${x.id}#ecrire`}>{x.sujet}</Link></span>
                ))}
              </p>
            ) : null}
          </section>
        ) : null}

        {/* ---------------- Les lettres parties ---------------- */}
        {passees.length ? (
          <section className="carte" aria-labelledby="t-lettres-parties">
            <div className="carte-tete">
              <div>
                <h2 id="t-lettres-parties" className="carte-titre-icone"><Icone nom="journal" /> Les lettres parties</h2>
                <p>Ce que vous avez écrit à vos inscrits, la plus récente d&apos;abord.</p>
              </div>
            </div>
            <ul className="lt-parties" role="list">
              {passees.map((x) => (
                <li key={x.id}>
                  <div>
                    <strong>{x.sujet}</strong>
                    <span className="discret text-petit">{x.lancee_le ? quand(x.lancee_le, maintenant) : ""}{x.par ? ` · ${nomDe(x.par)}` : ""}</span>
                  </div>
                  <span className="lt-parties-chiffres tabular-nums">
                    {x.statut === "arretee" ? <span className="ui-etat ui-etat-ambre">Arrêtée</span> : null}
                    <span>{x.partis} sur {x.destinataires} parti{x.partis > 1 ? "s" : ""}</span>
                    {x.echecs ? <span className="ui-etat ui-etat-rouge">{x.echecs} en échec</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* ---------------- Semaine par semaine ---------------- */}
        <section className="carte" aria-labelledby="lt-semaines">
          <div className="carte-tete">
            <div>
              <h2 id="lt-semaines" className="carte-titre-icone"><Icone nom="graphique" /> Semaine par semaine</h2>
              <p>Les inscriptions confirmées des douze dernières semaines.</p>
            </div>
          </div>
          <ol className="tb-barres lt-barres" aria-label="Inscriptions par semaine">
            {l.semaines.map((s, i) => (
              <li key={s.semaine} style={{ "--i": i } as React.CSSProperties} title={semaine(s)}>
                <span className="tb-barre lt-barre" style={{ blockSize: `${(s.inscrits / max) * 100}%` }} />
                <span className="sr-only">{semaine(s)}</span>
              </li>
            ))}
          </ol>
          <p className="tb-axe" aria-hidden="true">
            <span>{l.semaines[0] ? SEMAINE.format(new Date(l.semaines[0].semaine)) : ""}</span>
            <span>Cette semaine</span>
          </p>
        </section>

        {/* ---------------- Les inscrits ---------------- */}
        <section className="carte" aria-labelledby="lt-liste">
          <div className="carte-tete">
            <div>
              <h2 id="lt-liste" className="carte-titre-icone"><Icone nom="courriel" /> Les inscrits</h2>
              <p>
                {q
                  ? `${l.trouves} adresse${l.trouves > 1 ? "s" : ""} pour « ${q} ».`
                  : "Les plus récents d'abord, avec la page où ils se sont inscrits."}
                {pages > 1 ? " Toutes les adresses sont dans l'export." : ""}
                {/* Collées en « À », chaque inscrit verrait l'adresse de tous les autres. */}
                {l.abonnes.length > 1 ? " Pour leur écrire depuis votre messagerie, collez les adresses en « Cci » : chacun ne voit que la sienne." : ""}
              </p>
            </div>
            {l.abonnes.length ? (
              <div className="lt-outils">
                <BoutonCopier texte={l.abonnes.map((a) => a.email).join(", ")} libelle={pages > 1 ? `Copier les ${l.abonnes.length} de cette page` : `Copier ${l.abonnes.length > 1 ? `les ${l.abonnes.length} adresses` : "l'adresse"}`} classe="btn btn-second btn-petit" />
                {peutRetirer ? (
                  <a className="btn btn-second btn-petit" href={`/gestion/${slug}/export/lettre`} download>
                    <Icone nom="fichier" taille={14} /> Exporter (CSV)
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
          {l.abonnes.length === 0 ? (
            <div className="vide bo-vide">
              <span className="vide-icone"><Icone nom={q ? "recherche" : "courriel"} taille={20} /></span>
              <strong>{q ? "Aucun résultat" : "Pas encore d'inscrit"}</strong>
              <p>{q ? `Aucune adresse inscrite ne contient « ${q} ».` : "Les inscriptions confirmées s'affichent ici, les plus récentes d'abord."}</p>
            </div>
          ) : (
            <ul className="lt-liste" role="list">
              {l.abonnes.map((a) => (
                <li key={a.id} className="lt-ligne">
                  <span className="lt-email">{a.email}</span>
                  <span className="lt-quand">inscrit le {JOUR.format(new Date(a.inscrit_le))}</span>
                  <span className="lt-depuis discret" title="La page où l'inscription a été faite">{a.page ? `via ${nomPage(a.page)}` : ""}</span>
                  {peutRetirer ? (
                    <details className="ft-retirer lt-retirer">
                      <summary className="btn btn-fantome btn-petit" aria-label={`Retirer ${a.email}`}>Retirer…</summary>
                      <form action={action} method="post" className="ft-confirmer">
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="q" value={q} />
                        <p>Son adresse sera effacée, comme s&apos;il s&apos;était désinscrit.</p>
                        <button type="submit" className="btn btn-danger btn-petit">Oui, retirer</button>
                      </form>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <Pagination page={page} pages={pages} total={l.trouves} parPage={PAR_PAGE} lien={lien} unite={["inscrit", "inscrits"]} />
        </section>

        <p className="aide vi-methode">
          <Icone nom="bouclier" taille={14} />{" "}
          <span>
            Chaque inscrit a coché l&apos;accord au pied de la vitrine, puis confirmé d&apos;un clic dans l&apos;e-mail reçu : la phrase
            acceptée et sa date sont dans l&apos;export. Le même lien le désinscrit, à tout moment ; une adresse désinscrite ou retirée est
            effacée.
          </span>
        </p>
      </div>
    </>
  );
}
