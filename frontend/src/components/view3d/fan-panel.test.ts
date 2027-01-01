import assert from "node:assert/strict";
import { test } from "node:test";
import { entity, hassOf } from "../../entities/fixtures.ts";
import type { Furniture } from "../../model.ts";
import { lampAt } from "../../viewer/lamp-colors.ts";
import { fanControls, fanTarget, hasSpeed, speedCall } from "./fan-panel.ts";

const piece = (extra: Partial<Furniture>): Furniture => ({ id: "f1", type: "ceiling_fan", x: 1, z: 1, rotation: 0, w: 1, d: 1, h: 0.3, variant: null, ...extra }) as Furniture;
const hass = hassOf([
  entity("fan.smart", "on", { percentage: 33, percentage_step: 33.333, supported_features: 1 }),
  entity("fan.plain", "off"),
  entity("light.kit", "on"),
  entity("light.east", "on"),
  entity("light.west", "off"),
  entity("light.both", "on", { entity_id: ["light.east", "light.west"] }),
]);

test("a smart fan with one light offers the speed and the bulb", () => {
  const f = piece({});
  const c = fanControls(hass, f, { entity: "light.kit", power: null, fan: "fan.smart" });
  assert.deepEqual(c, { fan: "fan.smart", lights: ["light.kit"] });
  assert.equal(fanTarget(hass, f, c), "fan:f1");
});

test("a fan that is not smart offers each bulb, and a group counts with its members, each once", () => {
  const f = piece({ type: "own_model", extra_lights: ["light.both", "light.west"] });
  const c = fanControls(hass, f, undefined);
  assert.deepEqual(c, { fan: null, lights: ["light.east", "light.west"] });
  assert.equal(fanTarget(hass, f, c), "fan:f1");
});

test("with a single thing to switch the tap switches it, without one it does nothing", () => {
  const f = piece({});
  const target = (link: { entity: string | null; fan: string | null }) => fanTarget(hass, f, fanControls(hass, f, { power: null, ...link }));
  assert.equal(target({ entity: "light.kit", fan: null }), "light.kit");
  assert.equal(target({ entity: null, fan: "fan.plain" }), "fan.plain");
  assert.equal(target({ entity: null, fan: "fan.smart" }), "fan:f1", "a speed needs the panel");
  assert.equal(target({ entity: null, fan: null }), null);
});

test("other furniture and a model without a fan or lights stay as they are", () => {
  assert.equal(fanControls(hass, piece({ type: "own_model", entity: "light.kit" }), undefined), null);
  assert.equal(fanControls(hass, piece({ type: "lamp_pendant", extra_lights: ["light.east"] }), { entity: "light.kit", power: null }), null);
});

test("a speed of nought switches the fan off, and steps are sent as whole per cents", () => {
  assert.deepEqual(speedCall("fan.smart", 0), ["fan", "turn_off", { entity_id: "fan.smart" }]);
  assert.deepEqual(speedCall("fan.smart", 66.666), ["fan", "set_percentage", { entity_id: "fan.smart", percentage: 67 }]);
  assert.equal(hasSpeed(hass.states["fan.plain"]), false);
});

test("the shade stands for the light, the rest of the fan for its panel; while furnishing it is one piece", () => {
  const shade = new Float32Array([1, 1, 1, 0, 0, 0]);
  const range = { id: "light.kit", start: 0, end: 2, body: "fan:f1", pickable: true };
  assert.equal(lampAt([range], shade, 0), "light.kit");
  assert.equal(lampAt([range], shade, 1), "fan:f1");
  assert.equal(lampAt([range], shade, 1, true), "light.kit");
  const dark = { ...range, pickable: false };
  assert.equal(lampAt([dark], shade, 0), "fan:f1", "a fan without a light");
  assert.equal(lampAt([dark], shade, 0, true), undefined);
  assert.equal(lampAt([{ id: "light.a", start: 0, end: 2 }], shade, 1), "light.a", "any other lamp");
});
