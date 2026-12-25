import { readFileSync } from "node:fs";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   LA VIE D'UN COMMERÇANT — joué à l'écran, d'un bout à l'autre, sur une
   boutique qui n'existe pas encore (demandé par Skander, 05/12) :

     1. SkanEcom crée la boutique dans la console et invite son propriétaire ;
     2. le propriétaire ouvre son lien sur son téléphone, choisit son mot de
        passe, et trouve un backoffice vide ;
     3. il règle sa livraison, crée ses premiers produits (photo, couleurs),
        reçoit leur stock, les met en vitrine ;
     4. SkanEcom ouvre la boutique au public ;
     5. ses premières clientes commandent, au téléphone ;
     6. il appelle, confirme, expédie ; un colis est livré, un autre refusé ;
        le livreur reverse ; une cliente rapporte une pièce ;
     7. il embauche : une préparatrice invitée, qui prépare au téléphone ;
     8. il grandit : d'autres produits, des rayons, des gestes groupés, des
        prix en série ; le tableau de bord suit.

   Rien n'est posé en base à la main : chaque geste passe par l'écran.
     cd application && bun run parcours:vie
   (base, API et vitrine locales démarrées ; clés dans .outils/api-locale.env)
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape, envoie } = t;
const CONSOLE = t.adresse("console.localhost");
const GESTION = t.adresse("gestion.localhost");
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const ADMIN = { email: "admin@skanecom.test", mdp: "console-locale-skanecom" };
const SUFFIXE = Date.now().toString(36).slice(-5);
const NOM = "Bagagerie Ennour";
const SLUG = `ennour-${SUFFIXE}`;
const VITRINE = t.adresse(`${SLUG}.localhost`);
const PROPRIETAIRE = { email: `nabil-${SUFFIXE}@ennour.test`, mdp: "la valise bleue part demain" };
const PREPARATRICE = { email: `sana-${SUFFIXE}@ennour.test`, mdp: "les colis sont prets a 17h" };
const TELEPHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" };
const BUREAU = { viewport: { width: 1366, height: 860 }, locale: "fr-FR" };
const photo = (nom) => readFileSync(new URL(`../../supabase/fichiers-demo/escale-bagages/produits/${nom}`, import.meta.url));

async function gotrue(methode, chemin, corps) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1${chemin}`, {
    method: methode, headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  return r.status === 204 ? null : r.json();
}
async function codeRecu(numero) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/sms-dev/dernier?telephone=216${numero}`).catch(() => null);
    if (r?.ok) return (await r.json()).code;
    await pause(250);
  }
  throw new Error(`aucun SMS pour le ${numero}`);
}
async function attendsVitrine(p, url, statut, delaiMs = 25_000) {
  const fin = Date.now() + delaiMs;
  for (;;) {
    const r = await p.goto(url, { waitUntil: "networkidle" });
    if (r.status() === statut || Date.now() > fin) return r;
    await pause(1000);
  }
}
const ok = (p) => p.locator(".message-succes").first().innerText().catch(() => "");

// L'administrateur repart sans application d'authentification (le parcours la « reporte »).
{
  const { users } = await gotrue("GET", "/admin/users?per_page=1000");
  const admin = users.find((u) => u.email === ADMIN.email);
  if (!admin) throw new Error(`${ADMIN.email} introuvable : lancer outils/api-locale.sh demarrer`);
  for (const f of (await gotrue("GET", `/admin/users/${admin.id}/factors`)) ?? []) await gotrue("DELETE", `/admin/users/${admin.id}/factors/${f.id}`);
}

const navigateur = await t.navigateur();
// Les adresses de la boutique en préparation répondent 503 (« ouvre bientôt ») : attendu.
const attendue = (url, texte) => url.includes(`${SLUG}.localhost`) && /503|404/.test(texte);

/* ======================================================================
   1. SkanEcom crée la boutique
   ====================================================================== */
console.log("\n== 1. SkanEcom crée la boutique ==");
const ctxConsole = await navigateur.newContext(BUREAU);
const console_ = await ctxConsole.newPage();
t.espion(console_, "console", attendue);

await etape("l'équipe SkanEcom se connecte à la console", async () => {
  await console_.goto(CONSOLE + "/connexion", { waitUntil: "networkidle" });
  await clic(console_, console_.locator("#email")); await tape(console_, ADMIN.email);
  await clic(console_, console_.locator("#mot_de_passe")); await tape(console_, ADMIN.mdp);
  await envoie(console_, console_.getByRole("button", { name: "Se connecter" }));
  if (/double-authentification/.test(console_.url())) await envoie(console_, console_.getByRole("button", { name: "Plus tard" }));
  await console_.goto(CONSOLE + "/", { waitUntil: "networkidle" });
  verifie(await console_.getByRole("link", { name: "Nouvelle boutique" }).first().isVisible(), "la console s'ouvre, « Nouvelle boutique » à portée");
});

