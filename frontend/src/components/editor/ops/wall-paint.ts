// Painting a wall some time after it was chosen: the plan may have changed while a photo was open.

import type { Building, Vec2 } from "../../../model.ts";
import { setWallPaint } from "./edges.ts";

/** One wall of a room by its two corners, as corners may be added before it; `part` of `parts` when it is split. */
export interface PaintEdge {
  from: Vec2;
  to: Vec2;
  part?: number;
  parts: number;
}

/**
 * What a wall colour belongs to: the whole house (outside or inside), one floor's outside, or one room of a floor (two floors may hold
 * a room with the same ID), or one wall of that room.
 */
export type PaintTarget = { house: "wall_paint_outside" | "wall_paint_inside" } | { floor: string } | { floor: string; room: string; edge?: PaintEdge };

/** The plan with that wall painted; null when the floor, room or wall is gone by now. The plan passed in stays as it is. */
export function paintWall(building: Building, target: PaintTarget, color: string): Building | null {
  const next = structuredClone(building);
  if ("house" in target) next.settings[target.house] = color;
  else {
    const floor = next.floors.find((f) => f.id === target.floor);
    if (!floor) return null;
    if (!("room" in target)) floor.wall_paint_outside = color;
    else {
      const room = floor.rooms.find((x) => x.id === target.room);
      if (!room) return null;
      if (!target.edge) room.wall_paint = color;
      else {
        const { from, to, part, parts } = target.edge;
        const same = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
        const edge = room.points.findIndex((p, i) => same(p, from) && same(room.points[(i + 1) % room.points.length], to));
        if (edge < 0) return null;
        setWallPaint(room, edge, color, part, parts);
      }
    }
  }
  return next;
}
