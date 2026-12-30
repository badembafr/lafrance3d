import { reachable } from "./data/reading.ts";
import { type Entry, loadIndex, loadZone } from "./data/zone.ts";
import { type Bookmark, forget, interrupted } from "./game/bookmark.ts";
import type { Session } from "./game/session.ts";
import { Home } from "./home/home.ts";
import { PROJECT } from "./project.ts";
import { painted } from "./shared/pacing.ts";
import { holdPage, listenToScreen } from "./shared/screen.ts";
import { storage } from "./shared/storage.ts";
import { Curtain } from "./ui/curtain.ts";

const page = document.querySelector<HTMLElement>("#home")!;
const game = document.querySelector<HTMLElement>("#game")!;
const TITLE = document.title;
listenToScreen();
holdPage();

/** District being loaded or open. */
let preparation: { id: string; session: Promise<Session>; abandoned: boolean } | null = null;
let home: Home | null = null;
let close = () => {};
let curtain: Curtain | null = null;
/** Open session, if there is one. */
let current: Session | null = null;

/** Downloads and builds a district behind the home page. Only once, even if asked again. */
function prepare(id: string): Promise<Session> {
  if (preparation?.id === id) return preparation.session;
  const prev = preparation;
  if (prev) prev.abandoned = true;
  const entry = { id, abandoned: false } as NonNullable<typeof preparation>;
  entry.session = (async () => {
    // The previous district stops first: two cities at once would fill the memory of a phone.
    await prev?.session.then((p) => p.stop()).catch(() => {});
    const [{ prepareSession }, zone] = await Promise.all([import("./game/session.ts"), loadZone(id)]);
    if (!zone) throw new Error("this district does not exist yet");
    if (!entry.abandoned) home?.plan(zone);
    const progress = (part: number) => {
      if (entry.abandoned) throw new Error("another district was chosen");
      home?.advance(part);
      curtain?.advance(part);
    };
    return prepareSession(game, zone, progress, reopen);
  })();
  entry.session.catch(() => {
    if (preparation === entry) preparation = null; // a network failure: the next click will try again
  });
  preparation = entry;
  return entry.session;
}

/** Enters the district: right away if it is ready, otherwise as soon as it is. */
async function enter(id: string) {
  if (home && !home.wait()) return; // already on the way
  await painted();
  const asked = home;
  let answered = 0;
  let there = true;
  for (const wait of RETRIES) {
    const failure = await attempt(id);
    if (!failure || home !== asked) return;
    console.error(failure);
    if (!home || !canDraw()) break;
    there = await reachable();
    if (there) {
      if (outdated(failure)) {
        history.replaceState(null, "", `#${id}`);
        return location.reload();
      }
      // The network is there, and it still fails: waiting longer would change nothing.
      if (++answered > 2) break;
    }
    // The first time, the player does not even see it.
    if (!there || answered > 1) await home.lost(wait, there);
    if (home !== asked) return;
  }
  home?.fail(reason());
}

/** Waits before each new try, in seconds. */
const RETRIES = [3, 5, 10, 15, 30, 60, 60, 60];
/** Two reloads of the page are never closer than this, in milliseconds. */
const RELOADS = 60_000;

/** A new version of the game replaces the files of the previous one: a page kept by a phone for days asks for files that are gone, and no new try finds them. */
function outdated(failure: unknown) {
  const missing = failure instanceof Error && /import|module| : 404$/i.test(failure.message);
  if (!missing || Date.now() - Number(storage.read("reloaded") ?? 0) < RELOADS) return false;
  storage.write("reloaded", String(Date.now()));
  return true;
}

/** Opens the district. Returns what went wrong, if anything did. */
async function attempt(id: string): Promise<unknown> {
  try {
    let session = await prepare(id);
    if (preparation?.id !== id && !session.stopped) return; // another district was picked meanwhile
    if (session.stopped) session = await prepare(id); // the graphics card failed behind the home page
    if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
    await session.refresh();
    // The phone had closed the page by itself: the player goes on from the same place.
    const place = interrupted();
    if (place?.id === id) session.resume(place);
    else session.begin();
    home?.fadeOut();
    home = null;
    opened(session);
    return null;
  } catch (e) {
    return e;
  }
}