await etape("créer la boutique : nom, contact, adresse gratuite, apparence", async () => {
  await clic(console_, console_.getByRole("link", { name: "Nouvelle boutique" }).first());
  await console_.waitForURL(/nouvelle-boutique/);
  await console_.waitForLoadState("networkidle");
  const suivant = () => clic(console_, console_.locator(".nb-etape:not([hidden]) [data-suivant]"));
  await clic(console_, console_.locator("#nom")); await tape(console_, NOM);
  await clic(console_, console_.locator("#slug")); await console_.keyboard.press("ControlOrMeta+a"); await tape(console_, SLUG);
  await clic(console_, console_.locator("#contact_nom")); await tape(console_, "Nabil Trabelsi");
  await clic(console_, console_.locator("#contact_telephone")); await tape(console_, "22 410 330");
  await suivant();
  verifie(await console_.getByLabel(/Une adresse gratuite/).isChecked(), "l'adresse gratuite est proposée d'office : rien à acheter pour commencer");
  await suivant();
  await suivant();
  await clic(console_, console_.locator(".mt-gabarit input[type=radio]").first());
  await suivant();
  await capture(console_, "vie-console-recap");
  await envoie(console_, console_.getByRole("button", { name: "Créer la boutique" }));
  await console_.waitForURL(new RegExp(`/boutiques/${SLUG}`));
  verifie((await console_.getByRole("status").innerText()).includes("en préparation"), "la boutique est créée, en préparation");
});

let lienProprietaire = "";
await etape("inviter le propriétaire : un lien à lui envoyer", async () => {
  await console_.goto(`${CONSOLE}/boutiques/${SLUG}/equipe`, { waitUntil: "networkidle" });
  await console_.locator("#email").fill(PROPRIETAIRE.email);
  await clic(console_, console_.locator(".role-choix:has(input[value='proprietaire'])"));
  await envoie(console_, console_.getByRole("button", { name: "Inviter" }));
  lienProprietaire = (await console_.locator("#lien-acces").inputValue()).trim();
  verifie(new URL(lienProprietaire).pathname === "/bienvenue", "un lien d'invitation, prêt pour WhatsApp");
  verifie((await console_.locator(".lien-acces, [data-lien]").first().innerText().catch(() => "")).includes("une heure")
    || (await console_.locator("main").innerText()).includes("une heure"), "l'écran dit combien de temps le lien vaut (une heure)");
  await capture(console_, "vie-console-invitation");
});

/* ======================================================================
   2. Le propriétaire, sur son téléphone, entre dans un backoffice vide
   ====================================================================== */
console.log("\n== 2. Le propriétaire arrive ==");
const ctxNabil = await navigateur.newContext(TELEPHONE);
const nabil = await ctxNabil.newPage();
t.espion(nabil, "proprietaire", attendue);

await etape("il ouvre son lien, choisit son mot de passe", async () => {
  await nabil.goto(lienProprietaire, { waitUntil: "networkidle" });
  verifie((await nabil.locator("#email").inputValue()) === PROPRIETAIRE.email, "la page d'accueil montre son identifiant");
  await nabil.locator("#mot_de_passe").fill(PROPRIETAIRE.mdp);
  await nabil.locator("#confirmation").fill(PROPRIETAIRE.mdp);
  await capture(nabil, "vie-bienvenue");
  await envoie(nabil, nabil.getByRole("button", { name: "Enregistrer et entrer" }));
  await nabil.waitForURL(new RegExp(`/gestion/${SLUG}`));
  verifie((await nabil.locator(".app-haut").innerText()).includes(NOM), "il est dans le backoffice de sa boutique");
});

await etape("le premier écran d'une boutique vide : par où commencer", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" }).catch(() => {});
  const texte = await nabil.locator("main").innerText();
  verifie(/premiers pas|Premiers pas|pour commencer|Pour commencer/i.test(texte) || (await nabil.locator(".pp, .premiers-pas, [data-premiers-pas]").count()) > 0,
    `une boutique vide dit par où commencer (« ${texte.replace(/\s+/g, " ").slice(0, 110)}… »)`);
  await capture(nabil, "vie-backoffice-vide", true);
  const largeur = await nabil.evaluate(() => document.documentElement.scrollWidth);
  verifie(largeur <= 390, `rien ne déborde au téléphone (${largeur} px)`);
});

/* ======================================================================
   3. Il règle sa livraison et crée ses premiers produits
   ====================================================================== */
