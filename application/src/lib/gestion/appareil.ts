/** Un appareil par son nom courant, pour le reconnaître dans une liste : « iPhone », « Chrome sur Windows ». */
export function nomAppareil(agent: string): string {
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  const navigateur = /Edg\//.test(agent) ? "Edge" : /SamsungBrowser\//.test(agent) ? "Samsung Internet" : /OPR\//.test(agent) ? "Opera"
    : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Navigateur";
  const systeme = /Android/.test(agent) ? "téléphone Android" : /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "Mac"
    : /CrOS/.test(agent) ? "Chromebook" : /Linux/.test(agent) ? "Linux" : null;
  return systeme ? `${navigateur} sur ${systeme}` : navigateur;
}
