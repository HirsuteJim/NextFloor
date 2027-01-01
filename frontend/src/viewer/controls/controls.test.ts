import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { PerspectiveCamera } from "three";
import { canGrabPointer, OrbitControls, walkKey } from "./controls.ts";

test("walking keys go by their place on the keyboard, so AZERTY walks with Z Q S D", () => {
  // QWERTY and QWERTZ
  assert.equal(walkKey({ code: "KeyW", key: "w" }), "w");
  assert.equal(walkKey({ code: "KeyA", key: "a" }), "a");
  // AZERTY: Z sits where W is, Q where A is, A where Q is
  assert.equal(walkKey({ code: "KeyW", key: "z" }), "w");
  assert.equal(walkKey({ code: "KeyA", key: "q" }), "a");
  assert.equal(walkKey({ code: "KeyQ", key: "a" }), "q");
  // arrows, and a browser without code
  assert.equal(walkKey({ code: "ArrowUp", key: "ArrowUp" }), "arrowup");
  assert.equal(walkKey({ key: "D" }), "d");
  // other keys
  assert.equal(walkKey({ code: "KeyZ", key: "w" }), null);
  assert.equal(walkKey({ code: "Space", key: " " }), null);
});

test("Ctrl and Shift + left-drag take precedence over grabbing an object", () => {
  assert.equal(canGrabPointer({ button: 0, ctrlKey: true, shiftKey: false }), false);
  assert.equal(canGrabPointer({ button: 0, ctrlKey: false, shiftKey: true }), false);
  assert.equal(canGrabPointer({ button: 0, ctrlKey: false, shiftKey: false }), true);
  assert.equal(canGrabPointer({ button: 1, ctrlKey: false, shiftKey: false }), false);
});

/** The camera's controls on a fake element: `hold` answers whether something opened. Sends pointer events and tells how far the view turned or moved. */
function press(opens: boolean) {
  (globalThis as { window?: unknown }).window ??= new EventTarget();
  const el = Object.assign(new EventTarget(), { clientHeight: 600, clientWidth: 800, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const log: string[] = [];
  const events = { change() {}, tap: () => log.push("tap"), doubleTap() {}, hold: (_x: number, _y: number, id: number) => (log.push(`hold ${id}`), opens) };
  const controls = new OrbitControls(el as unknown as HTMLElement, new PerspectiveCamera(), events);
  const start = structuredClone({ theta: controls.view.theta, x: controls.view.target.x, z: controls.view.target.z });
  return {
    log,
    send: (type: string, x: number, y = 100, more: object = {}) => el.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: x, clientY: y, ...more })),
    turned: () => controls.view.theta !== start.theta,
    panned: () => controls.view.target.x !== start.x || controls.view.target.z !== start.z,
  };
}