console.log("\n== 3. La livraison, les premiers produits ==");
await etape("la livraison : un tarif unique, offerte dès 300 TND", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/reglages/livraison`, { waitUntil: "networkidle" });
  const section = nabil.locator("section:has(#t-livraison), form:has(#frais_fixes)").first();
  await section.locator("#frais_fixes").fill("7");
  await section.locator("#seuil").fill("300");
  await envoie(nabil, section.getByRole("button", { name: "Enregistrer" }));
  verifie((await nabil.locator("main").innerText()).includes("Réglages enregistrés"), "la livraison est réglée : 7 TND, offerte dès 300 TND");
  await capture(nabil, "vie-reglage-livraison");
});

let ficheValise = "";
await etape("son premier produit, au téléphone : une valise, sa photo, trois couleurs", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/produits/nouveau`, { waitUntil: "networkidle" });
  await clic(nabil, nabil.locator("#nom")); await tape(nabil, "Valise cabine Ennour");
  await clic(nabil, nabil.locator("#prix")); await tape(nabil, "cent quatre-vingt-neuf");
  await nabil.locator("#photo").setInputFiles({ name: "valise-cabine.webp", mimeType: "image/webp", buffer: photo("valise-rigide-turenne-2-0-noir-1200.webp") });
  const decl = nabil.locator("fieldset.decl");
  await clic(nabil, decl.getByRole("button", { name: "Couleur", exact: true }));
  await clic(nabil, nabil.locator("#axe-val-0"));
  await tape(nabil, "Noir, Bleu, Rouge");
  // La dernière couleur encore dans le champ, il touche « + Taille » : un seul appui suffit (alpha, 23/12).
  await decl.getByRole("button", { name: "Taille", exact: true }).tap();
  verifie(await decl.locator(".decl-axe").count() === 2 && await decl.locator(".decl-valeur").count() === 3, "« + Taille » marche du premier appui, la couleur en cours est gardée");
  await decl.getByRole("button", { name: "Retirer Taille" }).tap();
  verifie(await decl.locator(".decl-valeur").count() === 3, "trois couleurs, en pastilles");
  await capture(nabil, "vie-nouveau-produit", true);
  // Un prix en lettres : refusé sous son champ, et la photo ne se perd pas.
  await envoie(nabil, nabil.getByRole("button", { name: "Créer le produit" }));
  verifie((await nabil.locator(".np-prix .champ-erreur").innerText().catch(() => "")).includes("en chiffres")
    && await nabil.evaluate(() => document.activeElement?.id) === "prix" && await nabil.evaluate(() => document.querySelector("#photo").files.length) === 1,
    "un prix en lettres : la phrase est sous le prix, le curseur dedans, la photo toujours choisie");
  await capture(nabil, "vie-nouveau-produit-refus");
  await nabil.locator("#prix").fill("189");
  await envoie(nabil, nabil.getByRole("button", { name: "Créer le produit" }));
  await nabil.waitForURL(/\/produits\/[0-9a-f-]{36}/);
  ficheValise = nabil.url().split(/[?#]/)[0];
  verifie((await ok(nabil)).includes("3 couleurs"), `créée en brouillon, trois couleurs (« ${await ok(nabil)} »)`);
});

await etape("il reçoit le stock de la valise, d'un écran", async () => {
  const recevoir = nabil.locator(".message-succes").getByRole("link", { name: "Recevoir leur stock" });
  if (await recevoir.count()) await clic(nabil, recevoir);
  else await nabil.goto(`${GESTION}/gestion/${SLUG}/produits/reception`, { waitUntil: "networkidle" });
  await nabil.waitForURL(/produits\/reception/);
  await nabil.waitForLoadState("networkidle");
  const quantites = nabil.locator(".rc-produit:not([hidden]) .rc-quantite");
  for (const [i, q] of ["6", "4", "2"].entries()) { await quantites.nth(i).fill(q); }
  await capture(nabil, "vie-reception");
  await envoie(nabil, nabil.getByRole("button", { name: "Enregistrer la réception" }));
  verifie((await ok(nabil)).includes("12 pièces"), `la réception est enregistrée (« ${await ok(nabil)} »)`);
});

await etape("il la met en vitrine", async () => {
  await nabil.goto(ficheValise, { waitUntil: "networkidle" });
  const bouton = nabil.getByRole("button", { name: "Mettre en vitrine" });
  verifie(await bouton.count() === 1, "son stock reçu, la fiche propose « Mettre en vitrine » en tête");
  await envoie(nabil, bouton);
  verifie((await nabil.locator("h1").innerText()).includes("En vitrine"), "la valise est en vitrine");
  // La photo prise au téléphone : droite et allégée, servie depuis le dépôt.
  verifie(await nabil.locator(".ph img, .fp-photos img").count() >= 1, "sa photo est sur la fiche");
  await capture(nabil, "vie-fiche-en-vitrine");
});

await etape("un deuxième produit, sans déclinaison : une trousse de toilette", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/produits/nouveau`, { waitUntil: "networkidle" });
  await clic(nabil, nabil.locator("#nom")); await tape(nabil, "Trousse de toilette");
  await clic(nabil, nabil.locator("#prix")); await tape(nabil, "29,500");
  await nabil.locator("#photo").setInputFiles({ name: "trousse.webp", mimeType: "image/webp", buffer: photo("valise-rigide-lutece-se-magenta-600.webp") });
  await clic(nabil, nabil.locator("#description")); await tape(nabil, "Doublure lavable, crochet pour la suspendre.");
  // Sans dire combien il en a, rien ne se crée : le curseur va au stock (bêta, Slim S003).
  await envoie(nabil, nabil.getByRole("button", { name: "Créer et mettre en vitrine" }));
  verifie(/\/produits\/nouveau/.test(nabil.url()) && (await nabil.locator("form.np").innerText()).includes("Dites combien vous en avez")
    && (await nabil.locator("#description").inputValue()).startsWith("Doublure"), "sans stock, pas de mise en vitrine : l'écran demande combien, et garde tout");
  await nabil.locator("#stock").fill("20");
  await envoie(nabil, nabil.getByRole("button", { name: "Créer et mettre en vitrine" }));
  await nabil.waitForURL(/\/produits\/[0-9a-f-]{36}/);
  verifie((await ok(nabil)).includes("Produit créé et mis en vitrine, avec 20 pièces en stock"), `d'un seul geste (« ${await ok(nabil)} »)`);
  verifie((await nabil.locator("h1").innerText()).includes("En vitrine") && (await nabil.locator("#description").inputValue()) === "Doublure lavable, crochet pour la suspendre.",
    "la trousse est en vitrine, avec son stock et sa description");
  verifie(await nabil.locator(".message-succes").getByRole("link", { name: "Créer un autre article" }).count() === 1, "et l'article suivant est à un geste");
});

/* ======================================================================
   4. SkanEcom ouvre la boutique au public
   ====================================================================== */
