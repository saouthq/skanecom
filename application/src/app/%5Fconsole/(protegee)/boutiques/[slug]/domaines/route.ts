import annuaireEmbarque from "@/annuaire.genere.json";
import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versCarte } from "@/lib/console/http";
import { brancherDomaine, etatDomaine, hotePlateforme, type Branchement } from "@/lib/console/domaines-cloudflare";

const ETATS: Record<Branchement["statut"], (hote: string) => string> = {
  actif: (h) => `${h} est branché : la vitrine s'ouvre à cette adresse, son certificat est émis.`,
  a_poser: (h) => `${h} n'est pas encore branché : ses enregistrements ne sont pas vus (le DNS peut prendre jusqu'à 48 heures).`,
  refuse: (h) => `${h} est refusé par Cloudflare`,
};

/* Un domaine ne devient PRINCIPAL que s'il mène déjà à la vitrine : les autres adresses de la boutique
   y redirigent (un seul domaine par boutique, src/proxy.ts), et ses e-mails le citent. Principal trop
   tôt — ses enregistrements pas encore posés chez le registrar —, il rendait la boutique injoignable
   même par son adresse gratuite. « Il y mène » : Cloudflare le dit actif, ou l'application y répond
   elle-même (/.well-known/skanecom, src/proxy.ts). */
async function meneALaVitrine(hote: string, noter?: (b: Branchement) => Promise<unknown>): Promise<boolean> {
  if (hotePlateforme(hote)) return true;
  const e = await etatDomaine(hote);
  if (e.ok && e.valeur?.statut === "actif") {
    // Cloudflare vient de le dire actif : l'écran le dit aussi (pas « Principal » à côté de « En attente »).
    await noter?.(e.valeur);
    return true;
  }
  try {
    const r = await fetch(`https://${hote}/.well-known/skanecom`, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    return r.status === 200 && (await r.text()).trim() === "skanecom";
  } catch {
    return false;
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const hote = String(formulaire.get("hote") ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const geste = String(formulaire.get("geste") ?? "ajouter");
    const service = clientService(ip);
    const dire = (m: { ok: string } | { erreur: string }) => versCarte(`/boutiques/${slug}`, "domaines", m);
    if (geste === "principal" || geste === "retirer") {
      const noter = async (b: Branchement) => { await service.rpc("console_noter_branchement", { p_acteur: user.id, p_hote: hote, p_branchement: b }); };
      if (geste === "principal" && !(await meneALaVitrine(hote, noter))) {
        return dire({ erreur: `${hote} ne mène pas encore à la vitrine : posez ses enregistrements chez le registrar, « Relire », puis rendez-le principal. D'ici là, la boutique garde son adresse actuelle.` });
      }
      const { error } = await service.rpc(geste === "principal" ? "console_domaine_principal" : "console_retirer_domaine", {
        p_acteur: user.id,
        p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
        p_hote: hote,
      });
      if (error) return dire({ erreur: error.hint === "domaine" ? (error.message ?? "") : messageBase(error) });
      return dire({ ok: geste === "principal" ? `${hote} est maintenant le domaine principal : les liens et le référencement le prennent.` : `Domaine ${hote} retiré.` });
    }
    // Brancher chez Cloudflare (le nom personnalisé), ou relire où il en est.
    if (geste === "brancher" || geste === "relire") {
      const r = geste === "brancher" ? await brancherDomaine(hote) : await etatDomaine(hote);
      if (!r.ok) {
        return dire({ erreur: r.raison === "non_branche" ? "Le branchement chez Cloudflare n'est pas réglé (secret CLOUDFLARE_DOMAINES) : posez les enregistrements à la main." : `Cloudflare : ${r.raison}` });
      }
      if (!r.valeur) return dire({ erreur: `${hote} n'est pas branché chez Cloudflare : « Brancher » d'abord.` });
      const { error } = await service.rpc("console_noter_branchement", { p_acteur: user.id, p_hote: hote, p_branchement: r.valeur });
      if (error) return dire({ erreur: messageBase(error) });
      return r.valeur.statut === "actif" ? dire({ ok: ETATS.actif(hote) })
        : r.valeur.statut === "refuse" ? dire({ erreur: `${ETATS.refuse(hote)}${r.valeur.erreurs[0] ? ` — ${r.valeur.erreurs[0]}` : ""}.` })
        : dire({ ok: geste === "brancher" ? `${hote} branché chez Cloudflare : posez ses enregistrements chez le registrar, puis « Relire ».` : ETATS.a_poser(hote) });
    }
    // Une adresse en .workers.dev n'existe que si un routeur porte ce nom (les boutiques de démonstration
    // installées avec l'aperçu, .github/workflows/apercu.yml) : en taper une autre ne mène nulle part, et
    // aucun registrar n'y peut rien. On le dit tout de suite plutôt que de laisser « En attente » pour toujours.
    // Les routeurs existants sont dans l'annuaire embarqué au déploiement (un Worker ne peut pas appeler
    // par fetch un autre Worker du même sous-domaine : on ne le vérifie pas en ligne).
    if (hote.endsWith(".workers.dev")) {
      if (!(hote in (annuaireEmbarque as Record<string, string>))) {
        return dire({ erreur: `${hote} n'existe pas : une adresse en .workers.dev ne se crée pas depuis la console : une boutique de démonstration reçoit la sienne (skanecom-apercu-<identifiant>) au déploiement suivant de l'aperçu, toute boutique son adresse gratuite (identifiant-apercu.skanecom.com) dès que skanecom.com est chez Cloudflare.` });
      }
    }
    // Demandé principal : seulement s'il mène déjà à la vitrine (une adresse de la plateforme, un domaine
    // déjà posé). Sinon il entre en second, et se rend principal d'un geste une fois branché.
    const voulu = formulaire.get("principal") === "1";
    const principal = voulu && (await meneALaVitrine(hote));
    const { error } = await service.rpc("console_ajouter_domaine", {
      p_acteur: user.id,
      p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
      p_hote: hote,
      p_principal: principal,
    });
    if (error) return dire({ erreur: messageBase(error) });
    const plusTard = voulu && !principal ? " Il deviendra principal d'un geste (« Rendre principal ») dès qu'il mènera à la vitrine ; d'ici là, la boutique garde son adresse actuelle." : "";
    // Un domaine à lui : branché d'emblée chez Cloudflare (s'il est réglé), ses enregistrements dits.
    if (!hotePlateforme(hote)) {
      const b = await brancherDomaine(hote);
      if (b.ok) {
        await service.rpc("console_noter_branchement", { p_acteur: user.id, p_hote: hote, p_branchement: b.valeur });
        return dire({ ok: `Domaine ${hote} ajouté et branché chez Cloudflare : posez ses enregistrements chez le registrar, puis « Relire ».${plusTard}` });
      }
    }
    return dire({ ok: `Domaine ${hote} ajouté.${plusTard}` });
  });
}