test("two fingers sideways on a trackpad move the view, up and down zoom, a pinch only zooms", () => {
  (globalThis as { window?: unknown }).window ??= new EventTarget();
  const wheel = (deltaX: number, deltaY: number, more: object = {}) => {
    const el = Object.assign(new EventTarget(), { clientHeight: 600, clientWidth: 800, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
    const controls = new OrbitControls(el as unknown as HTMLElement, new PerspectiveCamera(), { change() {}, tap() {}, doubleTap() {}, hold: () => false });
    const [radius, x, z] = [controls.view.radius, controls.view.target.x, controls.view.target.z];
    const e = Object.assign(new Event("wheel", { cancelable: true }), { deltaX, deltaY, deltaMode: 0, ctrlKey: false, ...more });
    el.dispatchEvent(e);
    controls.dispose();
    assert.ok(e.defaultPrevented, "the page behind stays where it is");
    return { zoomed: Math.sign(controls.view.radius - radius), moved: Math.hypot(controls.view.target.x - x, controls.view.target.z - z), right: (controls.view.target.x - x) * Math.cos(controls.view.theta) - (controls.view.target.z - z) * Math.sin(controls.view.theta) };
  };
  const side = wheel(40, 6);
  assert.equal(side.zoomed, 0);
  assert.ok(side.right > 0, "the picture follows the fingers");
  assert.ok(wheel(-40, 6).right < 0);
  assert.deepEqual([wheel(6, 40).zoomed, wheel(6, 40).moved], [1, 0]);
  assert.deepEqual([wheel(9, -3, { ctrlKey: true }).zoomed, wheel(9, -3, { ctrlKey: true }).moved], [-1, 0]);
});

/** A view with markers above its canvas; `send` dispatches on the canvas or, with `above`, on a marker. */
function pinchable() {
  const win = ((globalThis as { window?: unknown }).window ??= new EventTarget()) as EventTarget;
  const parent = {};
  const el = Object.assign(new EventTarget(), { parentNode: parent, clientHeight: 600, clientWidth: 800, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const controls = new OrbitControls(el as unknown as HTMLElement, new PerspectiveCamera(), { change() {}, tap() {}, doubleTap() {}, hold: () => false });
  const send = (type: string, more: object = {}, path: unknown[] = [el, parent]) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...more });
    Object.defineProperty(e, "composedPath", { value: () => path });
    win.dispatchEvent(e);
    if (path[0] === el) el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, pointerId: 1, button: 0, clientX: 0, clientY: 0, ...more }));
    return e.defaultPrevented;
  };
  return { controls, parent, send };
}

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("a pinch in Apple's web view zooms by as much as the fingers spread, and never zooms the page", () => {
  const { controls, parent, send } = pinchable();
  const start = controls.view.radius;
  assert.ok(send("gesturestart", { scale: 1 }));
  assert.ok(send("gesturechange", { scale: 1.1 }));
  near(controls.view.radius, start / 1.1);
  // a browser that also reports the pinch as a wheel does not zoom twice
  send("wheel", { deltaY: -10, ctrlKey: true });
  near(controls.view.radius, start / 1.1);
  send("gesturechange", { scale: 1 });
  near(controls.view.radius, start);
  assert.ok(send("gestureend", { scale: 1 }));
  // over a marker above the canvas too, but not elsewhere on the page
  send("gesturestart", { scale: 1 }, [{}, parent]);
  assert.ok(send("gesturechange", { scale: 0.9 }, [{}, parent]));
  send("gestureend", { scale: 0.9 }, [{}, parent]);
  near(controls.view.radius, start / 0.9);
  assert.equal(send("gesturestart", { scale: 1 }, [{}]), false);
  assert.equal(send("gesturechange", { scale: 2 }, [{}]), false);
  near(controls.view.radius, start / 0.9);
  controls.dispose();
  assert.equal(send("gesturestart", { scale: 1 }, [{}, parent]), false);
});

test("a pinch does not double the zoom of two fingers on a screen, and a locked view stays", () => {
  const { controls, send } = pinchable();
  const start = controls.view.radius;
  send("pointerdown");
  send("gesturestart", { scale: 1 });
  assert.ok(send("gesturechange", { scale: 1.1 }));
  near(controls.view.radius, start);
  send("pointerup");
  send("gestureend", { scale: 1.1 });
  controls.locked = true;
  send("gesturestart", { scale: 1 });
  assert.ok(send("gesturechange", { scale: 1.1 }));
  near(controls.view.radius, start);
  controls.dispose();
});

test("a pinch that arrives as a wheel with Ctrl follows the fingers; a mouse wheel keeps its step", () => {
  const { controls, parent, send } = pinchable();
  const start = controls.view.radius;
  send("wheel", { deltaY: -100 * Math.log(1.1), ctrlKey: true });
  near(controls.view.radius, start / 1.1);
  controls.view.radius = start;
  send("wheel", { deltaY: 100, ctrlKey: true });
  near(controls.view.radius, start * Math.exp(0.15));
  controls.view.radius = start;
  send("wheel", { deltaY: 100 });
  near(controls.view.radius, start * Math.exp(0.15));
  // over a marker: the pinch zooms the view, plain scrolling is left alone
  controls.view.radius = start;
  assert.ok(send("wheel", { deltaY: -5, ctrlKey: true }, [{}, parent]));
  near(controls.view.radius, start * Math.exp(-0.05));
  assert.equal(send("wheel", { deltaY: -5 }, [{}, parent]), false);
  controls.dispose();
});

