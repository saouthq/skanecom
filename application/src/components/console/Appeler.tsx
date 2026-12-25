import { Icone } from "./Icone";
import { Joindre } from "./Joindre";
import { moyensDirects, type ContactSkanEcom } from "@/lib/console/joindre";

/* Le téléphone et le WhatsApp de SkanEcom, chez le commerçant (alpha, console N096) : ils étaient au pied des
   pages d'entrée, montrés à qui n'arrivait pas à entrer, et disparaissaient une fois dedans, là où l'on
   voit que quelque chose casse. Pas réglés dans la console (E-mails, Envoi) : rien ne se montre. */

/** « Urgent ? Appelez-nous au 71 000 000 ou sur WhatsApp au 20 000 000. » */
export function Urgent({ contact, quand }: { contact: ContactSkanEcom; quand: string }) {
  if (!moyensDirects(contact).length) return null;
  return (
    <p className="message tk-urgent"><b>Urgent ?</b> {quand} : joignez-nous <Joindre contact={{ ...contact, email: null }} />.</p>
  );
}

/** Les mêmes, en boutons, à côté d'« Écrire à SkanEcom ». */
export function BoutonsAppeler({ contact }: { contact: ContactSkanEcom }) {
  const moyens = moyensDirects(contact);
  if (!moyens.length) return null;
  return (
    <span className="sk-appeler">
      {moyens.map((m) => (
        <a key={m.cle} href={m.href} className="btn btn-second btn-petit" {...(m.cle === "whatsapp" ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
          <Icone nom={m.cle === "whatsapp" ? "message" : "telephone"} taille={14} /> {m.cle === "whatsapp" ? "WhatsApp" : `Appeler le ${m.texte}`}
        </a>
      ))}
    </span>
  );
}
