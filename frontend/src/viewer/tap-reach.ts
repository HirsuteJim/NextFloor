// What a tap can reach: with tap_in_room the devices of what is opened, and the circle of a fan whose blades turn.

/** Where a device stands, or what is opened in the view (null: the whole house, or the whole floor). */
export interface Place {
  floorId: string | null;
  roomId: string | null;
}

/** A device in a room can be switched once that room is open; one outside any room once its floor is open. */
export function inReach(device: Place, opened: Place): boolean {
  return device.roomId ? device.roomId === opened.roomId : device.floorId === opened.floorId;
}

type Xyz = { x: number; y: number; z: number };

/** How far along a ray it crosses the flat circle the blades of a turning fan sweep; null beside it. A tap between two blades means the fan too. */
export function sweptAt(ray: { origin: Xyz; direction: Xyz }, hub: Xyz, reach: number): number | null {
  const { origin: o, direction: d } = ray;
  if (Math.abs(d.y) < 1e-6) return null;
  const t = (hub.y - o.y) / d.y;
  return t > 0 && Math.hypot(o.x + d.x * t - hub.x, o.z + d.z * t - hub.z) <= reach ? t : null;
}
