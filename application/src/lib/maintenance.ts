/* ============================================================================
   LE MODE MAINTENANCE — toute la plateforme, ou une boutique (posé dans la
   console : État technique → Dépannage, ou la fiche de la boutique).

   Le proxy le lit avant toute page de la vitrine et répond lui-même une page
   d'attente (HTTP 503, « nous revenons très vite ») : elle tient même quand
   l'application est en cause, puisqu'elle n'en rend rien. L'état se garde
   vingt secondes dans la mémoire du Worker (une lecture de la base par
   isolat et par tranche de vingt secondes) ; si la base ne répond pas, le
   dernier état connu vaut, et à défaut rien n'est fermé.
   ========================================================================== */

import { contraste, plusLisible } from "./couleur";

export type EtatMaintenance = {
  plateforme: { message: string | null; depuis: string } | null;
  /** `ouverte` : elle avait déjà ouvert, ses clients y ont peut-être une commande. */
  boutiques: Record<string, { nom: string; message: string | null; depuis: string; ouverte?: boolean; marque?: MarqueAttente }>;
  noms?: Record<string, string>;
  marques?: Record<string, MarqueAttente>;
};

const VIDE: EtatMaintenance = { plateforme: null, boutiques: {} };
const DUREE = 20_000;
let memoire: { etat: EtatMaintenance; expire: number } | null = null;

export async function etatMaintenance(): Promise<EtatMaintenance> {
  if (memoire && memoire.expire > Date.now()) return memoire.etat;
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
    const r = await fetch(`${url}/rest/v1/rpc/maintenance_etat`, {
      method: "POST",
      headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(1200),
    });
    if (!r.ok) throw new Error(`maintenance_etat : HTTP ${r.status}`);
    const etat = (await r.json()) as EtatMaintenance;
    memoire = { etat: { plateforme: etat?.plateforme ?? null, boutiques: etat?.boutiques ?? {}, noms: etat?.noms, marques: etat?.marques }, expire: Date.now() + DUREE };
    return memoire.etat;
  } catch {
    return memoire?.etat ?? VIDE;
  }
}

/** Pendant une maintenance : ce jeton d'aperçu (« <uuid>.<version> ») est-il le vrai, celui du brouillon de
 *  la boutique ? Sans réponse de la base : non (la page d'attente reste). */
export async function apercuValide(slug: string, jeton: string): Promise<boolean> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
    const r = await fetch(`${url}/rest/v1/rpc/maintenance_apercu`, {
      method: "POST",
      headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
      body: JSON.stringify({ p_slug: slug, p_jeton: jeton.split(".")[0] }),
      signal: AbortSignal.timeout(1200),
    });
    return r.ok && (await r.json()) === true;
  } catch {
    return false;
  }
}

/** Oublier l'état gardé (après un geste de la console, dans le même isolat). */
export function oublierMaintenance(): void {
  memoire = null;
}

const echappe = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const HEX = /^#[0-9A-Fa-f]{6}$/;
const FICHIERS = (process.env.NEXT_PUBLIC_FICHIERS_URL ?? "").replace(/\/+$/, "");

/** La marque d'une boutique pour sa page d'attente (public.maintenance_etat) : ce que sa vitrine montre déjà. */
export type MarqueAttente = {
  fond?: string; encre?: string; accent?: string;
  logo?: string; logo_mode?: "masque" | "image"; logo_ratio?: number;
  whatsapp?: string; telephone?: string; instagram?: string;
};

/** La page d'attente : aux couleurs de la boutique (son fond, son encre, son accent, son logo), ses moyens
 *  de contact pour qui a une question ou une commande en cours, et une page qui se recharge d'elle-même
 *  dès le retour. Sans marque connue (toute la plateforme, base muette) : sobre, claire ou sombre. */
/** Le mot que la console pose quand elle ouvre une boutique « pour l'équipe seulement » : une
 *  boutique qui n'a jamais ouvert ne « revient » pas — la page d'attente parle alors d'ouverture. */
