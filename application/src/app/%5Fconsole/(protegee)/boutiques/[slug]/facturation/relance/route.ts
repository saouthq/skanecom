import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { adresseGestion } from "@/lib/console/portes";
import { ecrireAuxProprietaires } from "@/lib/console/depart-serveur";
import { courrielRelance } from "@/lib/courriels/plateforme";
import { echues, type Canal, type FactureSuivie } from "@/lib/console/relance";
import { enumere } from "@/lib/console/depart";
import { numeroLisible } from "@/lib/legal";
import { origineLocale } from "@/lib/origine";
import type { AQui } from "@/components/console/Relancer";

/* Une relance (alpha, console N108) : l'e-mail relu à l'écran part, puis se note ; WhatsApp et l'appel se notent
   quand la personne dit l'avoir fait. Le montant et les factures viennent de la base, jamais du formulaire. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const canal = String(formulaire.get("canal") ?? "") as Canal;
    const service = clientService(ip);
    const { data, error } = await service.rpc("console_facturation", { p_boutique_id: b.id });
    if (error) return versAvecErreur(page, messageBase(error));
    const f = data as { factures: FactureSuivie[] | null; courriels: string[]; contact: AQui | null };
    const echu = echues(f.factures ?? [], Date.now());
    if (!echu) return versAvecErreur(page, "Plus rien n'est échu : il n'y a personne à relancer.");
    let aQui = String(formulaire.get("a_qui") ?? "").slice(0, 60), phrase = "C'est noté.";
    if (canal === "email") {
      const sujet = String(formulaire.get("sujet") ?? "").trim().slice(0, 150), texte = String(formulaire.get("texte") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 3000);
      if (!sujet || texte.length < 20) return versAvecErreur(page, "Écrivez le sujet et le message avant d'envoyer.");
      const adresses = f.courriels.length ? f.courriels : f.contact?.email ? [f.contact.email] : [];
      const lien = `${adresseGestion() ?? origineLocale(req) ?? ""}/gestion/${slug}/abonnement`;
      const r = await ecrireAuxProprietaires(adresses, (k) => courrielRelance({ sujet, texte, lien }, k));
      // Rien n'est parti : ce n'est pas une relance, et rien ne doit le laisser croire.
      if (r.partis.length === 0) return versAvecErreur(`${page}#relancer`, r.phrase, { sujet, texte });
      aQui = enumere(r.partis);
      phrase = r.phrase;
    } else if (/^\+?\d{8,15}$/.test(aQui)) aQui = numeroLisible(aQui);
    const { error: e } = await service.rpc("console_noter_relance", {
      p_acteur: user.id, p_boutique_id: b.id, p_canal: canal, p_numeros: echu.factures.map((x) => x.numero), p_montant: echu.total, p_a_qui: aQui,
    });
    if (e) return versAvecErreur(page, canal === "email" ? `${phrase} La relance n'a pas pu être notée : ${messageBase(e)}` : messageBase(e));
    return vers(`${page}?${new URLSearchParams({ ok: `${phrase} La relance est gardée ici, avec sa date et votre nom.` })}#relancer`);
  });
}
