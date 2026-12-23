/* ============================================================================
   LE BACKOFFICE ET LA CONSOLE, COMME DES APPLICATIONS — sur l'écran d'accueil
   du téléphone, dans le Dock de l'ordinateur.

   Le commerçant confirme ses commandes au comptoir, sur son téléphone : le
   backoffice s'y installe (une icône, plein écran, sans barre d'adresse).
   La console de la plateforme aussi, à son adresse, avec sa propre icône —
   on ne confond pas les deux. Pour chacune, trois pièces :
   · le manifeste (application.webmanifest) : le nom — celui de la boutique
     pour qui en est membre —, l'icône, l'adresse d'ouverture ;
   · les icônes (icone.png) ;
   · un service worker (sw.js) qui ne garde AUCUNE page : il ne fait que
     montrer « hors connexion » quand le réseau manque. Jamais d'écran
     périmé — les chiffres viennent toujours du serveur.
   Le backoffice les sert sous /gestion ; la console à la racine de son
   adresse (que la porte des boutiques ne sert pas : lib/console/portes.ts).

   Les notifications (« nouvelle commande ») viendront s'y brancher : sur
   iPhone, elles n'existent que pour une application installée.
   ========================================================================== */

export function manifeste(boutique: { slug: string; nom: string } | null) {
  const nom = boutique ? boutique.nom.trim().slice(0, 45) : "Backoffice SkanEcom";
  return {
    id: boutique ? `/gestion/${boutique.slug}` : "/gestion",
    name: boutique ? `${nom} — gestion` : nom,
    short_name: boutique ? nom.slice(0, 12).trim() : "Backoffice",
    description: "Commandes, catalogue, stock et encaissements de la boutique.",
    lang: "fr",
    dir: "ltr",
    start_url: boutique ? `/gestion/${boutique.slug}/entree` : "/gestion",
    // Tout ce que sert l'adresse du backoffice : la connexion et le second facteur restent dans l'application.
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F6F6F7",
    // La barre du haut du backoffice est blanche : la barre d'état du téléphone la prolonge.
    theme_color: "#FFFFFF",
    icons: [
      { src: "/gestion/icone.png?t=192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/gestion/icone.png?t=512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/gestion/icone.png?t=masque", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

/** Le manifeste de la console de la plateforme. */
export function manifesteConsole() {
  return {
    id: "/",
    name: "Console SkanEcom",
    short_name: "Console",
    description: "Les boutiques de la plateforme : les ouvrir, les régler, les accompagner.",
    lang: "fr",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F6F6F7",
    theme_color: "#FFFFFF",
    icons: [
      { src: "/icone.png?t=192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icone.png?t=512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icone.png?t=masque", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

/** Le service worker. Sa version change quand son texte change : le navigateur le remplace alors seul. */
function serviceWorker(nom: string, prefixe: string, horsLigne: string, suite = ""): string {
  return `/* ${nom} — ne garde aucune page : seulement l'écran « hors connexion ». */
const PREFIXE = "${prefixe}";
const CACHE = PREFIXE + "1";
const HORS_LIGNE = "${horsLigne}";
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(HORS_LIGNE, { cache: "reload" }))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k.startsWith(PREFIXE) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(HORS_LIGNE).then((r) => r || Response.error())));
});
${suite}`;
}

/* Une notification reçue (lib/notifications.ts) : elle s'affiche même l'application fermée ; un appui ouvre sa
   page, dans la fenêtre déjà ouverte s'il y en a une. Le message est chiffré de bout en bout ; illisible, il se
   dit quand même (un navigateur retire le droit de prévenir à qui reçoit sans rien montrer). */
const NOTIFICATIONS = `self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data ? e.data.json() : {}; } catch { n = {}; }
  e.waitUntil(self.registration.showNotification(n.titre || "Du nouveau dans votre boutique", {
    body: n.texte || "", tag: n.etiquette || "skanecom", renotify: true, icon: "/gestion/icone.png?t=192", badge: "/gestion/icone.png?t=192",
    lang: "fr", data: { chemin: typeof n.chemin === "string" && n.chemin.startsWith("/gestion/") ? n.chemin : "/gestion" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ou = new URL(e.notification.data && e.notification.data.chemin || "/gestion", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((f) => {
    const ouverte = f.find((c) => new URL(c.url).pathname.startsWith("/gestion"));
    if (!ouverte) return self.clients.openWindow(ou);
    return ouverte.focus().then((c) => ("navigate" in c ? c.navigate(ou) : null)).catch(() => self.clients.openWindow(ou));
  }));
});
`;

export const SERVICE_WORKER = serviceWorker("Backoffice SkanEcom", "skanecom-gestion-", "/gestion/hors-ligne.html", NOTIFICATIONS);
export const SERVICE_WORKER_CONSOLE = serviceWorker("Console SkanEcom", "skanecom-console-", "/hors-ligne.html");

function pageHorsLigne(texte: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Hors connexion</title><style>
:root{color-scheme:light dark;--fond:#f6f6f7;--encre:#18181b;--doux:#52525b;--trait:#e4e4e7;--bouton:#18181b;--sur:#fff}
@media (prefers-color-scheme:dark){:root{--fond:#121214;--encre:#f4f4f5;--doux:#a1a1aa;--trait:#2a2a31;--bouton:#f4f4f5;--sur:#18181b}}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;display:grid;place-items:center;padding:2rem 1.25rem;background:var(--fond);color:var(--encre);font:17px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:26rem;text-align:center}
.rond{display:inline-grid;place-items:center;width:3.5rem;height:3.5rem;border-radius:999px;border:1px solid var(--trait);margin-bottom:1.5rem}
h1{margin:0;font-size:1.5rem;font-weight:650;letter-spacing:-.02em;line-height:1.2}
p{margin:.75rem 0 1.75rem;color:var(--doux)}
button{font:inherit;font-weight:600;padding:.75rem 1.5rem;border-radius:12px;border:0;background:var(--bouton);color:var(--sur);cursor:pointer;min-height:48px}
</style></head><body><main>
<span class="rond" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8a15 15 0 0 0-9-3.7M5.5 12.6a10 10 0 0 1 3-1.9M18.5 12.6a10 10 0 0 0-4.3-2.3M9 16.3a5 5 0 0 1 6 0M12 20h.01M3 3l18 18"/></svg></span>
<h1>Pas de connexion</h1>
<p>${texte}</p>
<button type="button" onclick="location.reload()">Réessayer</button>
</main><script>addEventListener("online",function(){location.reload()})</script></body></html>`;
}

export const PAGE_HORS_LIGNE = pageHorsLigne("Le backoffice a besoin d'Internet : vos commandes et votre stock se lisent toujours en direct. Rien de ce que vous aviez enregistré n'est perdu.");
export const PAGE_HORS_LIGNE_CONSOLE = pageHorsLigne("La console a besoin d'Internet : les boutiques se lisent toujours en direct. Rien de ce que vous aviez enregistré n'est perdu.");
