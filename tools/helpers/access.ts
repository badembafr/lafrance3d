/**
 * npm run access
 * Which sites this machine can reach, and what a district loses without each one. Run it before any work, above all in a cloud session:
 * nothing on a picture says that the photos were missing. Give the last lines to the person, then go on with what is open.
 * Never look for another way around a refusal.
 */
import { execFileSync } from "node:child_process";
import { throughProxy } from "../zone/sources/cache.ts";

interface Site {
  hosts: string[];
  gives: string;
  /** The same thing, for the person. */
  lost: string;
}
const NEEDED: Site[] = [
  {
    hosts: ["data.geopf.fr"],
    gives: "relief, buildings, plots, aerial photos of every year (IGN)",
    lost: "le relief, les bâtiments et les photos aériennes",
  },
  {
    hosts: ["overpass-api.de", "overpass.private.coffee"],
    gives: "shops, trees, crossings, lamps, benches (OpenStreetMap)",
    lost: "les commerces, les arbres, les passages piétons",
  },
  {
    hosts: ["api.panoramax.xyz", "panoramax.openstreetmap.fr", "panoramax.ign.fr", "panoramax-storage-public-fast.s3.gra.perf.cloud.ovh.net"],
    gives: "free photos taken from the street: true colors, shops, windows",
    lost: "les photos libres prises dans la rue (vraies couleurs, vitrines, fenêtres)",
  },
  {
    hosts: ["commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"],
    gives: "free photos of monuments and streets",
    lost: "les photos libres de Wikimedia Commons",
  },
];
const USEFUL: Site[] = [
  { hosts: ["opendata.paris.fr"], gives: "Paris: parking spaces, trees, lamps, works", lost: "les places de parking et les arbres de Paris" },
  { hosts: ["data.iledefrance-mobilites.fr"], gives: "bus lines and stops around Paris", lost: "les lignes et arrêts de bus d'Île-de-France" },
  { hosts: ["velib-metropole-opendata.smovengo.cloud"], gives: "shared bikes of Paris", lost: "les stations de vélos partagés" },
  { hosts: ["api.github.com"], gives: "which pieces of the long road are taken", lost: "la liste des morceaux de la route déjà pris" },
];

/** The published game, to look at it once it is online: its address comes from this copy, not from here. */
function published(): Site[] {
  try {
    const origin = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" });
    const owner = /github\.com[/:]([^/]+)\//.exec(origin)?.[1];
    return owner
      ? [{ hosts: [`${owner.toLowerCase()}.github.io`], gives: "the published game", lost: "la vérification du site une fois en ligne" }]
      : [];
  } catch {
    return [];
  }
}
/** Any answer will do, even an error page. A network that forbids a site says so at once; a site that is only down does not. */
const state = (host: string): Promise<"open" | "blocked" | "silent"> =>
  fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(20_000) }).then(
    () => "open",
    (error) =>
      /proxy|EAI_AGAIN|ENOTFOUND/i.test(`${error?.cause?.message} ${error?.cause?.code} ${error?.cause?.cause?.message}`) ? "blocked" : "silent",
  );
const WORD = { open: "open   ", blocked: "BLOCKED", silent: "silent " };

throughProxy();
const blocked: { host: string; site: Site }[] = [];
for (const [title, sites] of Object.entries({ needed: NEEDED, useful: [...USEFUL, ...published()] })) {
  console.log(title);
  for (const site of sites)
    for (const [i, answer] of (await Promise.all(site.hosts.map(state))).entries()) {
      console.log(`  ${WORD[answer]} ${site.hosts[i]}: ${site.gives}`);
      if (answer === "blocked") blocked.push({ host: site.hosts[i], site });
    }
}
console.log("silent: allowed, but it does not answer now. Try again later.");
if (blocked.length) {
  console.log("\nSay this to the person, in their language, before you start:");
  console.log(`« Je n'ai pas accès à ${blocked.length} site(s). Sans eux, il manquera ${[...new Set(blocked.map((b) => b.site.lost))].join(" ; ")}.`);
  console.log(
    "Peux-tu les autoriser ? Discussion Claude sur le web : Settings, Capabilities, domaines autorisés. Claude Code en ligne : réglages de l'environnement, « Network access : Limited », « Allowed domains ». Ailleurs : le réglage du réseau de ton outil.",
  );
  console.log(`${blocked.map((b) => b.host).join("\n")} »`);
}
