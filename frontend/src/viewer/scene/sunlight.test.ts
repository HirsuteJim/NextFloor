import assert from "node:assert/strict";
import { test } from "node:test";
import { newFloor, type Floor, type Opening, type Room } from "../../model.ts";
import { buildFloorGeometry } from "../build.ts";
import { daylight, directionToSun, sunlightPatches, sunSignature } from "./sunlight.ts";

const room: Room = { id: "r", name: "r", area_id: null, points: [[0, 0], [6, 0], [6, 5], [0, 5]], floor_material: "wood" };
// edge 0 runs along the top of the plan (z = 0), a window on the outer north wall
const window: Opening = { id: "w", room_id: "r", edge: 0, offset: 3, width: 1.5, type: "window", sill: 0.9, height: 1.3, hinge: "left", leaves: 1, swing: "in", cover: null, contact: null, contact2: null, tilt: null } as Opening;
const floor: Floor = { ...newFloor("f", "F", 0), height: 2.6, rooms: [room], openings: [window] };
const geometry = buildFloorGeometry(floor, 0.3, 0.1);
const inputs = (sun: { elevation: number; azimuth: number } | null, extra = {}) => ({ floor, openings: geometry.openings, states: new Map(), sun, northDegrees: 0, cloud: 0, ...extra });
/** The lit floor in square metres, and its corners. */
const corners = (buffer: ReturnType<typeof sunlightPatches>): [number, number][] => {
  const p = buffer.geometry().getAttribute("position");
  return Array.from({ length: p?.count ?? 0 }, (_, i) => [p.getX(i), p.getZ(i)]);
};
const lit = (buffer: ReturnType<typeof sunlightPatches>): number => {
  const p = corners(buffer);
  let sum = 0;
  for (let i = 0; i < p.length; i += 3) sum += Math.abs((p[i + 1][0] - p[i][0]) * (p[i + 2][1] - p[i][1]) - (p[i + 1][1] - p[i][1]) * (p[i + 2][0] - p[i][0])) / 2;
  return sum;
};

test("the sun's direction in the plan follows its azimuth and the house's north", () => {
  const [x, z] = directionToSun(0, 0);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(z + 1) < 1e-9, "from the north: up in the plan");
  const [east] = directionToSun(90, 0);
  assert.ok(Math.abs(east - 1) < 1e-9);
  const [turned] = directionToSun(0, 90);
  assert.ok(Math.abs(turned - 1) < 1e-9, "north turned a quarter");
});

test("daylight grows to full at 12° and clouds take most of it", () => {
  assert.equal(daylight(6, 0), 0.5);
  assert.equal(daylight(40, 0), 1);
  assert.ok(Math.abs(daylight(40, 1) - 0.2) < 1e-9);
});

test("a window facing the sun gets a patch on the floor, inside the room", () => {
  // the window is in the north wall (z = 0), so the sun must stand in the north, outside it
  const buffer = sunlightPatches(inputs({ elevation: 30, azimuth: 0 }));
  assert.ok(lit(buffer) > 0);
  const positions = buffer.geometry().getAttribute("position");
  for (let i = 0; i < positions.count; i++) {
    assert.ok(positions.getX(i) >= -1 && positions.getX(i) <= 7 && positions.getZ(i) >= -1 && positions.getZ(i) <= 6);
    assert.ok(Math.abs(positions.getY(i) - 0.02) < 1e-6);
  }
});

test("no patch when the sun is low, behind clouds, or on the other side of the house", () => {
  assert.equal(lit(sunlightPatches(inputs({ elevation: 1, azimuth: 0 }))), 0);
  assert.equal(lit(sunlightPatches(inputs({ elevation: 30, azimuth: 0 }, { cloud: 0.98 }))), 0);
  assert.equal(lit(sunlightPatches(inputs({ elevation: 30, azimuth: 180 }))), 0);
  assert.equal(lit(sunlightPatches(inputs(null))), 0);
});

test("a blind pulled all the way down leaves no patch, a half-closed one a smaller one", () => {
  const open = lit(sunlightPatches(inputs({ elevation: 30, azimuth: 0 })));
  const half = lit(sunlightPatches(inputs({ elevation: 30, azimuth: 0 }, { states: new Map([["w", { open: 0, cover: 0.5 }]]) })));
  const shut = lit(sunlightPatches(inputs({ elevation: 30, azimuth: 0 }, { states: new Map([["w", { open: 0, cover: 1 }]]) })));
  assert.ok(half < open && half > 0);
  assert.equal(shut, 0);
});

test("the signature changes with the sun, the clouds and the blinds, and is empty without sun", () => {
  const a = sunSignature({ elevation: 30, azimuth: 10 }, 0, 0, [{ open: 0, cover: 0 }] as never);
  assert.notEqual(a, sunSignature({ elevation: 31, azimuth: 10 }, 0, 0, [{ open: 0, cover: 0 }] as never));
  assert.notEqual(a, sunSignature({ elevation: 30, azimuth: 10 }, 0, 0.5, [{ open: 0, cover: 0 }] as never));
  assert.notEqual(a, sunSignature({ elevation: 30, azimuth: 10 }, 0, 0, [{ open: 0, cover: 0.5 }] as never));
  assert.equal(sunSignature(null, 0, 0, []), "");
});

test("a patch ends exactly at the wall it meets, with a straight edge", () => {
  // the sun from the upper right: the rays run down to the left and meet the left wall (x = 0)
  const buffer = sunlightPatches(inputs({ elevation: 20, azimuth: 60 }));
  const points = corners(buffer);
  assert.ok(lit(buffer) > 0.5);
  for (const [x, z] of points) assert.ok(x > -1e-5 && x < 6 + 1e-5 && z > -1e-5 && z < 5 + 1e-5, `${x}, ${z}`);
  assert.ok(points.filter(([x]) => Math.abs(x) < 1e-5).length >= 2, "two corners lie on the wall");
});

test("no light lands behind a corner of the room that stands in the way", () => {
  // an L: the part left of x = 2 lies behind the inner wall from (2, 0) to (2, 2)
  const points: [number, number][] = [[2, 0], [6, 0], [6, 5], [0, 5], [0, 2], [2, 2]];
  const l = { ...floor, rooms: [{ ...room, points }], openings: [{ ...window, offset: 1 }] } as Floor;
  const buffer = sunlightPatches({ ...inputs({ elevation: 20, azimuth: 60 }), floor: l, openings: buildFloorGeometry(l, 0.3, 0.1).openings });
  for (const [x, z] of corners(buffer)) assert.ok(x > 2 - 1e-5 || z > 2 - 1e-5, `${x}, ${z}`);
});

test("without walls in the way the whole window is lit on the floor", () => {
  const buffer = sunlightPatches(inputs({ elevation: 45, azimuth: 0 }));
  // 1.5 m wide and as deep as the window is high, 1.3 m at 45 degrees
  assert.ok(Math.abs(lit(buffer) - 1.5 * 1.3) < 1e-4, `${lit(buffer)}`);
});