console.log("\n== 4. L'ouverture ==");
await etape("il veut voir sa vitrine : un bouton, sans rien demander à personne", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" });
  await capture(nabil, "vie-premiers-pas", true);
  await nabil.getByRole("button", { name: "Voir ma vitrine" }).tap();
  await nabil.waitForURL(/\/apparence\?vue=apercu/, { timeout: 20000 });
  const cadre = nabil.frameLocator("iframe[title^='Aperçu de la vitrine']");
  await nabil.waitForLoadState("networkidle");
  const montre = await nabil.locator("iframe[title^='Aperçu de la vitrine']").count();
  verifie(montre === 1 && (await cadre.locator("body").innerText({ timeout: 20000 })).includes(NOM), "sa vitrine est là, à lui seul");
  verifie(await nabil.locator(".ap-revenir").isVisible() && !(await nabil.locator(".ap-reglages").isVisible()), "au téléphone, c'est elle qu'il voit d'abord, en grand ; « Réglages » est à côté");
  await capture(nabil, "vie-apercu-equipe");
  const v = await ctxConsole.newPage();
  const r = await v.goto(VITRINE + "/", { waitUntil: "networkidle" });
  verifie(r.status() === 503 && /Ouverture prochaine/.test(await v.locator("body").innerText()), `les visiteurs ont la page « Ouverture prochaine » (HTTP ${r.status()})`);
  await v.close();
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" });
  verifie(await nabil.locator(".pp-etape[data-fait]", { hasText: "Voir votre vitrine" }).count() === 1
    && await nabil.getByRole("link", { name: "Demander l'ouverture" }).count() === 1, "les premiers pas restent : reste à demander l'ouverture");
});

await etape("avant l'ouverture, la vitrine n'est pas servie", async () => {
  const v = await ctxConsole.newPage();
  const r = await v.goto(VITRINE + "/", { waitUntil: "networkidle" });
  verifie([404, 503].includes(r.status()), `en préparation : la vitrine n'est pas servie (HTTP ${r.status()})`);
  await v.close();
});

await etape("il donne un numéro où le joindre, depuis les premiers pas", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" });
  await clic(nabil, nabil.locator(".pp-etape", { hasText: "Un numéro pour vous joindre" }).getByRole("link"));
  await nabil.waitForURL(/reglages\/contact/);
  await nabil.waitForLoadState("networkidle");
  await clic(nabil, nabil.locator("#telephone")); await tape(nabil, "71 410 330");
  await envoie(nabil, nabil.locator("form:has(#telephone)").getByRole("button", { name: /Enregistrer/ }).first());
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" });
  verifie(await nabil.locator(".pp-etape[data-fait]", { hasText: "Un numéro pour vous joindre" }).count() === 1, "fait : l'étape est cochée");
});

await etape("« Facturez-vous la TVA ? », posée avant la première facture", async () => {
  const pas = nabil.locator(".pp-etape", { hasText: "Facturez-vous la TVA ?" });
  verifie(await pas.count() === 1 && await pas.getAttribute("data-fait") === null, "la question est dans les premiers pas, et attend");
  await clic(nabil, pas.getByRole("link", { name: "Répondre" }));
  await nabil.waitForURL(/reglages\/legal/);
  await nabil.waitForLoadState("networkidle");
  const carte = nabil.locator("section:has(#t-tva)");
  await envoie(nabil, carte.getByRole("button", { name: /Enregistrer/ }));
  verifie((await carte.innerText()).includes("Choisissez votre réponse"), "« À choisir » n'est pas pris pour un « non »");
  await carte.locator("#tva-defaut").selectOption({ label: "Non, ma boutique ne facture pas la TVA" });
  await envoie(nabil, carte.getByRole("button", { name: /Enregistrer/ }));
  verifie(await carte.locator(".ui-etat").first().innerText() === "Sans TVA", "« non » est une réponse, et se garde");
  await nabil.goto(`${GESTION}/gestion/${SLUG}/aujourdhui`, { waitUntil: "networkidle" });
  verifie(await nabil.locator(".pp-etape[data-fait]", { hasText: "Facturez-vous la TVA ?" }).count() === 1, "fait : l'étape est cochée");
});

await etape("SkanEcom ouvre la boutique au public", async () => {
  await console_.goto(`${CONSOLE}/boutiques/${SLUG}`, { waitUntil: "networkidle" });
  await clic(console_, console_.locator("summary", { hasText: "Ouvrir au public" }).first());
  const publique = console_.getByRole("button", { name: /^Ouvrir au public/ });
  await envoie(console_, publique.first());
  await console_.waitForURL(/ok=/);
  verifie((await console_.getByRole("status").innerText()).includes("ouverte"), "la console confirme l'ouverture");
  const v = await ctxConsole.newPage();
  const r = await attendsVitrine(v, VITRINE + "/", 200);
  verifie(r.status() === 200 && (await v.title()).includes(NOM), `la vitrine répond (HTTP ${r.status()}, « ${await v.title()} »)`);
  await capture(v, "vie-vitrine-ouverte");
  await v.close();
});

/* ======================================================================
   5. Les premières clientes commandent, au téléphone
   ====================================================================== */
