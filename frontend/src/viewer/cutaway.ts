// Looking into a room from outside it: when the camera has backed out of a room through a wall and still looks into it, that wall
// is left out of the picture, with what hangs on it. Only the wall: every other room, floor and piece of furniture stays. No DOM in here.

import { Plane, ShaderChunk, Vector3, type Box3, type Material } from "three";
import { pointInPolygon, type Vec2 } from "../model.ts";

type Point = readonly [number, number, number];

/** A wall that is left out: an upright box along it. (nx, nz) points away from the held room; `n` and `s` are measured across and along it. */
export interface CutBox {
  nx: number;
  nz: number;
  n: readonly [number, number];
  s: readonly [number, number];
  y: readonly [number, number];
}

/** The walls left out now, the held room's own first. */
export type Cut = readonly CutBox[];

export interface CutRoom {
  id: string;
  points: readonly Vec2[];
  ground: number;
  top: number;
}

/** The room the camera was last inside, and where it stood in it. */
export interface Held {
  id: string;
  at: Vec2;
}

/** As many walls in a row make way, and only while the camera is this near (metres) to where it left the room. */
const MOST = 3;
const FAR = 9;
/** Edges of two rooms this close together are the two faces of one wall. */
const SAME = 0.5;
const REACH = 0.12;

const across = (b: CutBox, x: number, z: number) => b.nx * x + b.nz * z;
const along = (b: CutBox, x: number, z: number) => b.nx * z - b.nz * x;

/** Whether a place lies in a wall that is left out (without a height: anywhere in it). */
export const inCut = (cut: Cut | null | undefined, x: number, z: number, y?: number): boolean =>
  !!cut?.some((b) => {
    const [n, s] = [across(b, x, z), along(b, x, z)];
    return n > b.n[0] && n < b.n[1] && s > b.s[0] && s < b.s[1] && (y === undefined || (y > b.y[0] && y < b.y[1]));
  });

