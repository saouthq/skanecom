/* ============================================================================
   LES RÉSEAUX DE LA BOUTIQUE — lus dans ses réglages (contact.instagram,
   contact.facebook, contact.tiktok), tels que le commerçant les a tapés :
   « @maison.selma », « maison.selma » ou l'adresse du profil. La base en a
   vérifié la forme (migration 43) ; ici, chacun devient une adresse sûre, et
   le compte qu'on affiche.
   ========================================================================== */

export type Reseau = { reseau: "instagram" | "facebook" | "tiktok"; url: string; compte: string };

const ORDRE: Reseau["reseau"][] = ["instagram", "facebook", "tiktok"];

function lien(reseau: Reseau["reseau"], brut: string): Reseau | null {
  const v = brut.trim();
  if (!v) return null;
  if (/^https:\/\//i.test(v)) {
    try {
      const u = new URL(v);
      const hotes = { instagram: /(^|\.)instagram\.com$/i, facebook: /(^|\.)facebook\.com$/i, tiktok: /(^|\.)tiktok\.com$/i };
      if (!hotes[reseau].test(u.hostname)) return null;
      const chemin = u.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
      // « profile.php?id=… » : une page Facebook sans nom d'utilisateur. Un script n'est pas un
      // compte ; faute de compte, l'hôte est affiché.
      const dernier = chemin[chemin.length - 1] ?? "";
      const compte = /\.php$/i.test(dernier) ? "" : dernier.replace(/^@/, "");
      return { reseau, url: u.toString(), compte: compte ? `@${compte}` : u.hostname };
    } catch {
      return null;
    }
  }
  const compte = v.replace(/^@/, "");
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(compte)) return null;
  const url = {
    instagram: `https://www.instagram.com/${compte}/`,
    facebook: `https://www.facebook.com/${compte}`,
    tiktok: `https://www.tiktok.com/@${compte}`,
  }[reseau];
  return { reseau, url, compte: `@${compte}` };
}

export function reseauxDe(reglages: Record<string, unknown>): Reseau[] {
  return ORDRE.map((r) => {
    const brut = reglages[`contact.${r}`];
    return typeof brut === "string" ? lien(r, brut) : null;
  }).filter((r): r is Reseau => r !== null);
}

/* ----------------------------------------------------------------------------
   Ce que le commerçant colle, nettoyé avant d'être gardé (Réglages → Contact).
   Le lien que l'application Instagram donne quand on partage son profil porte
   un suivi (« ?igsh=… ») ou une langue (« ?hl=fr ») : il était refusé, alors
   que c'est bien l'adresse du profil (alpha, 23/12). On garde le compte, on
   jette le reste.
   ---------------------------------------------------------------------------- */

const HOTES: Record<Reseau["reseau"], RegExp> = {
  instagram: /^(?:[a-z0-9-]+\.)*(?:instagram\.com|instagr\.am)$/i,
  facebook: /^(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.com|fb\.me)$/i,
  tiktok: /^(?:[a-z0-9-]+\.)*tiktok\.com$/i,
};

/** Une adresse, même sans « https:// » et même au milieu d'une phrase (« Suivez-moi : instagram.com/… »). */
function adresseDans(brut: string, reseau: Reseau["reseau"]): URL | null {
  for (const mot of brut.split(/\s+/)) {
    const nu = mot.replace(/^[("'<]+|[)"'>.,;]+$/g, "");
    if (!/^(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}\//i.test(nu)) continue;
    try {
      const u = new URL(/^https?:/i.test(nu) ? nu : `https://${nu}`);
      if (HOTES[reseau].test(u.hostname)) return u;
    } catch { /* pas une adresse */ }
  }
  return null;
}

/** Le compte (« @chez.nadia_ ») ou l'adresse courte de ce qui est collé ; ce qu'on ne reconnaît pas est rendu tel quel. */
export function compteColle(reseau: Reseau["reseau"], brut: string): string {
  const v = brut.trim();
  const u = adresseDans(v, reseau);
  if (!u) return v;
  const parties = u.pathname.split("/").filter(Boolean);
  if (reseau === "instagram") {
    const compte = (parties[0] === "_u" ? parties[1] : parties[0]) ?? "";
    // Une photo, une vidéo ou une story : ce n'est pas le profil (refusReseau le dit).
    return /^(p|reel|reels|stories|explore|s)$/i.test(compte) ? v : compte ? `@${compte.replace(/^@/, "")}` : v;
  }
  if (reseau === "tiktok") {
    const compte = parties.find((p) => p.startsWith("@"));
    return compte ?? v;
  }
  // Facebook : un compte ou une page à son nom ; sinon l'adresse, sans son suivi (« ?mibextid=… »).
  const id = u.searchParams.get("id");
  if (/^profile\.php$/i.test(parties[0] ?? "") && id) return `https://www.facebook.com/profile.php?id=${id}`;
  if (parties.length === 1 && /^[A-Za-z0-9.-]{1,80}$/.test(parties[0])) return parties[0];
  return parties.length ? `https://www.facebook.com/${parties.join("/")}` : v;
}

/** Ce qui ne va pas dans un compte (déjà nettoyé), dit pour qui n'a que son téléphone ; rien si tout va. */
export function refusReseau(reseau: Reseau["reseau"], v: string): string | null {
  if (!v) return null;
  if (reseau === "facebook") {
    if (/^[A-Za-z0-9.-]{1,80}$/.test(v) || /^https:\/\/www\.facebook\.com\/[^\s<>"]{1,180}$/.test(v)) return null;
    return "Le nom de la page ne suffit pas à la retrouver : dans Facebook, ouvrez votre page, touchez « ⋯ », « Copier le lien », puis collez-le ici.";
  }
  if (/^@?[A-Za-z0-9._]{1,30}$/.test(v)) return null;
  if (reseau === "tiktok" && /tiktok\.com/i.test(v)) return "Ce lien court ne dit pas votre compte : écrivez-le comme sur TikTok, par exemple @votre.boutique.";
  if (reseau === "instagram" && /instagram\.com|instagr\.am/i.test(v)) return "Ce lien mène à une photo ou à une vidéo : ouvrez votre profil, puis « Partager le profil », ou écrivez @votre.boutique.";
  return `Votre compte ${reseau === "instagram" ? "Instagram" : "TikTok"}, sans espace ni accent : par exemple @votre.boutique.`;
}