function opened(session: Session) {
  current = session;
  close = () => {
    forget();
    session.stop();
    game.replaceChildren();
    preparation = current = null;
  };
}

/** Times of the graphics card failures. */
const crashes: number[] = [];
const INSIST = { times: 2, within: 180_000 };

/**
 * After a graphics card failure, rebuilds the district with a lighter image, and the player goes on from the same place.
 * If it fails again and again, stops there.
 */
async function reopen(id: string) {
  crashes.push(performance.now());
  const recent = crashes.filter((t) => performance.now() - t < INSIST.within).length;
  if (!current) {
    // Nobody is playing yet: the district is prepared again behind the home page, and the visitor sees nothing.
    const lost = preparation;
    preparation = null;
    await lost?.session.then((s) => s.stop()).catch(() => {});
    if (recent <= INSIST.times) void prepare(id).catch(() => {});
    return;
  }
  const place: Bookmark | null = current?.bookmark() ?? null;
  curtain?.remove();
  curtain = new Curtain("On reprend, en plus léger");
  close();
  close = () => {};
  try {
    if (recent > INSIST.times) throw new Error("the graphics card keeps failing");
    const session = await prepare(id);
    if (place) session.resume(place);
    else session.begin();
    opened(session);
  } catch (e) {
    console.error(e);
    await navigate();
    home?.fail(recent > INSIST.times ? "La carte graphique ne suit pas. Ferme d'autres onglets, puis réessaie." : reason());
  }
  curtain?.open();
  curtain = null;
}

/** What to tell the player when a district does not open. */
const canDraw = () => Boolean(document.createElement("canvas").getContext("webgl2"));
const reason = () =>
  canDraw()
    ? "Le quartier n'a pas pu se charger. Vérifie ta connexion, puis réessaie."
    : "Ton navigateur ne peut pas afficher la 3D. Mets-le à jour, ou active l'accélération graphique dans ses réglages.";

function showHome(zones: Entry[], id: string = PROJECT.firstDistrict) {
  document.title = TITLE;
  const zone = zones.find((z) => z.id === id) ?? zones[0];
  if (!zone) return;
  const change = (other: string) => {
    home?.close();
    showHome(zones, other);
  };
  home = new Home(page, zone, zones, { enter: () => void enter(zone.id), change });
  // The district gets ready without waiting for the click, unless the visitor is saving data.
  const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (!network?.saveData) setTimeout(() => void prepare(zone.id).catch(() => {}), 300);
}

/** Addresses: #district for the 3D view, #district-plan for the control plan; anything else leads to the home page. */
async function navigate() {
  const zones = await loadIndex();
  const requested = decodeURIComponent(location.hash.slice(1));
  const asPlan = requested.endsWith("-plan");
  let id = asPlan ? requested.slice(0, -5) : requested;
  const known = zones.some((z) => z.id === id);
  // They may have walked into the next district since.
  const lost = known && !asPlan && !home && !preparation ? interrupted() : null;
  if (lost && lost.id !== id && zones.some((z) => z.id === lost.id)) {
    id = lost.id;
    history.replaceState(null, "", `#${id}`);
  }
  if (!known && home) return; // plain anchor of the home page
  if (known && !asPlan && preparation?.id === id && !home) return;
  close();
  close = () => {};
  home?.close();
  home = null;
  if (known && asPlan) {
    const [{ controlPlan }, zone] = await Promise.all([import("./ui/control-plan.ts"), loadZone(id)]);
    page.hidden = true;
    if (zone) close = controlPlan(game, zone);
    return;
  }
  game.replaceChildren();
  showHome(zones, known ? id : undefined);
  if (known) await enter(id);
}

addEventListener("hashchange", () => void navigate());
addEventListener("popstate", () => void navigate());
// Leaving on purpose is not an accident.
addEventListener("pagehide", forget);
await navigate();