/** Where the way from a to b crosses the edges of a room: its part (0 to 1) and the edge. */
function crossings(room: readonly Vec2[], a: Vec2, b: Vec2, reach = 1): { t: number; edge: number }[] {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  return room
    .flatMap((p, edge) => {
      const q = room[(edge + 1) % room.length];
      const [ex, ez] = [q[0] - p[0], q[1] - p[1]];
      const det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) return [];
      const t = ((p[0] - a[0]) * ez - (p[1] - a[1]) * ex) / det;
      const u = ((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / det;
      return t > 0 && t < reach && u >= 0 && u <= 1 ? [{ t, edge }] : [];
    })
    .sort((m, n) => m.t - n.t);
}

/** The room whose walls make way: the one the camera is in, or the one it has left and still looks into. */
export function holdRoom(held: Held | null, eye: Point, look: Vec2, rooms: readonly CutRoom[]): Held | null {
  const last = held && rooms.find((r) => r.id === held.id);
  const inside = rooms.find((r) => eye[1] > r.ground && eye[1] < r.top && pointInPolygon([eye[0], eye[2]], r.points as Vec2[]));
  if (inside && (!last || inside.id === last.id || !crossings(last.points, [eye[0], eye[2]], [eye[0] + look[0], eye[2] + look[1]], Infinity).length)) return { id: inside.id, at: [eye[0], eye[2]] };
  // far away it is the house that is looked at, not the room: it stays whole until the camera has been in a room again
  return last && Math.hypot(eye[0] - held.at[0], eye[2] - held.at[1]) < FAR ? held : null;
}

/** The walls between a camera outside the room it holds and the place where it stood in it; null: every wall stays. `half`: from a room's edge to the middle of its wall, `outer`: how thick outside walls are. */
export function cutFor(held: Held | null, eye: Point, look: Vec2, rooms: readonly CutRoom[], half: number, outer: number): Cut | null {
  const room = held && rooms.find((r) => r.id === held.id);
  if (!room) return null;
  const from: Vec2 = [eye[0], eye[2]];
  if (eye[1] < room.top && pointInPolygon(from, room.points as Vec2[])) return null;
  // it looks past the room: the house is whole again
  if (!crossings(room.points, from, [from[0] + look[0], from[1] + look[1]], Infinity).length) return null;
  const way = Math.hypot(held.at[0] - from[0], held.at[1] - from[1]);
  // from the room outwards; the held room's edge leads its wall
  const hits = [room, ...rooms.filter((r) => r !== room)]
    .flatMap((r) => crossings(r.points, from, held.at).map((h) => ({ r, out: (1 - h.t) * way, t: h.t, a: r.points[h.edge], b: r.points[(h.edge + 1) % r.points.length] })))
    .sort((p, q) => p.out - q.out);
  const start = hits.findIndex((h) => h.r === room);
  if (start < 0) return null;
  const walls: (typeof hits)[] = [];
  for (const h of hits.slice(start)) {
    const wall = walls[walls.length - 1];
    if (wall && h.out - wall[0].out < SAME) wall.push(h);
    else walls.push([h]);
  }
  const boxes = walls.slice(0, MOST).flatMap((wall): CutBox[] => {
    const [{ r, t, a, b }] = wall;
    // seen over the wall, down to the floor where the camera stood
    if (eye[1] + (room.ground - eye[1]) * t > r.top) return [];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    if (nx * (from[0] - held.at[0]) + nz * (from[1] - held.at[1]) < 0) [nx, nz] = [-nx, -nz];
    const box = { nx, nz } as CutBox;
    const n = wall.map((h) => across(box, ...h.a)).filter((d, i) => i === 0 || Math.abs(d - across(box, ...a)) < SAME);
    const s = [along(box, ...a), along(box, ...b)].sort((p, q) => p - q);
    const open = n.length < 2 ? Math.max(outer, half) : half;
    return [{ nx, nz, n: [Math.min(...n) - half - REACH, Math.max(...n) + open + REACH], s: [s[0] + half, s[1] - half], y: [r.ground + 0.005, r.top + 0.05] }];
  });
  return boxes.length ? boxes : null;
}

const SIDES = 6;
const planes = Array.from({ length: MOST * SIDES }, () => new Plane());

/** The planes that leave out the walls of a cut, for `Material.clippingPlanes` with `clipIntersection`. One shared set: always as many, so no shader is built twice. */
export function cutPlanes(cut: Cut): Plane[] {
  for (let i = 0; i < MOST; i++) {
    const b = cut[Math.min(i, cut.length - 1)];
    const [n, s] = [new Vector3(b.nx, 0, b.nz), new Vector3(-b.nz, 0, b.nx)];
    const up = new Vector3(0, 1, 0);
    // a plane leaves out what lies on its negative side: they all look out of the box
    ([[n, b.n], [s, b.s], [up, b.y]] as const).forEach(([dir, [lo, hi]], k) => {
      planes[i * SIDES + k * 2].set(dir.clone().negate(), lo);
      planes[i * SIDES + k * 2 + 1].set(dir.clone(), -hi);
    });
  }
  return planes;
}

/** Whether a model with these outer bounds reaches into a wall that is left out. */
export function touchesCut(cut: Cut, box: Box3): boolean {
  const corners = [box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => [x, z] as const));
  return cut.some((b) => {
    const meets = (of: typeof across, [lo, hi]: readonly [number, number]) => {
      const at = corners.map(([x, z]) => of(b, x, z));
      return Math.max(...at) > lo && Math.min(...at) < hi;
    };
    return meets(across, b.n) && meets(along, b.s);
  });
}

/** Lets a material leave out the cut's walls, or draw everything again. */
export function setCut(material: Material, cut: Plane[] | null): void {
  material.clippingPlanes = cut;
  material.clipIntersection = !!cut;
}

// three.js leaves out what lies behind ALL planes of a material, which is one box; here every six planes are a box of their own.
// Only materials with `clipIntersection` have this part of the shader, and only cuts use that.
ShaderChunk.clipping_planes_fragment = ShaderChunk.clipping_planes_fragment.replace(
  /bool clipped = true;[\s\S]*?if \( clipped \) discard;/,
  `for ( int b = UNION_CLIPPING_PLANES; b < NUM_CLIPPING_PLANES; b += ${SIDES} ) {
				bool clipped = true;
				for ( int i = b; i < b + ${SIDES}; i ++ ) clipped = clipped && dot( vClipPosition, clippingPlanes[ i ].xyz ) > clippingPlanes[ i ].w;
				if ( clipped ) discard;
			}`,
);
