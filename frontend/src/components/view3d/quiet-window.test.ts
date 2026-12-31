import assert from "node:assert/strict";
import test from "node:test";
import { mixWithOthers } from "./quiet-window.ts";

test("the page mixes with other apps' sound while a window is open, and only then", () => {
  const nav = { audioSession: { type: "auto" } } as unknown as Navigator & { audioSession: { type: string } };
  const back = mixWithOthers(nav);
  assert.equal(nav.audioSession.type, "ambient");
  back();
  assert.equal(nav.audioSession.type, "auto");
});

test("a session someone else has set is left alone, and browsers without one do nothing", () => {
  const nav = { audioSession: { type: "play-and-record" } } as unknown as Navigator & { audioSession: { type: string } };
  mixWithOthers(nav)();
  assert.equal(nav.audioSession.type, "play-and-record");
  mixWithOthers({} as Navigator)();
});
