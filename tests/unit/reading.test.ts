import assert from "node:assert/strict";
import test from "node:test";
import { readJSON } from "../../src/data/reading.ts";

/** What the device keeps, and what the server answers. */
const device = new Map<string, Response>();
let server: () => Promise<Response>;
Object.assign(globalThis, {
  caches: {
    open: async () => ({
      match: async (path: string) => device.get(path)?.clone(),
      put: async (path: string, response: Response) => void device.set(path, response),
    }),
  },
  fetch: () => server(),
});

test("reading: a file already read comes from the device when the network is lost or the server busy, never when it is gone", async () => {
  server = async () => new Response('{"version":1}');
  assert.deepEqual(await readJSON("zones/a.json"), { version: 1 });
  server = async () => new Response('{"version":2}');
  assert.deepEqual(await readJSON("zones/a.json"), { version: 2 }, "what is online is preferred");
  server = () => Promise.reject(new TypeError("no network"));
  assert.deepEqual(await readJSON("zones/a.json"), { version: 2 });
  server = async () => new Response("busy", { status: 429 });
  assert.deepEqual(await readJSON("zones/a.json"), { version: 2 });
  server = async () => new Response("gone", { status: 404 });
  await assert.rejects(readJSON("zones/a.json"), /404/);
});
