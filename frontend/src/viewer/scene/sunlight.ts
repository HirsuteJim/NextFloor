// Patches of sunlight that fall through the windows onto the floor of the room behind them. Each patch ends exactly where the sun's
// rays meet a wall, so it has straight edges, never crosses a wall and never appears behind one.

import { Color } from "three";
import type { Floor, Vec2 } from "../../model.ts";
import { cross, sub } from "../../geometry/vec2.ts";
import type { FloorGeometry } from "../build.ts";
import { DEG, GeoBuffer } from "../geo.ts";
import type { OpeningState } from "../openings.ts";
import type { SunState } from "./types.ts";

/** Longest a patch reaches into the room (metres). */
const MAX_REACH = 7;
/** The sun must be this many degrees above the horizon to shine in. */
const MIN_ELEVATION = 2;
/** Colour of the patch next to the window; the far end is 45 % of it. */
const PATCH_COLOUR: [number, number, number] = [1, 0.82, 0.55];
const FAR_SHARE = 0.45;

type OpeningInfo = FloorGeometry["openings"][number];

/** A signature of what the patches depend on, so they are rebuilt only when it changes. */
export function sunSignature(sun: SunState | null, northDegrees: number, cloud: number, states: Iterable<OpeningState>): string {
  if (!sun) return "";
  return `${sun.elevation.toFixed(1)},${sun.azimuth.toFixed(1)},${northDegrees * DEG},${cloud.toFixed(2)},${[...states].map((o) => (o.cover ?? 0).toFixed(2)).join(",")}`;
}

/** The horizontal direction towards the sun in plan coordinates (x right, z down, "up" is -z). */
export const directionToSun = (azimuthDegrees: number, northDegrees: number): [number, number] => [Math.sin((northDegrees + azimuthDegrees) * DEG), -Math.cos((northDegrees + azimuthDegrees) * DEG)];

/** How much sun gets through: full from 12° up, and clouds take most of it. */
export const daylight = (elevationDegrees: number, cloud: number): number => Math.min(1, elevationDegrees / 12) * (1 - 0.8 * cloud);

/** Whether a window faces the sun, and how directly. */
export const facingSun = (info: OpeningInfo, toSun: readonly [number, number]): number => -info.toRoom[0] * toSun[0] + -info.toRoom[1] * toSun[1];

/**
 * The lit part of the floor behind a window as convex pieces, each point as [metres along the window, metres along the ray]. Between
 * two corners of the room every ray ends on the same wall, so a piece per such strip, cut where its rays meet that wall, is exact.
 */
function litPieces(origin: Vec2, axis: Vec2, ray: Vec2, width: number, from: number, to: number, points: readonly Vec2[], windowEdge: number): Vec2[][] {
  const across = cross(axis, ray);
  if (Math.abs(across) < 1e-6 || to - from < 1e-3) return [];
  // how far along its ray the ray from `s` meets the line of a wall
  const meets = (s: number, a: Vec2, b: Vec2): number => {
    const wall = sub(b, a);
    return cross(sub(a, [origin[0] + axis[0] * s, origin[1] + axis[1] * s]), wall) / cross(ray, wall);
  };
  const corners = points.map((p) => cross(sub(p, origin), ray) / across);
  const stops = [0, ...corners.filter((s) => s > 0 && s < width).sort((a, b) => a - b), width];
  const pieces: Vec2[][] = [];
  for (let i = 1; i < stops.length; i++) {
    const [s0, s1] = [stops[i - 1], stops[i]];
    if (s1 - s0 < 1e-4) continue;
    const middle = (s0 + s1) / 2;
    const entry = meets(middle, points[windowEdge], points[(windowEdge + 1) % points.length]);
    let first: { d: number; a: Vec2; b: Vec2 } | null = null;
    points.forEach((a, k) => {
      const next = (k + 1) % points.length;
      if (k === windowEdge || corners[k] < middle === corners[next] < middle) return;
      const d = meets(middle, a, points[next]);
      if (d > entry && (!first || d < first.d)) first = { d, a, b: points[next] };
    });
    if (!first) continue;
    const { a, b } = first as { a: Vec2; b: Vec2 };
    const wall = [meets(s0, a, b), meets(s1, a, b)];
    const end = (s: number) => wall[0] + ((wall[1] - wall[0]) * (s - s0)) / (s1 - s0);
    // the strip between sill and top of the window, cut along the wall
    const strip: Vec2[] = [[s0, from], [s1, from], [s1, to], [s0, to]];
    const piece: Vec2[] = [];
    strip.forEach((p, k) => {
      const q = strip[(k + 1) % 4];
      const [inP, inQ] = [end(p[0]) - p[1], end(q[0]) - q[1]];
      if (inP >= 0) piece.push(p);
      if (inP >= 0 !== inQ >= 0) {
        const t = inP / (inP - inQ);
        piece.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    if (piece.length >= 3) pieces.push(piece);
  }
  return pieces;
}

export interface SunInputs {
  floor: Floor;
  openings: readonly OpeningInfo[];
  states: ReadonlyMap<string, OpeningState>;
  sun: SunState | null;
  northDegrees: number;
  cloud: number;
}

export function sunlightPatches({ floor, openings, states, sun, northDegrees, cloud }: SunInputs): GeoBuffer {
  const buffer = new GeoBuffer();
  if (!sun || sun.elevation <= MIN_ELEVATION || cloud >= 0.97) return buffer;
  const day = daylight(sun.elevation, cloud);
  const toSun = directionToSun(sun.azimuth, northDegrees);
  // a sun low in the sky throws a patch far into the room
  const reach = 1 / Math.tan(sun.elevation * DEG);
  for (const info of openings) {
    if (info.opening.type !== "window" || !info.exterior) continue;
    const facing = facingSun(info, toSun);
    if (facing < 0.05) continue;
    // a blind lowered over the window shortens the lit part of it
    const top = info.top - (states.get(info.opening.id)?.cover ?? 0) * (info.top - info.sill);
    if (top - info.sill < 0.05) continue;
    const room = floor.rooms.find((r) => r.id === info.opening.room_id);
    if (!room || room.points.length < 3) continue;
    const [origin, ray]: [Vec2, Vec2] = [
      [info.start[0] + info.toRoom[0] * info.faceRoom, info.start[1] + info.toRoom[1] * info.faceRoom],
      [-toSun[0], -toSun[1]],
    ];
    const strength = 0.14 * day * Math.min(1, facing * 1.5);
    const near = new Color(PATCH_COLOUR[0] * strength, PATCH_COLOUR[1] * strength, PATCH_COLOUR[2] * strength);
    const far = near.clone().multiplyScalar(FAR_SHARE);
    const [from, to] = [info.sill * reach, top * reach];
    for (const piece of litPieces(origin, info.axis, ray, info.width, from, Math.min(MAX_REACH, to), room.points, info.opening.edge)) {
      const points = piece.map(([s, d]): [number, number, number] => [origin[0] + info.axis[0] * s + ray[0] * d, 0.02, origin[1] + info.axis[1] * s + ray[1] * d]);
      const colours = piece.map(([, d]) => near.clone().lerp(far, (d - from) / (to - from)));
      for (let i = 2; i < piece.length; i++) buffer.tri(points[0], points[i - 1], points[i], colours[0], colours[i - 1], colours[i]);
    }
  }
  return buffer;
}
