import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { noChange } from "lit";
import { type PartInfo, PartType, type PropertyPart } from "lit/directive.js";
import { kelvinText, liveBrightness, liveKelvin, pressSlider, ReportedDirective } from "./kelvin-output.ts";

mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
const page = new EventTarget();
(globalThis as { window?: unknown }).window = page;

/** Lets time pass in small steps, so that answers and timers take turns as they do in a browser. */
async function pass(ms: number) {
  for (let t = 0; t < ms; t += 10) {
    mock.timers.tick(10);
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }
}

/** A slider whose light follows. `answer` is how long Home Assistant takes for a call, null for never. */
function control(kelvin: number, answer: number | null = 0) {
  const sent: number[] = [];
  const slider = Object.assign(new EventTarget(), { value: String(kelvin), previousElementSibling: null, nextElementSibling: null as unknown });
  const output = { value: kelvinText(kelvin), previousElementSibling: slider };
  slider.nextElementSibling = output;
  const send = (k: number) => {
    sent.push(k);
    return new Promise<void>((resolve) => {
      if (answer != null) setTimeout(resolve, answer);
    });
  };
  slider.addEventListener("pointerdown", (e) => pressSlider(e as PointerEvent));
  slider.addEventListener("input", (e) => liveKelvin(e, send));
  const parts = [slider, output].map((element) => {
    const part = { type: PartType.PROPERTY, element, name: "value" };
    return { part: part as unknown as PropertyPart, directive: new ReportedDirective(part as unknown as PartInfo), element };
  });
  return {
    sent,
    shows: () => [slider.value, output.value],
    move(to: number) {
      slider.value = String(to);
      slider.dispatchEvent(new Event("input"));
    },
    press: () => slider.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 1, isPrimary: true })),
    release(change: boolean, type = "pointerup") {
      page.dispatchEvent(Object.assign(new Event(type), { pointerId: 1 }));
      if (change) slider.dispatchEvent(new Event("change"));
    },
    report(now: number) {
      [String(now), kelvinText(now)].forEach((value, i) => {
        const result = parts[i].directive.update(parts[i].part, [value]);
        if (result !== noChange) parts[i].element.value = result as string;
      });
    },
  };
}

test("the light follows a drag with few commands and gets the last value", async () => {
  const c = control(2700);
  c.press();
  for (let k = 2750; k <= 4700; k += 50) {
    c.move(k);
    await pass(25);
  }
  c.release(true);
  await pass(2000);
  assert.equal(c.sent[0], 2750, "the first step goes out at once");
  assert.equal(c.sent.at(-1), 4700);
  // a drag of one second
  assert.ok(c.sent.length >= 3 && c.sent.length <= 6, String(c.sent));
});

test("a drag that ends where it began sends that value, though the browser reports no change", async () => {
  for (const type of ["pointerup", "pointercancel"]) {
    const c = control(2700);
    c.report(2700);
    c.press();
    c.move(4000);
    await pass(500);
    c.report(4000);
    c.move(2700);
    c.release(false, type);
    await pass(600);
    assert.deepEqual(c.sent, [4000, 2700]);
    assert.deepEqual(c.shows(), ["2700", "2700 K"], "it does not jump to the value on the way");
  }
});

test("a slow bulb gets one command at a time, and the last value even without an answer", async () => {
  const slow = control(2700, 700);
  slow.press();
  slow.move(3000);
  await pass(400);
  slow.move(3500);
  await pass(200);
  assert.deepEqual(slow.sent, [3000]);
  slow.move(4000);
  slow.release(true);
  await pass(300);
  assert.deepEqual(slow.sent, [3000, 4000]);

  const silent = control(2700, null);
  silent.press();
  silent.move(3000);
  silent.move(5000);
  silent.release(true);
  await pass(1200);
  assert.deepEqual(silent.sent, [3000, 5000]);
});

test("a report on the way does not pull the slider back; what the light reports in the end is shown", async () => {
  const c = control(2700);
  c.press();
  c.move(3000);
  await pass(400);
  c.move(6500);
  c.release(true);
  c.report(3000);
  assert.deepEqual(c.shows(), ["6500", "6500 K"]);
  await pass(400);
  c.report(6493);
  await pass(1500);
  assert.deepEqual(c.shows(), ["6493", "6493 K"]);
});

test("a later move to the same value is sent again: the light may have changed elsewhere", async () => {
  const c = control(2700);
  for (let i = 0; i < 2; i++) {
    c.press();
    c.move(4000);
    c.release(true);
    await pass(2000);
    c.report(2700);
  }
  assert.deepEqual(c.sent, [4000, 4000]);
});

test("a call that fails does not stop the values after it", async () => {
  const sent: number[] = [];
  const slider = Object.assign(new EventTarget(), { value: "3000", nextElementSibling: { value: "" } });
  slider.addEventListener("input", (e) => liveKelvin(e, (k) => (sent.push(k), Promise.reject(new Error("offline")))));
  slider.dispatchEvent(new Event("input"));
  slider.value = "3500";
  slider.dispatchEvent(new Event("input"));
  slider.dispatchEvent(new Event("change"));
  await pass(1500);
  assert.deepEqual(sent, [3000, 3500]);
});

test("the brightness follows its slider too; a report on the way does not pull it back", async () => {
  const sent: number[] = [];
  const slider = Object.assign(new EventTarget(), { value: "20", previousElementSibling: null, nextElementSibling: null });
  slider.addEventListener("pointerdown", (e) => pressSlider(e as PointerEvent));
  slider.addEventListener("input", (e) => liveBrightness(e, (pct) => (sent.push(pct), Promise.resolve())));
  const part = { type: PartType.PROPERTY, element: slider, name: "value" };
  const directive = new ReportedDirective(part as unknown as PartInfo);
  const report = (pct: number) => {
    const result = directive.update(part as unknown as PropertyPart, [String(pct)]);
    if (result !== noChange) slider.value = result as string;
  };
  slider.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerId: 1, isPrimary: true }));
  for (let pct = 21; pct <= 80; pct++) {
    slider.value = String(pct);
    slider.dispatchEvent(new Event("input"));
    await pass(20);
  }
  report(50);
  assert.equal(slider.value, "80");
  page.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 1 }));
  slider.dispatchEvent(new Event("change"));
  await pass(400);
  report(80);
  await pass(1500);
  assert.equal(sent[0], 21);
  assert.equal(sent.at(-1), 80);
  assert.ok(sent.length <= 6, String(sent));
  report(35);
  assert.equal(slider.value, "35", "once the move is over, a change from elsewhere is shown");
});
