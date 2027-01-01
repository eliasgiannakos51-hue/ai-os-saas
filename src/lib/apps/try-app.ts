import { fitting } from "@/lib/apps/app-data";
import type { AppDefinition } from "@/lib/apps/app-plan";

/**
 * THE APP TRIED BEFORE ANYBODY USES IT («Tested 14 buttons, 3 forms»,
 * docs/design/approved/09-Apps.png). A hand that works on the real thing: the app drawn out
 * of sight (components/app-builder/app-trial.tsx), on rows that live in the page's memory,
 * with every screen opened, every choice pressed, every form sent empty (and it must refuse,
 * when something in it is required) and then filled and sent, every list read and one line of
 * it taken away. What it says it pressed, it pressed.
 */
export type AppVerdict = { ok: boolean; buttons: number; forms: number; /** The screen where it stopped. */ trouble: string | null };

const STEP_MS = 8, PATIENCE = 150;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function until(true_: () => boolean): Promise<boolean> {
  for (let i = 0; i < PATIENCE; i++) {
    if (true_()) return true;
    await pause(STEP_MS);
  }
  return true_();
}

/** As if it had been typed: the field's own setter, then the event the page listens to. */
function write(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
  own?.set?.call(el, value);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}

export async function tryApp(root: HTMLElement, definition: AppDefinition, day: string, stopped: () => boolean = () => false): Promise<AppVerdict> {
  let buttons = 0, forms = 0;
  const all = <T extends HTMLElement>(part: string) => [...root.querySelectorAll<T>(`[data-app="${part}"]`)];
  const one = <T extends HTMLElement>(part: string) => root.querySelector<T>(`[data-app="${part}"]`);
  const press = (el: HTMLElement) => { buttons++; el.click(); };
  const sent = new Map<string, number>();

  async function form(collectionKey: string): Promise<boolean> {
    const collection = definition.collections.find((c) => c.key === collectionKey);
    const go = one("send");
    if (!collection || !go) return false;
    if (collection.fields.some((f) => f.required)) {
      go.click();
      if (!(await until(() => Boolean(one("wrong"))))) return false;
    }
    for (const field of collection.fields) {
      const box = root.querySelector<HTMLElement>(`[data-app-field="${field.key}"]`);
      if (!box) return false;
      const choices = [...box.querySelectorAll<HTMLElement>('[data-app="choice"]')];
      for (const choice of choices) {
        press(choice);
        if (!(await until(() => choice.getAttribute("aria-checked") === "true"))) return false;
      }
      const el = box.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
      if (choices.length > 0 || !el) continue;
      const value = fitting(field, day);
      if (typeof value === "boolean") { if (!(el as HTMLInputElement).checked) press(el); if (!(await until(() => (el as HTMLInputElement).checked))) return false; }
      else { write(el, value); if (!(await until(() => el.value === value))) return false; }
    }
    press(go);
    if (!(await until(() => Boolean(one("done"))))) return false;
    forms++;
    sent.set(collectionKey, (sent.get(collectionKey) ?? 0) + 1);
    const again = one("again");
    if (again) { press(again); if (!(await until(() => Boolean(one("send"))))) return false; }
    return true;
  }
  async function list(collectionKey: string): Promise<boolean> {
    const expected = sent.get(collectionKey) ?? 0;
    if (!(await until(() => Boolean(one("list")) && all("row").length === expected))) return false;
    const remove = one("remove");
    if (!remove) return expected === 0;
    // Two presses: the first only asks.
    press(remove);
    await pause(STEP_MS);
    if (all("row").length !== expected) return false;
    one("remove")?.click();
    if (!(await until(() => all("row").length === expected - 1))) return false;
    sent.set(collectionKey, expected - 1);
    return true;
  }

  // The forms first, so the lists have something to show.
  const order = [...definition.screens].sort((a, b) => Number(a.kind === "list") - Number(b.kind === "list"));
  for (const screen of order) {
    if (stopped()) return { ok: false, buttons, forms, trouble: null };
    const tab = root.querySelector<HTMLElement>(`[data-app-tab="${screen.key}"]`);
    if (tab) press(tab);
    else if (definition.screens.length > 1) return { ok: false, buttons, forms, trouble: screen.label };
    const there = await until(() => root.querySelector(`[data-app-screen="${screen.key}"]`) !== null);
    if (!there || !(screen.kind === "form" ? await form(screen.collection) : await list(screen.collection))) return { ok: false, buttons, forms, trouble: screen.label };
  }
  return { ok: true, buttons, forms, trouble: null };
}