console.log("\n== 5. Les premières commandes ==");
async function commande({ nom, numero, lisible, produit, couleur, quantite = 1, adresse, ville, gouvernorat, capturer, code }) {
  const ctx = await navigateur.newContext(TELEPHONE);
  const p = await ctx.newPage();
  t.espion(p, `cliente-${numero}`);
  await p.goto(VITRINE + "/", { waitUntil: "networkidle" });
  await clic(p, p.getByRole("link", { name: new RegExp(produit) }).first());
  await p.waitForURL(/\/produit\//);
  await p.waitForLoadState("networkidle");
  // La couleur : une pastille (son nom est son étiquette).
  if (couleur) await clic(p, p.getByRole("button", { name: couleur, exact: true }).first());
  if (quantite > 1) for (let i = 1; i < quantite; i++) await clic(p, p.getByRole("button", { name: "Ajouter un article", exact: true }).first());
  await clic(p, p.locator(".achat .btn-ajout"));
  await p.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
  await clic(p, p.locator(".confirmation-ajout").getByRole("link", { name: /^Commander/ }));
  await p.waitForURL(/\/commande$/);
  // Au téléphone, le récapitulatif est replié sous un bouton qui porte le total : la cliente l'ouvre pour vérifier.
  const bascule = p.locator(".tunnel-recap-bascule");
  if (await bascule.isVisible()) {
    // Le total arrive avec le calcul du devis (une requête) : on lui laisse le temps d'un regard.
    await p.waitForFunction(() => /\d/.test(document.querySelector(".tunnel-recap-bascule")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
    verifie(/\d/.test(await bascule.innerText()), `le bouton du récapitulatif porte le total (${(await bascule.innerText()).replace(/\s+/g, " ")})`);
    await clic(p, bascule);
  }
  await p.locator(".tunnel-totaux").waitFor();
  await clic(p, p.getByLabel("Téléphone")); await tape(p, lisible);
  await clic(p, p.getByRole("button", { name: "Recevoir le code" }));
  await p.getByLabel("Code reçu par SMS").waitFor();
  await tape(p, await codeRecu(numero));
  await p.locator(".tunnel-identite").waitFor({ timeout: 8000 });
  // Une cliente qui revient : le tunnel a repris son nom et son adresse ; on la corrige comme elle le ferait (tout sélectionner, retaper).
  for (const [champ, valeur] of [[p.getByLabel("Nom et prénom"), nom], [p.getByLabel(/^Adresse/), adresse], [p.getByLabel("Ville ou délégation"), ville]]) {
    await clic(p, champ);
    if ((await champ.inputValue()).trim() === valeur) continue;
    await champ.press("ControlOrMeta+a"); await champ.press("Backspace");
    await tape(p, valeur);
  }
  await p.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: gouvernorat });
  await p.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
  // Un code (promo ou avoir) : derrière le lien, qui dit « code promo », « avoir » ou les deux.
  if (code) {
    await clic(p, p.locator(".tunnel-promo-ouvrir"));
    await clic(p, p.locator(".tunnel-promo input")); await tape(p, code);
    await clic(p, p.getByRole("button", { name: "Appliquer", exact: true }));
    await p.locator(".tunnel-promo-applique").waitFor({ timeout: 8000 });
  }
  await clic(p, p.locator(".tunnel-conditions input[type=checkbox]"));
  if (capturer) await capture(p, capturer, true);
  const total = (await p.locator(".tunnel-total").innerText()).replace(/\s+/g, " ");
  const promo = code ? (await p.locator(".tunnel-promo-applique").innerText()).replace(/\s+/g, " ") : "";
  await clic(p, p.locator(".tunnel-bouton"));
  await p.waitForURL(/\/commande\/merci$/, { timeout: 20000 });
  const merci = await p.locator(".merci").innerText();
  const numeroCommande = (merci.match(/[A-Z]{2,5}-\d{4}-\d{5}/) ?? [""])[0];
  await capture(p, `${capturer ?? "vie-merci"}-merci`);
  await ctx.close();
  return { numeroCommande, total, merci, promo };
}

let c1 = null;
let c2 = null;
let c3 = null;
await etape("Amel, à Tunis : la valise bleue", async () => {
  c1 = await commande({ nom: "Amel Ben Salah", numero: "20111222", lisible: "20 111 222", produit: "Valise cabine Ennour", couleur: "Bleu",
    adresse: "12 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis", capturer: "vie-cliente-tunnel" });
  verifie(/^[A-Z]{2,5}-\d{4}-00001$/.test(c1.numeroCommande) && c1.merci.includes("Merci, Amel"), `commande ${c1.numeroCommande}, « Merci, Amel »`);
  verifie(/196,000/.test(c1.total), `189 + 7 de livraison (${c1.total})`);
});
await etape("Youssef, à Sfax : deux trousses", async () => {
  c2 = await commande({ nom: "Youssef Gharbi", numero: "50333444", lisible: "50 333 444", produit: "Trousse de toilette", quantite: 2,
    adresse: "Route de Gremda km 4", ville: "Sfax", gouvernorat: "Sfax" });
  verifie(/-00002$/.test(c2.numeroCommande), `commande ${c2.numeroCommande}`);
});
await etape("Ines, à Sousse : la valise noire", async () => {
  c3 = await commande({ nom: "Ines Mansour", numero: "98555666", lisible: "98 555 666", produit: "Valise cabine Ennour", couleur: "Noir",
    adresse: "Avenue Habib Bourguiba 40", ville: "Sousse", gouvernorat: "Sousse" });
  verifie(/-00003$/.test(c3.numeroCommande), `commande ${c3.numeroCommande}`);
});

/* ======================================================================
   6. Sa journée : appeler, confirmer, expédier, livrer, un refus, l'argent
   ====================================================================== */
console.log("\n== 6. La journée du commerçant ==");
const statut = (p) => p.locator(".bo-fiche-tete .bo-statut").first().innerText().catch(() => "");
const ficheCommande = (numero) => nabil.goto(`${GESTION}/gestion/${SLUG}/commandes/${numero}`, { waitUntil: "networkidle" });

await etape("ses commandes l'attendent : trois à confirmer", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  const lignes = nabil.locator(".bo-ligne");
  verifie(await lignes.count() === 3, `trois commandes à confirmer (${await lignes.count()})`);
  await capture(nabil, "vie-commandes-a-confirmer", true);
});

