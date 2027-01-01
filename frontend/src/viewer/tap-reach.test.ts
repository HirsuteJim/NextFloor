import assert from "node:assert/strict";
import { test } from "node:test";
import { inReach, sweptAt } from "./tap-reach.ts";

const lamp = { floorId: "ground", roomId: "kitchen" };
const hallSensor = { floorId: "ground", roomId: null };

test("a device in a room is in reach only while that room is open", () => {
  assert.equal(inReach(lamp, { floorId: null, roomId: null }), false, "house view");
  assert.equal(inReach(lamp, { floorId: "ground", roomId: null }), false, "floor view");
  assert.equal(inReach(lamp, { floorId: "ground", roomId: "living" }), false, "another room");
  assert.equal(inReach(lamp, { floorId: "ground", roomId: "kitchen" }), true);
});

test("a device outside any room is in reach once its floor is open", () => {
  assert.equal(inReach(hallSensor, { floorId: null, roomId: null }), false);
  assert.equal(inReach(hallSensor, { floorId: "upstairs", roomId: null }), false);
  assert.equal(inReach(hallSensor, { floorId: "ground", roomId: null }), true);
  assert.equal(inReach(hallSensor, { floorId: "ground", roomId: "kitchen" }), true);
});

test("a tap between the turning blades of a fan means the fan, one beside them does not", () => {
  const hub = { x: 2, y: 2.5, z: 1 };
  const down = (x: number, z: number) => ({ origin: { x, y: 6, z }, direction: { x: 0, y: -1, z: 0 } });
  assert.equal(sweptAt(down(2.4, 1.3), hub, 0.6), 3.5);
  assert.equal(sweptAt(down(2.5, 1.5), hub, 0.6), null);
  // from below, and along the blades
  assert.equal(sweptAt({ origin: { x: 2, y: 1.5, z: 1 }, direction: { x: 0, y: 1, z: 0 } }, hub, 0.6), 1);
  assert.equal(sweptAt({ origin: { x: 2, y: 1.5, z: 1 }, direction: { x: 0, y: -1, z: 0 } }, hub, 0.6), null);
  assert.equal(sweptAt({ origin: { x: 0, y: 2.5, z: 1 }, direction: { x: 1, y: 0, z: 0 } }, hub, 0.6), null);
});
