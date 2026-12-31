import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { applyCut, cutFor, hiddenPart, holdRoom, type CutRoom } from "./cutaway.ts";
import { covered } from "./wall-spots.ts";

// two rooms of 4 × 3 m side by side, sharing the edge x = 4
const rooms: CutRoom[] = [
  { id: "a", points: [[0, 0], [4, 0], [4, 3], [0, 3]], ground: 0, top: 2.7 },
  { id: "b", points: [[4, 0], [8, 0], [8, 3], [4, 3]], ground: 0, top: 2.7 },
];
const west = [-1, 0] as [number, number];
const east = [1, 0] as [number, number];
const held = holdRoom(null, [2, 1.5, 1.5], west, rooms);

test("the room the camera was in is held when it backs out through a wall, also into the next room", () => {
  assert.equal(held?.id, "a");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], west, rooms)?.id, "a");
  assert.equal(holdRoom(held, [10, 1.5, 1.5], west, rooms)?.id, "a");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], east, rooms)?.id, "b", "looking away: it is in the next room now");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], west, [rooms[1]])?.id, "b", "another floor or plan");
  assert.equal(holdRoom(null, [10, 1.5, 1.5], west, rooms), null, "a camera that was in no room opens none");
});

test("the wall it went through is cut, and stands again inside, looking past the room, or seen from above", () => {
  const cut = cutFor(held, [6, 1.5, 1.5], west, rooms, 0.1)!;
  assert.ok(Math.abs(cut.nx + 1) < 1e-9 && Math.abs(cut.nz) < 1e-9 && Math.abs(cut.d + 3.9) < 1e-9);
  assert.equal(cutFor(held, [3, 1.5, 1.5], west, rooms, 0.1), null);
  assert.equal(cutFor(held, [6, 1.5, 1.5], east, rooms, 0.1), null);
  assert.equal(cutFor(held, [5, 12, 1.5], west, rooms, 0.1), null);
  assert.ok(cutFor(held, [6, -3, 1.5], west, rooms, 0.1), "also from below");
  assert.equal(cutFor(null, [6, 1.5, 1.5], west, rooms, 0.1), null);
});

test("what is cut away covers nothing, and nothing on its side is seen", () => {
  const cut = cutFor(held, [6, 1.5, 1.5], west, rooms, 0.1)!;
  const things = { walls: [{ a: [4, 0] as [number, number], b: [4, 3] as [number, number], top: 2.7, bucket: 0 }], boxes: [], cut };
  assert.equal(covered([6, 1.5, 1.5], [1, 1, 1.5], things, 0), false);
  assert.equal(covered([6, 1.5, 1.5], [1, 1, 1.5], { ...things, cut: null }, 0), true);
  assert.equal(covered([6, 1.5, 1.5], [5, 1, 1.5], things, 0), true);
  assert.ok(Math.abs(hiddenPart(cut, [6, 1.5, 1.5], [1, 1, 1.5]) - 2.1 / 5) < 1e-9);
});

test("the projection drops exactly the cut away side and leaves every point where it was", () => {
  const camera = new PerspectiveCamera(50, 1.5, 0.1, 400);
  camera.position.set(6, 1.5, 1.2);
  camera.lookAt(0, 1, 1.5);
  camera.updateMatrixWorld();
  const points = [[3.8, 1, 1.5], [4, 1.2, 1.4], [0.2, 2, 2.4], [5, 1.4, 1.3]].map((p) => new Vector3(...(p as [number, number, number])));
  const before = points.map((p) => p.clone().project(camera));
  applyCut(camera, cutFor(held, [6, 1.5, 1.2], west, rooms, 0.1)!);
  points.forEach((p, i) => {
    const after = p.clone().project(camera);
    assert.ok(Math.abs(after.x - before[i].x) < 1e-9 && Math.abs(after.y - before[i].y) < 1e-9);
    assert.equal(after.z >= -1, i === 0 || i === 2, `point ${i}`);
    assert.ok(after.z < 1);
  });
});
