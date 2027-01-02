import assert from "node:assert/strict";
import { test } from "node:test";
import { newFloor, type Room, type Vec2 } from "../../model.ts";
import { buildFloorGeometry } from "./build.ts";
import { buildFloors } from "./floors.ts";
import { FLOOR_DIRECTION_FLAG, FLOOR_LOOK } from "./look.ts";
import { materialOfSide, paintOfSide, paintTile, plainRooms, wallMaterialOf, wallPaintOf, type WallPaint } from "./solids.ts";

// a wall 0.2 m thick along z = 0 (from x = 0 to 4): the room "a" lies north of it (z < 0), the room "b" south (z > 0)
const wall: Vec2[] = [[0, -0.1], [4, -0.1], [4, 0.1], [0, 0.1]];
const roomA = { points: [[0, -3], [4, -3], [4, 0], [0, 0]] as Vec2[] };
const roomB = { points: [[0, 0], [4, 0], [4, 3], [0, 3]] as Vec2[] };

test("a wall face takes the paint of the room in front of it, the inside colour without one, the outside colour outdoors", () => {
  const paint: WallPaint = { outside: 0x111111, inside: 0x222222, rooms: [{ points: roomB.points, color: 0x333333 }] };
  const north = paintOfSide(wall, [0, -0.1], [4, -0.1], paint, [roomA, roomB]);
  const south = paintOfSide(wall, [4, 0.1], [0, 0.1], paint, [roomA, roomB]);
  assert.equal(north, 0x222222, "room a has no colour of its own: the inside colour");
  assert.equal(south, 0x333333, "room b has its own colour");
  // the same wall with only room a: its south face looks outdoors
  assert.equal(paintOfSide(wall, [4, 0.1], [0, 0.1], { ...paint, rooms: [] }, [roomA]), 0x111111);
  // the face direction does not depend on how the polygon edge is walked
  assert.equal(paintOfSide(wall, [4, -0.1], [0, -0.1], paint, [roomA, roomB]), 0x222222);
});

test("a floor with an outside colour of its own paints its outer walls in it, the others keep the building's (#110)", () => {
  const settings = { wall_paint_outside: "#aa0000", wall_paint_inside: "#eeeeee" };
  assert.equal(wallPaintOf(settings, { rooms: [], wall_paint_outside: "#808080" }).outside, 0x808080, "the plinth in grey");
  assert.equal(wallPaintOf(settings, { rooms: [] }).outside, 0xaa0000, "the storeys above stay red");
  assert.equal(wallPaintOf(settings, { rooms: [], wall_paint_outside: "nonsense" }).outside, 0xaa0000, "no colour is no override");
  assert.equal(wallPaintOf({ ...settings, wall_paint_inside: 3 } as never, { rooms: [] }).inside, wallPaintOf({} as never, { rooms: [] }).inside, "a number is no colour");
});

test("only the floor's own rooms paint its walls: a room upstairs leaves the wall below it alone (#110)", () => {
  const upstairs = { rooms: [{ ...roomB, wall_paint: "#00ff00" }] };
  const downstairs = { rooms: [roomB] };
  const settings = { wall_paint_inside: "#222222" };
  assert.deepEqual(wallPaintOf(settings, upstairs).rooms.map((r) => r.color), [0x00ff00]);
  const below = wallPaintOf(settings, downstairs);
  assert.equal(paintOfSide(wall, [0, 0.1], [4, 0.1], below, downstairs.rooms), 0x222222, "the inside colour, not the green from upstairs");
});

test("wall materials resolve per room, floor outside, and building defaults", () => {
  const settings = { wall_material_outside: "brick", wall_material_inside: "plaster" };
  const floor = { rooms: [{ ...roomA }, { ...roomB, wall_material: "tile" }] };
  const mat = wallMaterialOf(settings, floor);
  assert.deepEqual(materialOfSide(wall, [0, -0.1], [4, -0.1], mat, floor.rooms), [0, 0], "room A uses inside plaster");
  assert.deepEqual(materialOfSide(wall, [4, 0.1], [0, 0.1], mat, floor.rooms), [5, 0], "room B uses wall tile");
  assert.deepEqual(materialOfSide(wall, [4, 0.1], [0, 0.1], wallMaterialOf(settings, { rooms: [roomA] }), [roomA]), [1, 0], "outdoors uses brick");
  const stoneFloor = wallMaterialOf(settings, { rooms: [], wall_material_outside: "stone" });
  assert.equal(stoneFloor.outside, 4, "floor outside overrides building outside");
});

