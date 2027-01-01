import assert from "node:assert/strict";
import test from "node:test";
import { Box3, ShaderChunk, Vector3 } from "three";
import { cutFor, cutPlanes, holdRoom, inCut, touchesCut, type CutRoom } from "./cutaway.ts";
import { covered } from "./wall-spots.ts";

// three rooms in a row, 4 × 3 m each, sharing the edges x = 4 and x = 8; a fourth one beside the first
const rooms: CutRoom[] = [
  { id: "a", points: [[0, 0], [4, 0], [4, 3], [0, 3]], ground: 0, top: 2.7 },
  { id: "b", points: [[4, 0], [8, 0], [8, 3], [4, 3]], ground: 0, top: 2.7 },
  { id: "c", points: [[4, 3], [8, 3], [8, 6], [4, 6]], ground: 0, top: 2.7 },
];
const west = [-1, 0] as [number, number];
const east = [1, 0] as [number, number];
const held = holdRoom(null, [2, 1.5, 1.5], west, rooms);
const cut = (eye: [number, number, number], look = west) => cutFor(held, eye, look, rooms, 0.06, 0.24);

test("the room the camera was in is held when it backs out through a wall, also into the next room", () => {
  assert.equal(held?.id, "a");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], west, rooms)?.id, "a");
  assert.equal(holdRoom(held, [10, 1.5, 1.5], west, rooms)?.id, "a");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], east, rooms)?.id, "b", "looking away: it is in the next room now");
  assert.equal(holdRoom(held, [6, 1.5, 1.5], west, [rooms[1]])?.id, "b", "another floor or plan");
  assert.equal(holdRoom(null, [10, 1.5, 1.5], west, rooms), null, "a camera that was in no room opens none");
  assert.equal(holdRoom(held, [14, 1.5, 1.5], west, rooms), null, "far away the house is whole");
});

test("only the wall it went through is left out, every other place stays", () => {
  const open = cut([6, 1.5, 1.5])!;
  assert.equal(open.length, 1);
  assert.ok(inCut(open, 4, 1.5, 1));
  assert.ok(!inCut(open, 4, 1.5, 3) && !inCut(open, 4, 1.5, -1), "the floors above and below");
  for (const [x, z] of [[2, 1.5], [5, 1.5], [6, 4], [4, 4.5], [8, 1.5], [0, 1.5], [2, 0], [2, 3]]) assert.ok(!inCut(open, x, z, 1), `${x}, ${z}`);
});

test("further out, the outside wall makes way too", () => {
  const open = cut([10, 1.5, 1.5])!;
  assert.equal(open.length, 2);
  assert.ok(inCut(open, 4, 1.5, 1) && inCut(open, 8.2, 1.5, 1));
  assert.ok(!inCut(open, 6, 1.5, 1) && !inCut(open, 8, 4.5, 1));
});

test("all walls stand inside, looking past the room, or seen from above", () => {
  assert.equal(cut([3, 1.5, 1.5]), null);
  assert.equal(cut([6, 1.5, 1.5], east), null);
  assert.equal(cut([5, 12, 1.5]), null);
  assert.ok(cut([6, -3, 1.5]), "from below it opens");
  assert.equal(cutFor(null, [6, 1.5, 1.5], west, rooms, 0.06, 0.24), null);
});

test("a wall that is left out covers nothing and shows nothing", () => {
  const things = { walls: [{ a: [4, 0] as [number, number], b: [4, 3] as [number, number], top: 2.7, bucket: 0 }], boxes: [], cut: cut([6, 1.5, 1.5]) };
  assert.equal(covered([6, 1.5, 1.5], [1, 1, 1.5], things, 0), false);
  assert.equal(covered([6, 1.5, 1.5], [1, 1, 1.5], { ...things, cut: null }, 0), true);
  assert.equal(covered([6, 1.5, 1.5], [4.1, 1, 1.5], things, 0), true);
  assert.equal(covered([6, 1.5, 1.5], [5, 1, 1.5], things, 0), false);
});

test("the planes leave out exactly the boxes", () => {
  const open = cut([10, 1.5, 1.4])!;
  const planes = cutPlanes(open);
  const gone = (p: Vector3) => [0, 6, 12].some((i) => planes.slice(i, i + 6).every((q) => q.distanceToPoint(p) < 0));
  for (let x = -1; x < 11; x += 0.13) for (const z of [-0.5, 0.5, 2.5, 4]) for (const y of [-0.5, 1, 3]) assert.equal(gone(new Vector3(x, y, z)), inCut(open, x, z, y), `${x} ${y} ${z}`);
  assert.match(ShaderChunk.clipping_planes_fragment, /b \+= 6/);
});

test("models are chosen by whether they reach into an open wall", () => {
  const open = cut([6, 1.5, 1.5])!;
  assert.ok(touchesCut(open, new Box3(new Vector3(0, 0, 0), new Vector3(4, 1, 3))));
  assert.ok(!touchesCut(open, new Box3(new Vector3(5, 0, 0), new Vector3(6, 1, 3))));
});
