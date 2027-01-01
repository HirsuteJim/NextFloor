// A ceiling fan and the bulbs under it: what a tap on the fan's body offers. The blades and the motor cover most of a light kit,
// so the small panel it opens holds the fan's speed and a switch for every bulb. A tap on a bulb's own shade still switches that bulb.

import type { FurnitureLinks } from "../../devices.ts";
import type { Furniture } from "../../model.ts";
import type { HassEntity, HomeAssistant } from "../../types.ts";

const SET_SPEED = 1;

export interface FanControls {
  fan: string | null;
  lights: string[];
}

const isSet = (id: string | null | undefined): id is string => !!id && id !== "none";

/** Lights with every group replaced by its members, each once. */
function bulbs(hass: HomeAssistant, ids: readonly string[], seen = new Set<string>()): string[] {
  return ids.flatMap((id) => {
    const st = hass.states[id];
    if (!st || seen.has(id)) return [];
    seen.add(id);
    const members = st.attributes.entity_id;
    const inside = Array.isArray(members) ? bulbs(hass, members as string[], seen) : [];
    return inside.length ? inside : [id];
  });
}

/** The fan and the bulbs of a fixture: a ceiling fan, or a model of one's own with a fan or lights set on it. Null for everything else. */
export function fanControls(hass: HomeAssistant, f: Furniture, link: FurnitureLinks | undefined): FanControls | null {
  const native = f.type === "ceiling_fan";
  if (!native && !(f.type === "own_model" && (isSet(f.fan_entity) || f.extra_lights?.length))) return null;
  const entity = native ? link?.entity : f.entity;
  const fan = native ? link?.fan : isSet(f.fan_entity) ? f.fan_entity : entity?.startsWith("fan.") ? entity : null;
  const lights = [entity, ...(f.extra_lights ?? [])].filter(isSet).filter((id) => !id.startsWith("fan."));
  return { fan: fan && hass.states[fan] ? fan : null, lights: bulbs(hass, lights) };
}

/** Whether a fan takes a speed in per cent. */
export function hasSpeed(st: HassEntity | undefined): boolean {
  return !!st && (((Number(st.attributes.supported_features) || 0) & SET_SPEED) !== 0 || typeof st.attributes.percentage === "number");
}

/** What a tap on the fan's body stands for: the panel, the only thing there is to switch, or nothing. */
export function fanTarget(hass: HomeAssistant, f: Furniture, controls: FanControls | null): string | null {
  if (!controls) return null;
  const { fan, lights } = controls;
  if (lights.length + (fan ? 1 : 0) > 1 || (fan && hasSpeed(hass.states[fan]))) return `fan:${f.id}`;
  return fan ?? lights[0] ?? null;
}

/** The service call for a speed in per cent; nought switches the fan off. */
export function speedCall(fan: string, percentage: number): [string, string, Record<string, unknown>] {
  return percentage <= 0 ? ["fan", "turn_off", { entity_id: fan }] : ["fan", "set_percentage", { entity_id: fan, percentage: Math.round(percentage) }];
}