test("the realistic look tints plaster with the paint somebody set, also without solid walls (#151)", () => {
  type Mat = ReturnType<typeof wallMaterialOf>;
  const floor = { rooms: [{ ...roomA }, { ...roomB, wall_paint: "#a8d0f0" }] };
  const north = (mat: Mat) => materialOfSide(wall, [0, -0.1], [4, -0.1], mat, floor.rooms);
  const south = (mat: Mat) => materialOfSide(wall, [4, 0.1], [0, 0.1], mat, floor.rooms);
  const outdoors = (mat: Mat) => materialOfSide(wall, [4, 0.1], [0, 0.1], mat, [roomA]);
  // no paint anywhere: tile.y stays 0, exactly as before
  const plain = wallMaterialOf({}, { rooms: [roomA, roomB] });
  assert.deepEqual([north(plain), south(plain), outdoors(plain)], [[0, 0], [0, 0], [0, 0]]);
  // white inside paint on room a (31, 31, 31 in 5 bits); room b keeps its own light blue; outdoors has no paint set
  const mat = wallMaterialOf({ wall_paint_inside: "#ffffff" }, floor);
  assert.deepEqual(north(mat), [0, -1 - 32767]);
  assert.deepEqual(south(mat), [0, -1 - ((0xa8 >> 3) * 1024 + (0xd0 >> 3) * 32 + (0xf0 >> 3))]);
  assert.deepEqual(outdoors(wallMaterialOf({ wall_paint_inside: "#ffffff" }, { rooms: [roomA] })), [0, 0],"no outside paint set: outdoors unchanged");
  // the floor's outside colour wins over the building's, and the material index stays in tile.x
  const out = wallMaterialOf({ wall_paint_outside: "#aa0000", wall_material_outside: "brick" }, { rooms: [roomA], wall_paint_outside: "#808080" });
  assert.deepEqual(outdoors(out), [1, -1 - ((0x80 >> 3) * 1057)]);
});

test("a room's floor colour rides on the floor's tile.x and keeps the material for the pattern and the realistic look (#263)", () => {
  const tileOf = (floor_color?: string | null) => {
    const room = { id: "r", name: "r", area_id: null, points: [[0, 0], [4, 0], [4, 3], [0, 3]] as Vec2[], floor_material: "oak", floor_color };
    return buildFloors({ ...newFloor("f", "F", 0), rooms: [room] }, []).buffer.tile?.slice(0, 2);
  };
  assert.deepEqual(tileOf(undefined), [1, 0], "oak: atlas tile (1, 0), as before");
  assert.deepEqual(tileOf(null), [1, 0]);
  assert.deepEqual(tileOf("nonsense"), [1, 0], "no colour is no tone");
  const [x, y] = tileOf("#3b2a1e") ?? [];
  assert.equal(y, 0);
  // what the shaders read back: the paint as floor((x + 0.5) / 4), the material as x mod 4
  assert.equal(Math.floor((x + 0.5) / 4), paintTile(0x3b2a1e));
  assert.equal(x - 4 * Math.floor((x + 0.5) / 4), 1);
});

test("a room's floor gloss rides on the floor's tile.y as 4 * its code and leaves the pattern row alone (#298)", () => {
  const tileOf = (floor_gloss?: string | null) => {
    const room = { id: "r", name: "r", area_id: null, points: [[0, 0], [4, 0], [4, 3], [0, 3]] as Vec2[], floor_material: "marble", floor_color: "#3b2a1e", floor_gloss } as Room;
    return buildFloors({ ...newFloor("f", "F", 0), rooms: [room] }, []).buffer.tile?.slice(0, 2);
  };
  assert.deepEqual(tileOf(undefined)?.[1], 1, "marble row 1, as before");
  assert.equal(tileOf(null)?.[1], 1);
  assert.equal(tileOf("nonsense")?.[1], 1, "an unknown value is no gloss");
  assert.equal(tileOf("matte")?.[1], 1 + 4);
  assert.equal(tileOf("glossy")?.[1], 1 + 8);
  assert.equal(tileOf("matte")?.[0], tileOf(null)?.[0], "the tone in tile.x is untouched");
});


