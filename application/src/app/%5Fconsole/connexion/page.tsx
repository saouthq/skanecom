// La feuille de la console : ici, pas dans le layout racine (voir ../layout.tsx).
import "../feuille.css";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { acces, accesEquipe, porte } from "@/lib/console/session";
import { Porte } from "@/components/console/Porte";
import { ChampMotDePasse } from "@/components/console/ChampMotDePasse";
import { LienOublie } from "@/components/console/LienOublie";
import { suiteSure } from "@/lib/console/suite";
import { ApplicationBackoffice, ApplicationConsole } from "@/components/console/ApplicationBackoffice";
import { infoConnexion, messageConnexion } from "@/lib/console/messages-porte";

export const metadata: Metadata = { title: "Connexion" };

/* La connexion — celle de la console ou celle du backoffice des boutiques,
   selon l'adresse par laquelle on arrive (lib/console/portes.ts) ; la même
   page tant que les deux adresses n'en font qu'une. Un formulaire HTML
   ordinaire : il marche sans JavaScript, et le mot de passe ne transite que
   par un POST vers /session. Les messages arrivent en codes (?erreur=,
   ?info=), traduits ici : un lien ne fait rien écrire d'autre sur la page
   (lib/console/messages-porte.ts). */
export default async function Connexion({ searchParams }: { searchParams: Promise<{ erreur?: string; attente?: string; email?: string; info?: string; suite?: string; geste?: string }> }) {
  const a = await acces();
  if (a.etat === "ok") redirect("/");
  if (a.etat === "aal1") redirect("/double-authentification");
  if (a.etat === "refuse") {
    const e = await accesEquipe();
    if (e.etat === "ok") redirect("/gestion");
    if (e.etat === "aal1") redirect("/double-authentification");
  }
  const { erreur: codeErreur, attente, email, info: codeInfo, suite: suiteBrute, geste } = await searchParams;
  const erreur = messageConnexion(codeErreur, attente);
  const info = infoConnexion(codeInfo);
  // Une session qui a pris fin : on le dit, et l'on reviendra où l'on était.
  const suite = suiteSure(suiteBrute);
  const par = await porte();

  return (
    <Porte
      titre="Connexion"
      description={par === "console" ? "La console de la plateforme, réservée à l'équipe SkanEcom." : par === "gestion" ? "Le backoffice de votre boutique." : "Le backoffice de votre boutique, ou la console de la plateforme."}
      pied={par === "console"
        ? <>Un second facteur (un code de votre téléphone) protège la console : il vous est demandé à chaque connexion dès qu&apos;il est enregistré.</>
        : par === "gestion"
          ? <>Un second facteur (un code de votre téléphone) peut protéger votre compte : il vous est proposé à la connexion, et exigé si votre boutique le demande.</>
          : <>Un second facteur (un code de votre téléphone) peut protéger votre compte : il vous est proposé à la connexion, et exigé si votre boutique ou SkanEcom le demande.</>}
    >
      {/* À l'adresse des boutiques, le backoffice s'installe sur le téléphone dès la connexion. */}
      {par === "gestion" ? <ApplicationBackoffice slug={null} /> : par === "console" ? <ApplicationConsole /> : null}
      <form action="/session/ouvrir" method="post" className="carte porte-carte formulaire">
        {erreur ? <p className="message message-erreur" role="alert">{erreur}</p> : null}
        {info && !erreur ? <p className="message message-succes" role="status">{info}</p> : null}
        {suite && !erreur ? (
          <p className="message message-attention" role="status">
            {geste
              ? "Votre session a pris fin : votre dernier geste n'a pas été enregistré. Reconnectez-vous, vous reviendrez sur la même page pour le refaire."
              : "Votre session a pris fin. Reconnectez-vous : vous reviendrez sur la même page."}
          </p>
        ) : null}
        {suite ? <input type="hidden" name="suite" value={suite} /> : null}
        <div className="champ">
          <label htmlFor="email">Adresse e-mail</label>
          <input id="email" name="email" type="email" autoComplete="username" required defaultValue={email ?? ""} autoFocus={!email} placeholder="prenom@exemple.tn" />
        </div>
        {/* « Mot de passe oublié ? » s'affiche dans la rangée du libellé, mais vient
            après le champ au clavier : Tab mène de l'adresse au mot de passe. */}
        <div className="champ champ-avec-lien">
          <label htmlFor="mot_de_passe">Mot de passe</label>
          {/* Après un refus, l'adresse est déjà là : c'est le mot de passe qu'on retape. */}
          <ChampMotDePasse id="mot_de_passe" name="mot_de_passe" autoComplete="current-password" autoFocus={Boolean(email)} />
          <LienOublie email={email} />
        </div>
        <button type="submit" className="btn btn-primaire btn-bloc btn-grand">Se connecter</button>
      </form>
    </Porte>
  );
}