export const MOT_OUVERTURE = "Ouverture prochaine : la boutique se prépare.";
/** Ce message est celui d'une boutique ouverte pour son équipe seulement (une ouverture à venir, pas une panne). */
export const attendOuverture = (message: string | null | undefined): boolean => (message ?? "").trim() === MOT_OUVERTURE;

/** Ses visiteurs ne la voient pas encore : elle se prépare, ou elle n'est ouverte qu'à son équipe. */
export async function pasEncoreOuverte(statut: string, slug: string): Promise<boolean> {
  return statut === "en_preparation" || (statut === "active" && attendOuverture((await etatMaintenance()).boutiques[slug]?.message));
}

export function pageMaintenance(nom: string | null, message: string | null, marque?: MarqueAttente | null, genre: "entretien" | "panne" = "entretien", /** Ses clients gardent leur suivi et leur compte (src/proxy.ts). */ clients = false): Response {
  const panne = genre === "panne";
  const ouverture = !panne && attendOuverture(message);
  const titre = nom ? echappe(nom) : "La boutique";
  const m = marque ?? {};
  const fond = m.fond && HEX.test(m.fond) ? m.fond : null;
  const encre = m.encre && HEX.test(m.encre) ? m.encre : null;
  const accent = m.accent && HEX.test(m.accent) ? m.accent : null;
  const marquee = Boolean(fond && encre && accent);
  const surAccent = accent ? plusLisible(accent, ["#FFFFFF", "#111111", encre ?? "#111111"]) : "#FFFFFF";
  // L'accent sert aux boutons ; trop pâle pour du texte sur le fond, l'encre le remplace.
  const accentTexte = accent && fond && contraste(accent, fond) >= 3 ? accent : (encre ?? "currentColor");
  const ratio = m.logo_ratio && m.logo_ratio > 0 && m.logo_ratio < 12 ? m.logo_ratio : 3;
  const logoUrl = m.logo && /^[a-z0-9][a-z0-9/_.-]*$/.test(m.logo) && !m.logo.includes("..") ? `${FICHIERS}/${m.logo}` : null;
  const logo = logoUrl
    ? m.logo_mode === "image"
      ? `<img class="logo" src="${echappe(logoUrl)}" alt="${titre}" style="aspect-ratio:${ratio}">`
      : `<span class="logo masque" role="img" aria-label="${titre}" style="aspect-ratio:${ratio};-webkit-mask-image:url('${echappe(logoUrl)}');mask-image:url('${echappe(logoUrl)}')"></span>`
    : `<span class="nom">${titre}</span>`;
  const chiffres = (t?: string) => (t ?? "").replace(/[^0-9+]/g, "");
  const wa = chiffres(m.whatsapp).replace(/^\+/, "");
  const tel = chiffres(m.telephone);
  // Le compte (« @maison.selma ») ou l'adresse du profil (« https://instagram.com/maison.selma »,
  // admise par la base) : d'une adresse, on garde le compte, premier segment du chemin.
  const instaBrut = (m.instagram ?? "").trim();
  const instaCompte = /^https?:\/\//i.test(instaBrut)
    ? (/^https?:\/\/(?:[a-z0-9-]+\.)*instagram\.com\/([^/?#]*)/i.exec(instaBrut)?.[1] ?? "")
    : instaBrut;
  const insta = instaCompte.replace(/^@/, "").replace(/[^A-Za-z0-9._]/g, "");
  const contacts = [
    wa.length >= 8 ? `<a class="btn plein" href="https://wa.me/${wa}" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Zm0 2a7 7 0 1 1-3.6 13l-.3-.2-2.7.7.7-2.6-.2-.3A7 7 0 0 1 12 5Zm-3 3.5c-.2 0-.5 0-.7.3-.3.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.1.8 2.6.7 3 .6.5 0 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3-1.8-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2.1-1.3-.8-.7-1.3-1.5-1.4-1.8-.2-.3 0-.4.1-.5l.4-.5.3-.4v-.5l-.8-2c-.2-.5-.4-.5-.6-.5H9Z"/></svg>Écrire sur WhatsApp</a>` : "",
    tel.length >= 8 ? `<a class="btn contour" href="tel:${tel}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3h2.8l1.4 4.2-2 1.4a12 12 0 0 0 6.6 6.6l1.4-2 4.2 1.4v2.8A2.6 2.6 0 0 1 18.4 20 15.4 15.4 0 0 1 4 5.6 2.6 2.6 0 0 1 6.6 3Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>Appeler</a>` : "",
    insta.length >= 2 ? `<a class="lien" href="https://instagram.com/${insta}" rel="noopener">@${echappe(insta)} sur Instagram</a>` : "",
  ].filter(Boolean).join("");
  const couleurs = marquee
    ? `:root{color-scheme:light;--fond:${fond};--encre:${encre};--accent:${accent};--sur-accent:${surAccent};--accent-texte:${accentTexte}}`
    : `:root{color-scheme:light dark;--fond:#f6f5f2;--encre:#16181c;--accent:#16181c;--sur-accent:#ffffff;--accent-texte:#16181c}
@media (prefers-color-scheme:dark){:root{--fond:#111315;--encre:#f1efe9;--accent:#f1efe9;--sur-accent:#111315;--accent-texte:#f1efe9}}`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="${fond ?? "#f6f5f2"}"><title>${panne ? `${titre} — un contretemps` : ouverture ? `${titre} — ouverture prochaine` : `${titre} — de retour très vite`}</title><style>
${couleurs}
*{box-sizing:border-box}html,body{min-height:100%}
body{margin:0;display:grid;grid-template-rows:auto 1fr auto;min-height:100vh;min-height:100dvh;background:var(--fond);color:var(--encre);font:16px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(60rem 30rem at 85% -10%,color-mix(in srgb,var(--accent) 16%,transparent),transparent 70%),radial-gradient(40rem 24rem at -10% 110%,color-mix(in srgb,var(--accent) 10%,transparent),transparent 70%)}
header,main,footer{position:relative;width:min(100% - 2.5rem,40rem);margin-inline:auto}
header{padding-block:2rem 0;display:flex;justify-content:center}
.logo{display:block;height:2.75rem;width:auto;max-width:12rem;object-fit:contain}
.logo.masque{background:var(--encre);-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center}
.nom{font-weight:700;font-size:1.25rem;letter-spacing:-.01em}
main{align-self:center;padding-block:3rem;text-align:center}
.etat{display:inline-flex;align-items:center;gap:.5rem;padding:.375rem .875rem;border-radius:999px;border:1px solid color-mix(in srgb,var(--encre) 14%,transparent);background:color-mix(in srgb,var(--fond) 70%,#fff);font-size:.8125rem;font-weight:600;letter-spacing:.02em}
.etat i{width:.5rem;height:.5rem;border-radius:50%;background:var(--accent);box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 60%,transparent);animation:pouls 2s infinite}
h1{margin:1.25rem 0 0;font-size:clamp(2.125rem,7vw,3.5rem);line-height:1.04;font-weight:750;letter-spacing:-.035em;text-wrap:balance}
.chapo{margin:1rem auto 0;max-width:30rem;font-size:1.0625rem;color:color-mix(in srgb,var(--encre) 72%,var(--fond));text-wrap:pretty}
.mot{margin:1.5rem auto 0;max-width:30rem;padding:.875rem 1.125rem;border-radius:.75rem;background:color-mix(in srgb,var(--accent) 9%,var(--fond));border:1px solid color-mix(in srgb,var(--accent) 28%,transparent);text-align:start;font-size:.9375rem}
.mot b{display:block;font-size:.75rem;letter-spacing:.06em;text-transform:uppercase;color:var(--accent-texte);margin-bottom:.125rem}
.barre{margin:2.25rem auto 0;width:min(100%,16rem);height:3px;border-radius:3px;overflow:hidden;background:color-mix(in srgb,var(--encre) 10%,transparent)}
.barre span{display:block;width:40%;height:100%;border-radius:inherit;background:var(--accent);animation:glisse 1.8s cubic-bezier(.65,0,.35,1) infinite}
.reessai{margin-top:1.75rem}
.contact{margin-top:2.75rem;padding-top:2rem;border-top:1px solid color-mix(in srgb,var(--encre) 10%,transparent)}
.contact p{margin:0 0 1rem;font-size:.9375rem;color:color-mix(in srgb,var(--encre) 72%,var(--fond))}
.actions{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.625rem 1rem}
.btn{display:inline-flex;align-items:center;gap:.5rem;min-height:2.875rem;padding:0 1.25rem;border-radius:.625rem;font-weight:650;font-size:.9375rem;text-decoration:none;transition:transform .15s,box-shadow .15s}
.btn svg{width:1.125rem;height:1.125rem;fill:currentColor}
.btn.plein{background:var(--accent);color:var(--sur-accent);box-shadow:0 6px 20px -8px color-mix(in srgb,var(--accent) 70%,transparent)}
.btn.contour{color:var(--encre);border:1.5px solid color-mix(in srgb,var(--encre) 22%,transparent)}
.btn:hover{transform:translateY(-1px)}.btn:focus-visible,.lien:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.lien{color:var(--encre);font-weight:600;font-size:.9375rem;text-underline-offset:3px}
footer{padding-block:0 2rem;text-align:center;font-size:.8125rem;color:color-mix(in srgb,var(--encre) 55%,var(--fond))}
@keyframes glisse{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
@keyframes pouls{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--accent) 55%,transparent)}70%{box-shadow:0 0 0 .5rem transparent}100%{box-shadow:0 0 0 0 transparent}}
@media (prefers-reduced-motion:reduce){.barre span,.etat i{animation:none}.barre span{width:100%;opacity:.5}}
</style></head><body>
<header>${logo}</header>
<main>
<span class="etat"><i></i>${panne ? "Un contretemps" : ouverture ? "Ouverture prochaine" : "Pause entretien"}</span>
<h1>${panne ? "Cette page n'a pas pu s'afficher." : ouverture ? `${titre} ouvre bientôt.` : `${titre} revient très vite.`}</h1>
<p class="chapo">${panne
    ? "Un souci technique de notre côté, déjà signalé. Votre panier est gardé : la page réessaie d'elle-même dans un instant."
    : ouverture
      ? "La boutique en ligne se prépare : les derniers rayons se rangent. Cette page s'ouvrira d'elle-même le jour venu."
      : "Nous améliorons la boutique. Votre panier est gardé : cette page se rechargera d'elle-même dès le retour."}</p>
${panne ? `<p class="actions reessai"><a class="btn plein" href="" onclick="location.reload();return false">Réessayer maintenant</a><a class="btn contour" href="/">Revenir à l'accueil</a></p>` : ""}
${message && !ouverture ? `<p class="mot"><b>Le mot de la boutique</b>${echappe(message)}</p>` : ""}
${clients && !ouverture ? `<p class="actions suites"><a class="btn contour" href="/suivi">Suivre ma commande</a></p>` : ""}
<div class="barre" role="progressbar" aria-label="${ouverture ? "Ouverture en préparation" : "Retour en cours"}"><span></span></div>
${contacts ? `<div class="contact"><p>${ouverture ? "Une question, une commande dès maintenant ? On vous répond." : "Une question, une commande en cours ? On vous répond."}</p><div class="actions">${contacts}</div></div>` : ""}
</main>
<footer>${panne ? "Désolés pour l'attente." : ouverture ? "À très bientôt." : "Merci de votre patience."}</footer>
<script>setInterval(function(){fetch(location.href,{method:"HEAD",cache:"no-store"}).then(function(r){if(${panne ? "r.status<500" : "r.status!==503"})location.reload()}).catch(function(){})},${panne ? 20000 : 45000})</script>
</body></html>`;
  return new Response(html, {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": panne ? "30" : "600",
      "x-robots-tag": "noindex", [panne ? "x-skanecom-panne" : "x-skanecom-maintenance"]: "1",
    },
  });
}

/** Une page qui casse avant même de s'afficher (le rendu serveur a échoué, la base ne répond plus) :
 *  au lieu du message technique brut, la même page calme que l'entretien — « Un contretemps »,
 *  Réessayer, l'accueil — qui se recharge seule dès que ça repart. Rien n'y dépend de la base. */
export function pagePanne(): Response {
  return pageMaintenance(null, null, null, "panne");
}
