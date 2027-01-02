import assert from "node:assert/strict";
import { test } from "node:test";
import { NormalBlending } from "three";
import { CLEAR_GLASS, GLOWING_GLASS, PAINTED_GLASS, PATTERN_TILE_PASS, makeFloorMaterials, paneOf, setPane } from "./materials.ts";
import { fadeMaterials } from "./floor-motion.ts";

// floor tone (tile.x) and floor gloss (tile.y) are stored as 4 * code on top of the atlas cell: both must be reduced
test("the pattern pass reads the atlas cell of tile.x and tile.y modulo 4", () => {
  assert.match(PATTERN_TILE_PASS, /mod\(tile\.x, 4\.0\), mod\(tile\.y, 4\.0\)/);
});

// #308: the see-through walls facing the camera drew every outside face in raw neon blue in the realistic look, whatever
// the outside colour and material said: they must go through the same wall materials as the solid walls
test("the glass walls take the realistic wall materials, and their cyan glass tint stays out of that look", () => {
  const { glassWall } = makeFloorMaterials({
    mask: { standing: { value: 0xffff }, glass: { value: 0 } },
    look: { value: 4 },
    theme: "real",
    textures: {} as never,
  });
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader: "#include <common>\n#include <begin_vertex>\n#include <project_vertex>", fragmentShader: "#include <common>\nvoid main() {\n#include <color_fragment>\n}" };
  glassWall.onBeforeCompile(shader as never, undefined as never);
  assert.ok(shader.fragmentShader.includes("nfReal(nfRaw, 1)"), "wall materials");
  assert.match(shader.fragmentShader, /#ifdef NF_REAL\s+if \(uTheme != 4\)[^\n]*\s+#endif\s+diffuseColor\.rgb = diffuseColor\.rgb \* 1\.7/, "no neon glass tint in the realistic look");
  assert.ok(shader.fragmentShader.includes("diffuseColor.a *= uGlassAlpha"), "still see-through by the setting");
  // the other looks keep their glass walls as they were: nothing but the real look maps them
  assert.ok(!shader.fragmentShader.includes("nfThemed(diffuseColor.rgb"), "no other look touches them");
});


test("only the custom laying direction hides schematic lines in the realistic floor pass", () => {
  const look = { value: 4 };
  const { floor, pattern } = makeFloorMaterials({
    mask: { standing: { value: 0xffff }, glass: { value: 0 } }, look, theme: "real", textures: {} as never,
  });
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader: "#include <common>\n#include <begin_vertex>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <map_fragment>\n#include <color_fragment>" };
  pattern.onBeforeCompile(shader as never, undefined as never);
  assert.equal(shader.uniforms.uTheme, look);
  assert.match(shader.vertexShader, /vNfCustomDirection = step\(12\.0, tile\.y\)/);
  assert.match(shader.fragmentShader, /uTheme == 4 && vNfCustomDirection > 0\.5/);
  const floorShader = { uniforms: {} as Record<string, unknown>, vertexShader: "#include <common>\n#include <project_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
  floor.onBeforeCompile(floorShader as never, undefined as never);
  assert.match(floorShader.vertexShader, /vNfFloorUv = uv/);
  assert.match(floorShader.fragmentShader, /float gl = mod\(rowCode, 3\.0\)/);
  assert.match(floorShader.fragmentShader, /if \(rowCode >= 3\.0\) floorUv = vNfFloorUv/);
  assert.match(floorShader.fragmentShader, /floorUv : floorUv\.yx/, "both parquet axes rotate");
});

test("walls stand back behind the lines and panels in their plane, in every look", () => {
  for (const theme of ["neon", "real"] as const) {
    const m = makeFloorMaterials({ mask: { standing: { value: 0xffff }, glass: { value: 0 } }, look: { value: 0 }, theme, textures: {} as never });
    for (const wall of [m.wall, m.glassWall]) assert.ok(wall.polygonOffset && wall.polygonOffsetUnits > 0);
    assert.ok(!m.frames.polygonOffset && !m.floor.polygonOffset);
  }
});

test("window panes are clear in the realistic looks and keep their glow elsewhere", () => {
  for (const theme of ["real", "nordic", "warm_evening", "minimal"] as const) {
    assert.equal(paneOf(theme).blending, NormalBlending, theme);
    assert.ok(paneOf(theme).opacity <= 0.15, theme);
  }
  assert.equal(paneOf("neon"), GLOWING_GLASS);
  assert.equal(paneOf("own", { glass: "#ff0000" }), PAINTED_GLASS);
  const m = makeFloorMaterials({ mask: { standing: { value: 0xffff }, glass: { value: 0 } }, look: { value: 4 }, theme: "real", textures: {} as never });
  fadeMaterials(m, 1);
  assert.equal(m.glass.opacity, CLEAR_GLASS.opacity, "a floor that is fully there keeps its panes clear");
  fadeMaterials(m, 0.5);
  assert.equal(m.glass.opacity, CLEAR_GLASS.opacity / 2);
  setPane(m.glass, paneOf("neon"));
  fadeMaterials(m, 1);
  assert.equal(m.glass.opacity, 1);
});