test("the custom room direction rotates only its floor UV and preserves gloss, tone, atlas cell and slabs", () => {
  const room: Room = { id: "r", name: "r", area_id: null, points: [[0, 0], [4, 0], [4, 3], [0, 3]], floor_material: "oak", floor_color: "#3b2a1e", floor_gloss: "glossy" };
  const floor = newFloor("f", "F", 0);
  const make = (floor_direction?: number | null, floor_material = "oak", floor_gloss = room.floor_gloss) =>
    buildFloors({ ...floor, rooms: [{ ...room, floor_direction, floor_material, floor_gloss }] }, []);
  const legacy = make();
  const legacyEnd = legacy.roomTris[0].end * 3 * 2;
  for (const [direction, cosine, sine] of [[0, 1, 0], [90, 0, 1], [45, Math.SQRT1_2, Math.SQRT1_2]]) {
    const custom = make(direction);
    assert.deepEqual(custom.buffer.p, legacy.buffer.p);
    assert.deepEqual(custom.buffer.c, legacy.buffer.c);
    assert.deepEqual(custom.buffer.uv?.slice(legacyEnd), legacy.buffer.uv?.slice(legacyEnd));
    assert.deepEqual(custom.buffer.tile?.slice(legacyEnd), legacy.buffer.tile?.slice(legacyEnd));
    for (let i = 0; i < legacyEnd; i += 2) {
      const [x, z] = legacy.buffer.uv!.slice(i, i + 2);
      assert.ok(Math.abs(custom.buffer.uv![i] - (x * cosine + z * sine)) < 1e-8);
      assert.ok(Math.abs(custom.buffer.uv![i + 1] - (z * cosine - x * sine)) < 1e-8);
      assert.equal(custom.buffer.tile![i], legacy.buffer.tile![i]);
      assert.equal(custom.buffer.tile![i + 1], legacy.buffer.tile![i + 1] + FLOOR_DIRECTION_FLAG);
    }
  }
  for (const gloss of [null, "matte", "glossy"] as const) {
    const row = FLOOR_LOOK.oak.tile[1];
    const rowCode = gloss === null ? 0 : gloss === "matte" ? 1 : 2;
    assert.equal(make(90, "oak", gloss).buffer.tile![1], row + 4 * rowCode + FLOOR_DIRECTION_FLAG);
  }
  assert.deepEqual(make(null).buffer.uv, legacy.buffer.uv);
  assert.deepEqual(make(null).buffer.tile, legacy.buffer.tile);
  assert.deepEqual(make(45, "carpet").buffer.uv, make(undefined, "carpet").buffer.uv);
  assert.deepEqual(make(45, "carpet").buffer.tile, make(undefined, "carpet").buffer.tile);
});

test("plain wall colours carry the paint in full, and the material index still rounds to itself", () => {
  const room = { points: [[0, 0], [4, 0], [4, 4], [0, 4]] as Vec2[] };
  const poly: Vec2[] = [[0, -0.2], [4, -0.2], [4, 0], [0, 0]];
  for (const [paint, wall_material_inside, index] of [["#9ba86f", null, 0], ["#7a1830", "brick", 1], ["#ffffff", "logs", 8], ["#000000", null, 0]] as const) {
    const [x, y] = materialOfSide(poly, [0, 0], [4, 0], wallMaterialOf({ wall_paint_inside: paint, wall_material_inside, plain_walls: true }, { rooms: [room] }), [room]);
    assert.equal(Math.floor(x + 0.5), index);
    assert.ok(x <= 8.5, "above it the shader sees the top of a wall");
    const [hi, lo] = [-y - 1, (x - index) * 1024];
    const channel = (shift: number) => ((hi >> (shift * 5)) & 31) * 8 + ((lo >> (shift * 3)) & 7);
    assert.equal(channel(2) * 65536 + channel(1) * 256 + channel(0), Number.parseInt(paint.slice(1), 16));
  }
});

test("plain rooms: painted plaster only, by the room's own paint and material or the ones of the house", () => {
  const rooms = [{ id: "own", wall_paint: "#aabbcc" }, { id: "none" }, { id: "tiles", wall_paint: "#aabbcc", wall_material: "tile" }, { id: "plaster", wall_material: "plaster" }];
  assert.deepEqual([...plainRooms({}, rooms)], ["own"]);
  assert.deepEqual([...plainRooms({ wall_paint_inside: "#ffffff" }, rooms)], ["own", "none", "plaster"]);
  assert.deepEqual([...plainRooms({ wall_paint_inside: "#ffffff", wall_material_inside: "brick" }, rooms)], ["plaster"]);
});

