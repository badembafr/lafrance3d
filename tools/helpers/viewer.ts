import type { Page } from "playwright-core";
import type { P } from "../zone/geo.ts";

export interface View {
  /** Where one stands, and what one looks at, in game coordinates. */
  at: P;
  to: P;
  /** Height of the eyes and of the point looked at, above the ground. */
  eye?: number;
  aim?: number;
  /** Horizontal angle seen, in degrees. */
  angle?: number;
  time?: string;
}
export const BARE = ".scene > *:not(canvas.view3d) { display: none }";

/** Takes a picture from any spot, nobody in front of the camera, and says what it cost to draw. */
export async function photograph(page: Page, { at, to, eye = 1.7, aim = 6, angle = 75, time = "day" }: View) {
  const cost = await page.evaluate(
    async ({ at, to, eye, aim, angle, time }) => {
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      const game = (window as any).lafrance3d;
      game.paused = true;
      if (game.mode !== "flyover") game.pass("flyover", false);
      if (game.atmosphere.timeOfDay !== time) await game.setTimeOfDay(time);
      const { camera, scenery } = game;
      camera.fov = (2 * Math.atan(Math.tan((angle * Math.PI) / 360) / camera.aspect) * 180) / Math.PI;
      camera.updateProjectionMatrix();
      camera.position.set(at[0], scenery.ground(...at) + eye, at[1]);
      camera.lookAt(to[0], scenery.ground(...to) + aim, to[1]);
      camera.updateMatrixWorld();
      game.image.cut();
      const { info } = game.renderer;
      let ms = 0;
      for (let i = 0; i < 5; i++) {
        info.autoReset = false;
        info.reset();
        const start = performance.now();
        game.draw();
        ms = performance.now() - start;
      }
      return { calls: info.render.calls as number, triangles: info.render.triangles as number, ms };
    },
    { at, to, eye, aim, angle, time },
  );
  return { picture: await page.screenshot({ timeout: 120_000 }), ...cost };
}
