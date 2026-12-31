// Looking into a room from outside it: when the camera has backed out of a room through a wall and still looks into it, the wall
// it went through and everything on the camera's side of it is left out of the picture. No DOM and no scene in here.

import { Vector4, type Matrix4, type PerspectiveCamera } from "three";
import { pointInPolygon, type Vec2 } from "../model.ts";

type Point = readonly [number, number, number];

/** An upright plane: the side where nx * x + nz * z < d is left out. */
export interface Cut {
  nx: number;
  nz: number;
  d: number;
}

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

/** How far a point lies on the kept side of a cut (negative: it is left out). */
export const beyond = (cut: Cut, x: number, z: number): number => cut.nx * x + cut.nz * z - cut.d;

/** The part of the way from the eye to a point that lies on the left out side (0: none, 1: all of it). */
export function hiddenPart(cut: Cut | null | undefined, eye: Point, p: Point): number {
  if (!cut) return 0;
  const [from, to] = [beyond(cut, eye[0], eye[2]), beyond(cut, p[0], p[2])];
  return from >= 0 ? 0 : to <= 0 ? 1 : from / (from - to);
}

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
  return last ? held : null;
}

/** The cut for a camera outside the room it holds, `inset` metres inside the edge it looks through; null: the walls stay whole. */
export function cutFor(held: Held | null, eye: Point, look: Vec2, rooms: readonly CutRoom[], inset: number): Cut | null {
  const room = held && rooms.find((r) => r.id === held.id);
  if (!room) return null;
  const from: Vec2 = [eye[0], eye[2]];
  if (eye[1] < room.top && pointInPolygon(from, room.points as Vec2[])) return null;
  // it looks past the room: the house is whole again
  if (!crossings(room.points, from, [from[0] + look[0], from[1] + look[1]], Infinity).length) return null;
  const hit = crossings(room.points, from, held.at)[0];
  // seen over the wall, down to the floor where the camera stood
  if (!hit || eye[1] + (room.ground - eye[1]) * hit.t > room.top) return null;
  const [a, b] = [room.points[hit.edge], room.points[(hit.edge + 1) % room.points.length]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  if (nx * (held.at[0] - a[0]) + nz * (held.at[1] - a[1]) < 0) [nx, nz] = [-nx, -nz];
  const cut = { nx, nz, d: nx * a[0] + nz * a[1] + inset };
  return beyond(cut, eye[0], eye[2]) < -0.05 ? cut : null;
}

/** Moves the near plane of a projection onto the cut (Lengyel's oblique near plane), so the graphics card leaves out what lies before it. */
export function applyCut(camera: PerspectiveCamera, cut: Cut): void {
  const plane = new Vector4(cut.nx, 0, cut.nz, -cut.d).applyMatrix4(normalMatrix(camera.matrixWorld));
  const e = camera.projectionMatrix.elements;
  const q = new Vector4((Math.sign(plane.x) + e[8]) / e[0], (Math.sign(plane.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  plane.multiplyScalar(2 / plane.dot(q));
  [e[2], e[6], e[10], e[14]] = [plane.x, plane.y, plane.z + 1, plane.w];
}

/** Planes go into camera space with the transposed camera matrix. */
const normalMatrix = (world: Matrix4): Matrix4 => world.clone().transpose();