/** The pure colours ("r", "g", "b", else "-") on the faces of the walls that stand in a line: x or z at `at`, seen from `side`. */
function colorsAlong(rooms: Room[], axis: "x" | "z", at: number, free: object = {}): Map<string, string> {
  const floor = { ...newFloor("f", "F", 0), height: 2.5, rooms, ...free };
  const geo = buildFloorGeometry(floor, 0.3, 0.2, [], undefined, undefined, wallPaintOf({}, floor), false);
  const [p, c] = [geo.walls.getAttribute("position"), geo.walls.getAttribute("color")];
  const out = new Map<string, string>();
  for (let i = 0; i < p.count; i += 3) {
    const [x, z] = [[0, 1, 2].map((k) => p.getX(i + k)), [0, 1, 2].map((k) => p.getZ(i + k))];
    const [across, along] = axis === "z" ? [z, x] : [x, z];
    if (across.some((v) => Math.abs(v - at) > 1e-3) || Math.max(...along) - Math.min(...along) < 0.5) continue;
    const [r, g, b] = [c.getX(i), c.getY(i), c.getZ(i)];
    const name = r > 3 * (g + b) ? "r" : g > 3 * (r + b) ? "g" : b > 3 * (r + g) ? "b" : "-";
    out.set(`${Math.min(...along).toFixed(1)}-${Math.max(...along).toFixed(1)}`, name);
  }
  return out;
}
const [RED, GREEN, BLUE] = ["#ff0000", "#00ff00", "#0000ff"];
const painted = (extra: Partial<Room>): Room => ({ id: "r", name: "r", area_id: null, points: [[0, 0], [6, 0], [6, 4], [0, 4]], floor_material: "oak", ...extra });
const seen = (m: Map<string, string>) => [...new Set(m.values())].sort().join("");

test("one wall has its own colour, the others keep the room's or the building's", () => {
  const room = painted({ wall_paint: RED, wall_paints: [GREEN, null, null, null] });
  assert.equal(seen(colorsAlong([room], "z", 0)), "g");
  assert.equal(seen(colorsAlong([room], "x", 6)), "r");
  const only = painted({ wall_paints: [null, BLUE, null, null] });
  assert.equal(seen(colorsAlong([only], "x", 6)), "b");
  assert.equal(seen(colorsAlong([only], "z", 0)), "-", "no colour for the room: the inside default");
  assert.equal(seen(colorsAlong([only], "z", -0.3)), "-", "the outside is not touched");
  assert.equal(seen(colorsAlong([painted({ wall_paint: RED, wall_paints: ["nonsense", null, null, null] })], "z", 0)), "r");
});

test("a wall between two rooms has a colour on each side", () => {
  const left = painted({ id: "a", points: [[0, 0], [3, 0], [3, 4], [0, 4]], wall_paints: [null, GREEN, null, null] });
  const right = painted({ id: "b", points: [[3, 0], [6, 0], [6, 4], [3, 4]], wall_paint: RED });
  assert.equal(seen(colorsAlong([left, right], "x", 2.9)), "g");
  assert.equal(seen(colorsAlong([left, right], "x", 3.1)), "r");
});

test("a wall cut in two, and a straight wall with a corner in it, show both colours", () => {
  const cut = colorsAlong([painted({ wall_splits: [[2], null, null, null], wall_paints: [[GREEN, BLUE], null, null, null] })], "z", 0);
  assert.deepEqual([cut.get("0.0-2.0"), cut.get("2.0-6.0")], ["g", "b"]);
  const points: Vec2[] = [[0, 0], [2, 0], [6, 0], [6, 4], [0, 4]];
  const corner = colorsAlong([painted({ points, wall_paints: [GREEN, BLUE, null, null, null] })], "z", 0);
  assert.deepEqual([corner.get("0.0-2.0"), corner.get("2.0-6.0")], ["g", "b"]);
  assert.deepEqual([...colorsAlong([painted({ points, wall_paints: [GREEN, GREEN, null, null, null] })], "z", 0).keys()], ["0.0-6.0"], "one colour stays one wall");
});

test("a free wall in the room keeps the room's colour, also close to a wall with its own", () => {
  const walls = [{ id: "w", a: [1, 0.4], b: [5, 0.4] }];
  const room = painted({ wall_paint: RED, wall_paints: [GREEN, null, null, null] });
  assert.equal(seen(colorsAlong([room], "z", 0.3, { walls })), "r");
});

test("the realistic look gets a single wall's colour too, and a plan without any paint stays without", () => {
  const mat = wallMaterialOf({}, { rooms: [painted({ wall_paints: [null, null, GREEN, null] })] });
  assert.equal(mat.paint?.rooms[0].color, -1, "the other walls stay unpainted");
  assert.deepEqual(mat.paint?.rooms[0].walls, [null, null, 0x00ff00, null]);
  assert.equal(wallMaterialOf({}, { rooms: [painted({ wall_paints: [null, null, null, null] })] }).paint, undefined);
});

test("a room with only one painted wall counts as painted for plain walls", () => {
  assert.deepEqual([...plainRooms({}, [painted({ wall_paints: [GREEN, null, null, null] }), painted({ id: "none", wall_paints: [null, [null, null]] })])], ["r"]);
});