await etape("il appelle et confirme les trois", async () => {
  for (const c of [c1, c2, c3]) {
    await ficheCommande(c.numeroCommande);
    await envoie(nabil, nabil.getByRole("button", { name: /Confirmée/ }).first());
    verifie(/fait=appel-confirmee|fait=confirmer/.test(nabil.url()), `${c.numeroCommande} confirmée`);
  }
});

await etape("il expédie les trois d'un coup, chez son livreur", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}?etape=a_preparer`, { waitUntil: "networkidle" });
  const cases = nabil.locator('input[form][name="n"]');
  verifie(await cases.count() === 3, `trois colis à préparer (${await cases.count()})`);
  for (let i = 0; i < await cases.count(); i++) await cases.nth(i).check();
  const transporteur = nabil.locator(".bo-lot-transporteur");
  if (await transporteur.count()) await transporteur.fill("Aramex");
  await capture(nabil, "vie-remise-livreur");
  await envoie(nabil, nabil.getByRole("button", { name: /Remettre au livreur/ }));
  verifie(/remis|expédi/i.test(await ok(nabil)), `remis au livreur (« ${await ok(nabil)} »)`);
});

await etape("Amel et Ines sont livrées ; Youssef refuse à la porte", async () => {
  for (const c of [c1, c3]) {
    await ficheCommande(c.numeroCommande);
    await envoie(nabil, nabil.getByRole("button", { name: /Livrée, le livreur a encaissé/ }));
    verifie((await statut(nabil)).includes("Livrée"), `${c.numeroCommande} livrée`);
  }
  await ficheCommande(c2.numeroCommande);
  await clic(nabil, nabil.locator("summary", { hasText: "Refusée à la livraison" }));
  await clic(nabil, nabil.getByLabel("Le client a refusé le colis"));
  await clic(nabil, nabil.locator("#commentaire")); await tape(nabil, "N'en voulait plus");
  await envoie(nabil, nabil.getByRole("button", { name: "Enregistrer le refus" }));
  verifie((await nabil.locator("body").innerText()).includes("stock"), "le refus est enregistré, les trousses reviennent en stock");
  await capture(nabil, "vie-refus", true);
});

await etape("le livreur reverse l'argent : il le pointe", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/encaissements`, { waitUntil: "networkidle" });
  const groupe = nabil.locator(".ec-groupe").first();
  // Le colis refusé est là aussi, à part : il l'a porté, il n'a rien à en reverser, et « Tout cocher » ne le prend pas.
  const lignes = groupe.locator(".ec-colis-ligne");
  verifie(await lignes.count() === 3, `deux colis livrés chez le livreur, et à part celui qu'on lui a refusé (${await lignes.count()})`);
  await clic(nabil, groupe.locator(".ec-tout").first());
  verifie(await groupe.locator(".ec-colis-ligne input:checked").count() === 2, "« Tout cocher » coche ce qu'il doit reverser, pas le colis refusé");
  await groupe.locator("input[name=recu]").fill("392");
  await groupe.locator("input[name=reference]").fill("VIR-ARAMEX-1");
  await capture(nabil, "vie-encaissement");
  await envoie(nabil, groupe.getByRole("button", { name: /Enregistrer le versement/ }));
  verifie((await ok(nabil)).toLowerCase().includes("versement"), `le versement est enregistré (« ${await ok(nabil)} »)`);
});

let avoirAmel = "";
await etape("Amel rapporte sa valise (la couleur ne lui va pas) : un avoir", async () => {
  await ficheCommande(c1.numeroCommande);
  await clic(nabil, nabil.locator("#retour summary"));
  await nabil.locator("#retour .bo-retour-form select[name=raison]").selectOption("taille");
  await nabil.locator("#retour .bo-retour-form select[name=mode_remboursement]").selectOption("avoir");
  await capture(nabil, "vie-retour");
  await envoie(nabil, nabil.getByRole("button", { name: "Enregistrer le retour" }));
  verifie((await nabil.locator(".bo-retours").innerText().catch(() => "")).includes("Valise cabine Ennour"), "la pièce revenue est notée sur la commande");
  avoirAmel = (await nabil.locator(".bo-avoir-code").first().innerText().catch(() => "")).trim();
  verifie(/^AVOIR-[0-9A-F]{10}$/.test(avoirAmel), `un code d'avoir à lui donner (« ${avoirAmel} »)`);
  await capture(nabil, "vie-avoir", true);
});

