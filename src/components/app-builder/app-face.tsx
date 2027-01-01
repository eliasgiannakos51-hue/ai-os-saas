"use client";

import { useCallback, useEffect, useId, useState, type CSSProperties, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ClipboardList, PencilLine, Plus, Trash2 } from "lucide-react";
import type { AppData, AppRow } from "@/lib/apps/app-data";
import { APP_LOOKS, type AppLook } from "@/lib/apps/app-look";
import type { AppCollection, AppField, AppScreen } from "@/lib/apps/app-plan";
import { recordCells } from "@/lib/apps/app-records";

/** Up to here the choices are seen all at once; past it they open as a list. */
const SHOWN_CHOICES = 8, SHORT_CHOICE = 7;

/**
 * THE APP ITSELF, as its people see it, in its own colours (docs/design/approved/09-Apps.png):
 * inside the phone of the builder, on its own page, and at its public address. Every control
 * is ours, chosen by the field's declared type; nothing a model wrote is executed.
 * `data-app` names the parts for the hand that tries it (lib/apps/try-app.ts).
 */
export function AppFace({ title, screens, collections, look = "plain", data, screenKey, onScreen, onSaved }: {
  title: string;
  screens: readonly AppScreen[];
  collections: readonly AppCollection[];
  look?: AppLook;
  data: AppData;
  screenKey: string | null;
  onScreen: (key: string) => void;
  onSaved?: () => void;
}) {
  const t = useTranslations("dashboard.appBuilder.run");
  const c = APP_LOOKS[look];
  const screen = screens.find((s) => s.key === screenKey) ?? screens[0] ?? null;
  const collection = screen ? collections.find((x) => x.key === screen.collection) ?? null : null;
  const colours = { "--app-paper": c.paper, "--app-card": c.card, "--app-ink": c.ink, "--app-soft": c.soft, "--app-line": c.line, "--app-accent": c.accent, "--app-on": c.onAccent, colorScheme: look === "night" ? "dark" : "light" } as CSSProperties;
  return (
    <div className="app-face" style={colours} data-look={look} data-testid="app-face">
      <div className="app-face-body" {...(screen ? { "data-app-screen": screen.key } : {})}>
        <p dir="auto" className="app-face-name">{title}</p>
        {screen && collection ? (
          <>
            <h2 dir="auto" className="app-face-title">{screen.label}</h2>
            {screen.kind === "form" ? <FaceForm key={screen.key} collection={collection} data={data} onSaved={onSaved} /> : <FaceList key={screen.key} collection={collection} data={data} onChanged={onSaved} />}
          </>
        ) : <p className="app-face-soft">{t("noScreens")}</p>}
      </div>
      {screens.length > 1 && (
        <nav className="app-face-tabs" aria-label={t("screens")}>
          {screens.map((s) => (
            <button key={s.key} type="button" onClick={() => onScreen(s.key)} aria-current={s.key === screen?.key ? "page" : undefined} data-app-tab={s.key} className="app-face-tab">
              {s.kind === "form" ? <PencilLine className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <span dir="auto" className="w-full truncate">{s.label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

const INPUT: Partial<Record<AppField["type"], string>> = { number: "number", date: "date", time: "time", email: "email", phone: "tel" };

function FaceForm({ collection, data, onSaved }: { collection: AppCollection; data: AppData; onSaved?: () => void }) {
  const t = useTranslations("dashboard.appBuilder.run"), ts = useTranslations("dashboard.appBuilder.stage"), base = useId();
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [wrong, setWrong] = useState<{ field: string; reason: string } | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  // Never seen by a person; a script that fills every input fills it too (api/app/[slug]/records).
  const [trap, setTrap] = useState("");

  async function send(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setTrouble(null);
    const saved = await data.add(collection, values, trap);
    setSaving(false);
    if (!saved.ok) {
      setWrong(saved.field ? { field: saved.field, reason: saved.reason } : null);
      if (saved.field) document.getElementById(`${base}${saved.field}`)?.focus();
      else setTrouble(saved.reason === "full" ? t("full", { limit: saved.limit ?? 0 }) : t("notSaved"));
      return;
    }
    setWrong(null);
    setValues({});
    setDone(true);
    onSaved?.();
  }
  if (done) return (
    <div role="status" data-app="done" className="app-face-done">
      <span className="app-face-tick"><Check className="h-6 w-6" aria-hidden="true" /></span>
      <p className="text-[17px] font-semibold">{ts("sent")}</p>
      <button type="button" data-app="again" onClick={() => setDone(false)} className="app-face-quiet"><Plus className="h-4 w-4" aria-hidden="true" />{ts("another")}</button>
    </div>
  );

  function control(f: AppField, id: string, bad: boolean) {
    const value = values[f.key], set = (v: string | boolean) => { setValues({ ...values, [f.key]: v }); if (wrong?.field === f.key) setWrong(null); };
    const same = { id, "aria-invalid": bad, "aria-describedby": bad ? `${id}-wrong` : undefined, value: String(value ?? ""), className: "app-face-input" };
    const options = f.options ?? [];
    if (f.type === "choice" && options.length <= SHOWN_CHOICES) {
      const short = options.length <= 4 && options.every((o) => [...o].length <= SHORT_CHOICE);
      return (
        <div id={id} tabIndex={-1} role="radiogroup" aria-labelledby={`${id}-label`} className={short ? "app-face-pills" : "app-face-choices"}>
          {options.map((o) => <button key={o} type="button" role="radio" aria-checked={value === o} data-app="choice" onClick={() => set(o)} className={short ? "app-face-pill" : "app-face-choice"}>{!short && <span className="app-face-dot" aria-hidden="true" />}<span dir="auto" className="min-w-0">{o}</span></button>)}
        </div>
      );
    }
    if (f.type === "choice") return <select {...same} onChange={(e) => set(e.target.value)}><option value="">{ts("choose")}</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    if (f.type === "longText") return <textarea {...same} rows={3} dir="auto" onChange={(e) => set(e.target.value)} />;
    return <input {...same} type={INPUT[f.type] ?? "text"} {...(f.type === "number" ? { inputMode: "decimal" as const, step: "any" } : {})} {...(INPUT[f.type] ? {} : { dir: "auto" as const })} onChange={(e) => set(e.target.value)} />;
  }
  return (
    <form onSubmit={(e) => void send(e)} noValidate className="app-face-form">
      <input type="text" name="ionexa-trap" value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0" />
      {collection.fields.map((f) => {
        const id = `${base}${f.key}`, bad = wrong?.field === f.key;
        const label = <>{f.label}{f.required && <span aria-hidden="true"> *</span>}{f.required && <span className="sr-only"> ({t("required")})</span>}</>;
        return (
          <div key={f.key} data-app-field={f.key}>
            {f.type === "checkbox"
              ? <label htmlFor={id} className="app-face-check"><input id={id} type="checkbox" checked={values[f.key] === true} aria-invalid={bad} onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })} /><span dir="auto">{label}</span></label>
              : <>
                  {f.type === "choice" && (f.options ?? []).length <= SHOWN_CHOICES ? <p id={`${id}-label`} dir="auto" className="app-face-label">{label}</p> : <label htmlFor={id} dir="auto" className="app-face-label">{label}</label>}
                  {control(f, id, bad)}
                </>}
            {bad && <p id={`${id}-wrong`} data-app="wrong" className="app-face-wrong">{wrong?.reason === "required" ? t("required") : t("invalid")}</p>}
          </div>
        );
      })}
      {trouble && <p role="alert" className="app-face-wrong">{trouble}</p>}
      <button type="submit" data-app="send" disabled={saving} className="app-face-send">{saving ? t("saving") : ts("send")}</button>
    </form>
  );
}

function FaceList({ collection, data, onChanged }: { collection: AppCollection; data: AppData; onChanged?: () => void }) {
  const t = useTranslations("dashboard.appBuilder.run"), locale = useLocale();
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const load = useCallback(async () => {
    const list = await data.list(collection);
    setFailed(list === null);
    setRows(list ?? []);
  }, [data, collection]);
  useEffect(() => { void load(); }, [load]);

  async function remove(id: string) {
    if (asked !== id) { setAsked(id); return; }
    setAsked(null);
    if (!(await data.remove(collection, id))) { setFailed(true); return; }
    setRows((all) => (all ?? []).filter((r) => r.id !== id));
    onChanged?.();
  }
  if (rows === null) return <p role="status" className="app-face-soft">{t("loading")}</p>;
  return (
    <div data-app="list" className="app-face-form">
      <p className="app-face-soft">{failed ? t("notLoaded") : rows.length === 0 ? t("empty") : t("count", { count: rows.length })}</p>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => {
          const [first, ...rest] = recordCells(collection, r.data).map((cell, i) => ({ label: collection.fields[i].label, cell: shown(collection.fields[i], cell, locale) })).filter((x) => x.cell);
          return (
            <li key={r.id} data-app="row" className="app-face-row">
              <div className="min-w-0 flex-1">
                <p dir="auto" className="break-words text-[15px] font-semibold">{first?.cell}</p>
                <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13px]">{rest.map((x) => <div key={x.label} className="contents"><dt dir="auto" className="app-face-soft">{x.label}</dt><dd dir="auto" className="break-words">{x.cell}</dd></div>)}</dl>
              </div>
              <button type="button" data-app="remove" onClick={() => void remove(r.id)} aria-label={asked === r.id ? t("confirmDelete") : t("delete")} title={t("delete")} className="app-face-remove">{asked === r.id ? <span className="text-[12px] font-medium">{t("confirmDelete")}</span> : <Trash2 className="h-4 w-4" aria-hidden="true" />}</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A stored day as the reader says it; everything else as it was written. */
export function shown(field: AppField, cell: string, locale: string): string {
  const m = field.type === "date" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(cell) : null;
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }) : cell;
}