test("a long press that opens something keeps the view still until the finger lifts", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const p = press(true);
    p.send("pointerdown", 100);
    mock.timers.tick(500);
    p.send("pointermove", 180);
    p.send("pointerup", 180);
    assert.deepEqual(p.log, ["hold 1"]);
    assert.equal(p.turned(), false);
    p.send("pointerdown", 100);
    p.send("pointermove", 180);
    p.send("pointermove", 220);
    assert.equal(p.turned(), true, "the next drag turns it again");
  } finally {
    mock.timers.reset();
  }
});

test("a long press on nothing can still turn into a drag", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const p = press(false);
    p.send("pointerdown", 100);
    mock.timers.tick(500);
    p.send("pointermove", 180);
    p.send("pointermove", 220);
    assert.equal(p.turned(), true);
  } finally {
    mock.timers.reset();
  }
});

test("a press that pans is no hold, however slowly it starts", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const how of [{ button: 2 }, { button: 1 }, { shiftKey: true }, { ctrlKey: true }]) {
      const p = press(true);
      p.send("pointerdown", 100, 100, how);
      mock.timers.tick(500);
      p.send("pointermove", 180, 100, how);
      p.send("pointermove", 220, 100, how);
      assert.deepEqual(p.log, [], JSON.stringify(how));
      assert.equal(p.panned(), true, JSON.stringify(how));
    }
  } finally {
    mock.timers.reset();
  }
});

test("an interrupted long press leaves the next one untouched", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const p = press(true);
    p.send("pointerdown", 100);
    mock.timers.tick(500);
    p.send("pointercancel", 100);
    p.send("pointerdown", 100);
    p.send("pointermove", 180);
    p.send("pointermove", 220);
    assert.equal(p.turned(), true);
  } finally {
    mock.timers.reset();
  }
});

test("a second finger leaves a handled long press alone until the first finger lifts", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const p = press(true);
    const second = { pointerId: 2 };
    p.send("pointerdown", 100);
    mock.timers.tick(500);
    p.send("pointerdown", 300, 100, second);
    mock.timers.tick(500);
    p.send("pointermove", 180);
    p.send("pointermove", 380, 160, second);
    p.send("pointerup", 380, 160, second);
    p.send("pointermove", 260);
    assert.deepEqual([p.turned(), p.panned(), p.log], [false, false, ["hold 1"]]);
    p.send("pointerup", 260);
    p.send("pointerdown", 100);
    p.send("pointermove", 180);
    p.send("pointermove", 220);
    assert.equal(p.turned(), true, "the next drag turns it again");
  } finally {
    mock.timers.reset();
  }
});

test("a swipe with two fingers on the view does not leave the page; other ways back do", () => {
  const g = globalThis as { window?: EventTarget; location?: unknown; history?: unknown };
  g.window ??= new EventTarget();
  const kept: unknown[][] = [];
  g.location = { href: "http://ha/plan/third" };
  g.history = { state: { root: true }, pushState: (...a: unknown[]) => kept.push(a) };
  const el = Object.assign(new EventTarget(), { clientHeight: 600, clientWidth: 800, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const controls = new OrbitControls(el as unknown as HTMLElement, new PerspectiveCamera(), { change() {}, tap() {}, doubleTap() {}, hold: () => false });
  let left = 0;
  const page = () => void left++;
  g.window.addEventListener("popstate", page);
  const touch = (type: string, touches: number, path: unknown[]) => g.window!.dispatchEvent(Object.assign(new Event(type), { touches: { length: touches }, changedTouches: { length: 1 }, composedPath: () => path }));
  mock.timers.enable({ apis: ["Date"] });
  try {
    touch("touchstart", 1, [el]);
    g.window.dispatchEvent(new Event("popstate"));
    assert.deepEqual([left, kept.length], [1, 0], "one finger: the page goes back");
    touch("touchstart", 2, [{}]);
    g.window.dispatchEvent(new Event("popstate"));
    assert.deepEqual([left, kept.length], [2, 0], "two fingers elsewhere");
    touch("touchstart", 2, [el]);
    touch("touchcancel", 1, [el]);
    g.window.dispatchEvent(new Event("popstate"));
    assert.deepEqual(kept, [[{ root: true }, "", "http://ha/plan/third"]]);
    assert.equal(left, 2, "nobody else hears of it");
    controls.dispose();
    g.window.dispatchEvent(new Event("popstate"));
    assert.equal(left, 3);
  } finally {
    mock.timers.reset();
    g.window.removeEventListener("popstate", page);
  }
});