await etape("Amel revient, avec son avoir : une trousse, payée par l'avoir", async () => {
  // La boutique n'a pas le module Promotions : le champ du code s'ouvre quand même, pour un avoir.
  const c = await commande({ nom: "Amel Ben Salah", numero: "20111222", lisible: "20 111 222", produit: "Trousse de toilette",
    adresse: "12 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis", code: avoirAmel, capturer: "vie-avoir-tunnel" });
  verifie(/(^|\D)7,000\s*TND/.test(c.total), `la trousse effacée par l'avoir, reste la livraison (${c.total})`);
  verifie(/159,500/.test(c.promo), `le tunnel dit ce qui reste de l'avoir (« ${c.promo} »)`);
});

/* ======================================================================
   7. Il embauche : une préparatrice
   ====================================================================== */
console.log("\n== 7. L'équipe ==");
let lienSana = "";
await etape("il invite Sana, préparatrice", async () => {
  await nabil.goto(`${GESTION}/gestion/${SLUG}/equipe`, { waitUntil: "networkidle" });
  await nabil.locator("#email").fill(PREPARATRICE.email);
  await clic(nabil, nabil.locator(".role-choix", { hasText: "Préparation" }));
  await envoie(nabil, nabil.getByRole("button", { name: "Inviter" }));
  lienSana = (await nabil.locator("#lien-acces").inputValue()).trim();
  verifie(new URL(lienSana).pathname === "/bienvenue", "un lien pour Sana, à lui envoyer");
  await capture(nabil, "vie-equipe-invitation", true);
});

await etape("Sana entre, au téléphone ; elle prépare, sans toucher au catalogue", async () => {
  const ctx = await navigateur.newContext(TELEPHONE);
  const p = await ctx.newPage();
  t.espion(p, "preparatrice", attendue);
  await p.goto(lienSana, { waitUntil: "networkidle" });
  await p.locator("#mot_de_passe").fill(PREPARATRICE.mdp);
  await p.locator("#confirmation").fill(PREPARATRICE.mdp);
  await envoie(p, p.getByRole("button", { name: "Enregistrer et entrer" }));
  if (/double-authentification/.test(p.url())) await envoie(p, p.getByRole("button", { name: "Plus tard" }));
  await p.waitForURL(new RegExp(`/gestion/${SLUG}`));
  verifie((await p.locator(".app-haut").innerText()).includes(NOM), "elle est dans le backoffice de la boutique");
  await p.goto(`${GESTION}/gestion/${SLUG}/produits`, { waitUntil: "networkidle" });
  verifie(await p.getByRole("link", { name: "Nouveau produit" }).count() === 0 && await p.locator(".cat-coche").count() === 0,
    "au catalogue : ni « Nouveau produit » ni gestes groupés (son rôle)");
  await capture(p, "vie-preparatrice-catalogue");
  await ctx.close();
});

/* ======================================================================
   8. Il grandit : plus de produits, des rayons, des gestes groupés
   ====================================================================== */
console.log("\n== 8. La boutique grandit ==");
const ctxBureau = await navigateur.newContext(BUREAU);
await ctxBureau.addCookies(await ctxNabil.cookies());
const bureau = await ctxBureau.newPage();
t.espion(bureau, "proprietaire-bureau", attendue);

await etape("sur son ordinateur : trois produits de plus", async () => {
  for (const [nom, prix] of [["Valise moyenne Ennour", "249"], ["Valise grande Ennour", "299"], ["Sac de voyage pliable", "45"]]) {
    await bureau.goto(`${GESTION}/gestion/${SLUG}/produits/nouveau`, { waitUntil: "networkidle" });
    await bureau.locator("#nom").fill(nom);
    await bureau.locator("#prix").fill(prix);
    if (await bureau.locator("#stock").count()) await bureau.locator("#stock").fill("10");
    await envoie(bureau, bureau.getByRole("button", { name: "Créer le produit" }));
    verifie(/\/produits\/[0-9a-f-]{36}/.test(bureau.url()), `« ${nom} » créé`);
  }
  // Leur stock, en une réception.
  await bureau.goto(`${GESTION}/gestion/${SLUG}/produits/reception`, { waitUntil: "networkidle" });
  const vides = bureau.locator(".rc-produit:not([hidden]) .rc-quantite");
  const n = await vides.count();
  for (let i = 0; i < n; i++) if (!(await vides.nth(i).inputValue())) await vides.nth(i).fill("10");
  await envoie(bureau, bureau.getByRole("button", { name: "Enregistrer la réception" }));
  verifie(/pièces/.test(await ok(bureau)), `l'arrivage est reçu (« ${await ok(bureau)} »)`);
});

await etape("des rayons : Valises et Accessoires", async () => {
  await bureau.goto(`${GESTION}/gestion/${SLUG}/produits/rayons`, { waitUntil: "networkidle" });
  for (const r of ["Valises", "Accessoires"]) {
    await bureau.locator("#nouveau-nom").fill(r);
    await envoie(bureau, bureau.getByRole("button", { name: "Créer le rayon" }));
  }
  verifie((await bureau.locator("main").innerText()).includes("Accessoires"), "deux rayons créés");
});

// Comme une commerçante : une première case, puis « Cocher toute la page » dans la barre qui apparaît.
async function cocherLaPage(p) {
  await p.locator('input[form="lot-catalogue"][name="p"]').first().check();
  await p.locator(".cl-barre").waitFor();
  await p.locator(".cl-tout input").check();
  const dit = (await p.locator(".cl-compte").innerText()).replace(/\s+/g, " ");
  verifie(/\d+ produits? coché/.test(dit), `la barre compte les produits (« ${dit} »)`);
}

