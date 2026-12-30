import assert from "node:assert/strict";
import test from "node:test";
import { type Entry, linked } from "../../src/data/zone.ts";
import { Journey } from "../../src/game/journey.ts";
import type { Country } from "../../src/world/country.ts";
import type { Scenery } from "../../src/world/scenery.ts";

const entry = (id: string, x: number): Entry => ({ id, name: id, place: "", x: 0, y: 0, chain: "road", frame: [x, 0, x + 300, 300] }) as Entry;
const entries = [entry("start", 0), entry("next", 300), { ...entry("elsewhere", 0), chain: undefined } as Entry];
const districtOf = ({ id, frame: [x0, z0, x1, z1] = [0, 0, 0, 0] }: Entry) => ({ zone: { id, frame: { x0, z0, x1, z1 } } }) as unknown as Scenery;

test("journey: the district where the game started comes back like the others", async () => {
  Object.assign(globalThis, { fetch: () => Promise.reject(new Error("no network")) });
  const districts = [districtOf(entries[0])];
  const country = { districts, here: districts[0], at: (x: number) => districts.find((d) => x >= d.zone.frame.x0 && x < d.zone.frame.x1) ?? null };
  const journey = new Journey(
    country as unknown as Country,
    linked(entries, "start"),
    {
      open: async (e) => void districts.push(districtOf(e)),
      close: (d) => void districts.splice(districts.indexOf(d), 1),
      enter: (d) => {
        country.here = d;
      },
    },
    true,
  );
  const open = () => districts.map((d) => d.zone.id).join();
  const stay = async (x: number) => {
    for (let k = 0; k < 6; k++) {
      journey.watch([x, 100], k);
      await new Promise((resume) => setTimeout(resume));
    }
  };
  await stay(250);
  assert.equal(open(), "start,next");
  await stay(599);
  await stay(700);
  assert.equal(open(), "next");
  await stay(350);
  assert.equal(open(), "next,start");
});
