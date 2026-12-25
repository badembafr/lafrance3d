import assert from "node:assert/strict";
import test from "node:test";
import { discreetIn, erased, refusedIn } from "../../tools/zone/sensitive.ts";

const place = (tags: Record<string, string>) => [{ tags }];

test("sensitive places: a base, a prison or a ministry of defense refuses the whole square", () => {
  const refused: Record<string, string>[] = [
    { landuse: "military" },
    { military: "barracks" },
    { amenity: "prison" },
    { office: "government", government: "defence" },
  ];
  for (const tags of refused) assert.equal(refusedIn(place(tags)).length, 1);
});

test("sensitive places: a fort open to visitors and an ordinary street are welcome", () => {
  assert.deepEqual(refusedIn(place({ military: "bunker", historic: "fort" })), []);
  assert.deepEqual(refusedIn(place({ highway: "residential", name: "Rue de la Paix" })), []);
});

test("sensitive places: a police station keeps its shape and loses its name", () => {
  const station = { tags: { amenity: "police", building: "yes", name: "Commissariat" } };
  assert.equal(discreetIn([station]).length, 1);
  assert.deepEqual(erased(station).tags, { building: "yes" });
});