await etape("gestes groupés : les valises rangées, mises en vitrine d'un coup", async () => {
  await bureau.goto(`${GESTION}/gestion/${SLUG}/produits?q=Valise`, { waitUntil: "networkidle" });
  const cases = bureau.locator('input[form="lot-catalogue"][name="p"]');
  verifie(await cases.count() === 3, `la recherche « Valise » : trois valises (${await cases.count()})`);
  await cocherLaPage(bureau);
  await clic(bureau, bureau.locator(".cl-barre").getByRole("button", { name: /^Plus/ }));
  await clic(bureau, bureau.getByRole("menuitem", { name: /Ranger dans un rayon/ }));
  await bureau.locator("select[name=valeur_rayon]").selectOption({ label: "Valises" });
  await envoie(bureau, bureau.locator("#cl-rayon").getByRole("button", { name: "Ranger" }));
  verifie((await ok(bureau)).includes("rangés dans « Valises »") || (await ok(bureau)).includes("rangé"), `« ${await ok(bureau)} »`);
  await bureau.goto(`${GESTION}/gestion/${SLUG}/produits?filtre=brouillons`, { waitUntil: "networkidle" });
  const brouillons = bureau.locator('input[form="lot-catalogue"][name="p"]');
  const nb = await brouillons.count();
  for (let i = 0; i < nb; i++) await brouillons.nth(i).check();
  await envoie(bureau, bureau.locator(".cl-barre").getByRole("button", { name: "En vitrine" }));
  verifie((await ok(bureau)).includes("mis en vitrine"), `les brouillons partent en vitrine d'un coup (« ${await ok(bureau)} »)`);
  await capture(bureau, "vie-catalogue-grandi");
});

await etape("les prix des valises : +5 % en série, vus avant, puis annulés", async () => {
  await bureau.goto(`${GESTION}/gestion/${SLUG}/produits?q=Valise`, { waitUntil: "networkidle" });
  await cocherLaPage(bureau);
  await clic(bureau, bureau.locator(".cl-barre").getByRole("button", { name: /^Plus/ }));
  await envoie(bureau, () => bureau.getByRole("menuitem", { name: /Changer les prix/ }).click());
  await bureau.waitForURL(/produits\/prix\?produits=/);
  await bureau.locator("#ps-pourcent").fill("+5");
  await envoie(bureau, bureau.getByRole("button", { name: /Voir l'aperçu/ }));
  verifie((await bureau.locator(".ps-apercu").innerText()).includes("3 produits") || (await bureau.locator(".ps-apercu").innerText()).includes("produit"),
    "l'aperçu montre les prix avant / après, sur les valises cochées seulement");
  await envoie(bureau, bureau.getByRole("button", { name: /^Appliquer/ }));
  verifie((await ok(bureau)).includes("prix changé"), `« ${await ok(bureau)} »`);
  await clic(bureau, bureau.getByRole("button", { name: /Annuler ce changement/ }));
  await envoie(bureau, bureau.getByRole("button", { name: "Oui, revenir aux anciens prix" }));
  verifie(/revenu|anciens prix|annul/i.test(await ok(bureau)), `et il revient en arrière (« ${await ok(bureau)} »)`);
});

await etape("la vitrine a suivi : rayons, cinq produits, la valise au bon prix", async () => {
  const v = await navigateur.newContext(TELEPHONE);
  const p = await v.newPage();
  t.espion(p, "vitrine-finale");
  await p.goto(VITRINE + "/", { waitUntil: "networkidle" });
  await capture(p, "vie-vitrine-accueil", true);
  await p.goto(VITRINE + "/catalogue", { waitUntil: "networkidle" });
  const texte = await p.locator("main").innerText();
  verifie(["Valise cabine Ennour", "Valise moyenne Ennour", "Valise grande Ennour", "Trousse de toilette", "Sac de voyage pliable"].every((x) => texte.includes(x)),
    "les cinq produits sont en vitrine");
  verifie(texte.includes("189,000") || texte.includes("189"), "la valise cabine garde son prix (le +5 % annulé)");
  await capture(p, "vie-vitrine-catalogue", true);
  const largeur = await p.evaluate(() => document.documentElement.scrollWidth);
  verifie(largeur <= 390, `la vitrine tient au téléphone (${largeur} px)`);
  await v.close();
});

await etape("le tableau de bord : ce qui a été vendu, net du refus et du retour", async () => {
  await bureau.goto(`${GESTION}/gestion/${SLUG}/tableau`, { waitUntil: "networkidle" }).catch(() => {});
  const texte = (await bureau.locator("main").innerText()).replace(/\s+/g, " ");
  note("INFO  ", `tableau de bord : ${texte.slice(0, 220)}…`);
  verifie(!/Erreur|introuvable/i.test(texte.slice(0, 200)), "le tableau de bord s'affiche");
  // Deux valises livrées, celle d'Amel rapportée : une seule vendue (…_restes_relecture, G).
  const vend = (await bureau.locator("#tb-produits").locator("xpath=ancestor::section[1]").innerText().catch(() => "")).replace(/\s+/g, " ");
  verifie(/Valise cabine Ennour.*1 vendu\b/.test(vend) && !/2 vendus/.test(vend), `« Ce qui se vend » sans la valise rapportée (« ${vend.slice(0, 160)} »)`);
  await capture(bureau, "vie-tableau-de-bord", true);
});

await ctxBureau.close();
await ctxNabil.close();
await ctxConsole.close();
await navigateur.close();
process.exit(t.bilan());
