// The sliders of a light in the room panel and the quick menu: the light follows them, the number beside the colour temperature too,
// and what they show while Home Assistant catches up.

import { noChange } from "lit";
import { Directive, directive, type ElementPart, type PartInfo, PartType, type PropertyPart } from "lit/directive.js";
import { setCommittedValue } from "lit/directive-helpers.js";

/** What a light reports as its colour temperature; empty while it shows a colour. */
export const kelvinText = (kelvin: unknown): string => (typeof kelvin === "number" ? `${Math.round(kelvin)} K` : "");

/** Sliders a finger, the mouse or a key moves right now. */
const moving = new WeakSet<EventTarget>();
/** The finger or mouse that presses a slider. */
const pressed = new WeakMap<EventTarget, number>();
/** What Home Assistant reported last, for a slider and for its number. */
const latest = new WeakMap<EventTarget, string>();
/** Moves that are over, waiting for the slider's change. */
const settling = new WeakMap<EventTarget, ReturnType<typeof setTimeout>>();
/** The browser sends the change right after the release, or never: the slider stands where it stood before. */
const CHANGE_AFTER_RELEASE_MS = 100;

/** Lights that change along with their slider: what the slider wants and what was sent. */
interface Live {
  send: (value: number) => unknown;
  wanted: number;
  sent?: number;
  sentAt: number;
  busy: boolean;
  /** The move is over: the value wanted now is the last one. */
  final: boolean;
  timer?: ReturnType<typeof setTimeout>;
}
const live = new WeakMap<EventTarget, Live>();
/** Zigbee and Wi-Fi bulbs fall behind with more commands than this. */
const SEND_EVERY_MS = 300;
/** A bulb that does not answer holds back the next value for this long at most. */
const ANSWER_MS = 1000;
/** After the last value the light gets this long to report it, so the slider does not jump back to a value on the way. */
const REPORT_MS = 1000;

/** Sends the newest value when the last one is done and old enough; values in between are left out. */
function pump(slider: EventTarget, l: Live): void {
  clearTimeout(l.timer);
  if (l.busy) return;
  const again = (ms: number) => (l.timer = setTimeout(() => pump(slider, l), ms));
  const since = Date.now() - l.sentAt;
  if (l.wanted === l.sent) {
    if (!l.final) return;
    if (since < REPORT_MS) return void again(REPORT_MS - since);
    live.delete(slider);
    // pressed again meanwhile: that move ends on its own
    if (!pressed.has(slider)) showLatest(slider);
    return;
  }
  if (since < SEND_EVERY_MS) return void again(SEND_EVERY_MS - since);
  const value = l.wanted;
  l.sent = value;
  l.sentAt = Date.now();
  l.busy = true;
  let waiting = true;
  const done = () => {
    if (!waiting) return;
    waiting = false;
    clearTimeout(limit);
    l.busy = false;
    pump(slider, l);
  };
  const limit = setTimeout(done, ANSWER_MS);
  // Home Assistant itself shows a failed call
  Promise.resolve(l.send(value)).then(done, done);
}

/** Sends where the slider stands, with few enough commands for the bulb to keep up. */
function follow(slider: HTMLInputElement, send: (value: number) => unknown): void {
  let l = live.get(slider);
  if (!l) live.set(slider, (l = { send, wanted: 0, sentAt: Number.NEGATIVE_INFINITY, busy: false, final: false }));
  l.send = send;
  l.wanted = Number(slider.value);
  l.final = false;
  pump(slider, l);
}

/** While the slider of the colour temperature moves, its number and the light follow. */
export function liveKelvin(e: Event, send: (kelvin: number) => unknown): void {
  showKelvin(e);
  follow(e.currentTarget as HTMLInputElement, send);
}

/** While the slider of the brightness moves, the light follows. */
export function liveBrightness(e: Event, send: (percent: number) => unknown): void {
  const slider = e.currentTarget as HTMLInputElement;
  startMove(slider);
  follow(slider, send);
}

/** The move is over: where the slider stands now is what the light gets last. False when the light did not follow the slider. */
function finishLive(slider: EventTarget): boolean {
  const l = live.get(slider);
  if (!l) return false;
  l.wanted = Number((slider as HTMLInputElement).value);
  l.final = true;
  pump(slider, l);
  return true;
}

/** Slider and number show what the light reported last. */
function showLatest(slider: EventTarget): void {
  moving.delete(slider);
  for (const el of [slider, (slider as HTMLInputElement).nextElementSibling] as (HTMLInputElement | HTMLOutputElement | null)[]) {
    const value = el && latest.get(el);
    if (el && value != null) el.value = value;
  }
}

/** The move is over. Without a change both show what the light reported meanwhile; a light that followed first gets the last value. */
function settle(slider: EventTarget): void {
  clearTimeout(settling.get(slider));
  if (!moving.has(slider)) return;
  settling.set(
    slider,
    setTimeout(() => {
      if (!finishLive(slider)) showLatest(slider);
    }, CHANGE_AFTER_RELEASE_MS),
  );
}

/** The slider is pressed: only the release of this pointer ends the move, wherever it happens. Other fingers and keys do not. */
export function pressSlider(e: PointerEvent): void {
  if (!e.isPrimary) return;
  const slider = e.currentTarget as HTMLInputElement;
  const { pointerId } = e;
  clearTimeout(settling.get(slider));
  pressed.set(slider, pointerId);
  const release = (up: Event) => {
    if ((up as PointerEvent).pointerId !== pointerId) return;
    for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, release, true);
    if (pressed.get(slider) !== pointerId) return;
    pressed.delete(slider);
    settle(slider);
  };
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, release, true);
}

/** The slider's own events (`change` does not leave the shadow root). While a pointer holds the slider none of them ends the move: a key can change it too. */
const ended = (e: Event) => {
  const slider = e.currentTarget!;
  if (pressed.has(slider)) return;
  if (e.type !== "change") return settle(slider);
  clearTimeout(settling.get(slider));
  if (!finishLive(slider)) moving.delete(slider);
};

/** From here on reports do not pull the slider away, until the move is over. */
function startMove(slider: EventTarget): void {
  clearTimeout(settling.get(slider));
  moving.add(slider);
  // the same listener again is no second one
  for (const type of ["change", "keyup", "blur"]) slider.addEventListener(type, ended);
}

/** While the slider moves, the <output> right after it follows. */
export function showKelvin(e: Event): void {
  const slider = e.currentTarget as HTMLInputElement;
  // through `value`, as the template sets it: text put inside would remove lit's own markers
  (slider.nextElementSibling as HTMLOutputElement).value = kelvinText(Number(slider.value));
  startMove(slider);
}

/**
 * The reported value for the slider and its <output>. Moving the slider changes the page behind lit's back, so the value is compared
 * with what the page shows: a light that stays at 2700 K takes both back to 2700 K. Not while the slider moves, it would jump away.
 */
export class ReportedDirective extends Directive {
  constructor(info: PartInfo) {
    super(info);
    if (info.type !== PartType.PROPERTY) throw new Error("reported() sets a property");
  }
  render(value: string): unknown {
    return value;
  }
  override update(part: PropertyPart | ElementPart, [value]: [string]): unknown {
    const el = part.element as HTMLInputElement | HTMLOutputElement;
    latest.set(el, value);
    if (moving.has(el) || (el.previousElementSibling && moving.has(el.previousElementSibling)) || el.value === value) return noChange;
    // forget what was set last: the page shows something else by now
    setCommittedValue(part as PropertyPart);
    return value;
  }
}
export const reported = directive(ReportedDirective);
