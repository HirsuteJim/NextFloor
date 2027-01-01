import assert from "node:assert/strict";
import { test } from "node:test";
import { shadowOutline, smoothOutline } from "./house-shadow.ts";

const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];

test("the shadow falls away from the sun and grows as the sun sinks", () => {
  // sun in the south (azimuth 180) with north up: south is +z, so the shadow falls towards -z
  const high = shadowOutline([square], 6, { elevation: 45, azimuth: 180 }, 0);
  assert.equal(high.length, 1);
  const zs = high[0].map((p) => p[1]);
  assert.ok(Math.abs(Math.min(...zs) + 6) < 1e-6, `reaches ${Math.min(...zs)}`);
  const low = shadowOutline([square], 6, { elevation: 10, azimuth: 180 }, 0);
  assert.ok(Math.min(...low[0].map((p) => p[1])) < -20);
});

test("no shadow at night or for a sun on the horizon", () => {
  assert.deepEqual(shadowOutline([square], 6, { elevation: -5, azimuth: 180 }, 0), []);
  assert.deepEqual(shadowOutline([square], 6, null, 0), []);
});

test("sweeping only the shadow-side edges gives the same shadow as sweeping every edge (an L-shaped house)", async () => {
  const { mergeHoles } = await import("../../geometry/holes.ts");
  const { directionToSun } = await import("./sunlight.ts");
  const area = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
  const l: [number, number][] = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  for (const azimuth of [30, 135, 200, 290]) {
    for (const ring of [l, [...l].reverse()]) {
      const sun = { elevation: 35, azimuth };
      const length = 6 / Math.tan((35 * Math.PI) / 180);
      const [sx, sz] = directionToSun(azimuth, 0);
      const move = (p: [number, number]): [number, number] => [p[0] - sx * length, p[1] - sz * length];
      const every = mergeHoles([ring, ring.map(move), ...ring.map((a, i) => [a, ring[(i + 1) % ring.length], move(ring[(i + 1) % ring.length]), move(a)])]);
      const quick = shadowOutline([ring], 6, sun, 0);
      const total = (rings: [number, number][][]) => rings.reduce((s, r) => s + area(r), 0);
      assert.ok(Math.abs(total(quick as [number, number][][]) - total(every as [number, number][][])) < 1e-6, `azimuth ${azimuth}`);
    }
  }
});

test("rooms that end a few millimetres apart leave no piece of the shadow out, wherever the sun stands", async () => {
  const { pointInPolygon } = await import("../../model.ts");
  const { mergeHoles } = await import("../../geometry/holes.ts");
  const { directionToSun } = await import("./sunlight.ts");
  // four rooms in a row whose outer walls were measured 2 to 5 mm apart, and a bay
  const rooms: [number, number][][] = [
    [[0, 0], [4, 0], [4, 8.48], [0, 8.48]],
    [[4, 0], [7.2, 0], [7.2, 8.482], [4, 8.482]],
    [[7.2, 0], [8.2, -0.9], [10, -0.9], [11, 0], [11, 8.475], [7.2, 8.475]],
    [[11, 0], [17, 0], [17, 8.48], [11, 8.48]],
  ];
  const height = 5.3;
  const broken: string[] = [];
  for (const elevation of [6, 20, 45]) {
    for (let azimuth = 0; azimuth < 360; azimuth += 7.3) {
      const outline = shadowOutline(smoothOutline(mergeHoles(rooms)), height, { elevation, azimuth }, 0);
      const length = Math.min(30, height / Math.tan((elevation * Math.PI) / 180));
      const [sx, sz] = directionToSun(azimuth, 0);
      let wrong = 0;
      for (let x = -32; x < 50; x += 3.1) {
        for (let z = -33; z < 41; z += 3.1) {
          const shaded = Array.from({ length: 31 }, (_, k) => (k / 30) * length).some((d) => rooms.some((r) => pointInPolygon([x + sx * d, z + sz * d], r)));
          if (shaded !== outline.some((r) => pointInPolygon([x, z], r))) wrong++;
        }
      }
      // single points on the very edge may differ, a lost piece is 20 and more
      if (wrong > 6) broken.push(`${elevation}/${azimuth.toFixed(0)}: ${wrong}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("smoothing takes out steps of millimetres and keeps the real corners", () => {
  const stepped: [number, number][] = [[0, 0], [10, 0], [10, 6], [5, 6], [5, 6.004], [0, 6.004]];
  const [ring] = smoothOutline([stepped]);
  assert.equal(ring.length, 4);
  const bay: [number, number][] = [[0, 0], [1, -0.5], [2, -0.5], [3, 0], [3, 4], [0, 4]];
  assert.deepEqual(smoothOutline([bay]), [bay]);
});
