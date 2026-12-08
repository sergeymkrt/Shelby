"use client";

import { EMS_DEPARTMENTS, hasWeekly, PREMIUM_CATEGORY_TITLE, type PremiumPlaces } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { approvePremiums, overridePremium, savePlaces, setWeeks } from "@/lib/rating-actions";
import { RichLine } from "@/components/content/rich-text";

const FIELD = "rounded-md border border-input bg-card px-3 py-2 text-[15px]";

export interface PremiumPanelData {
  weekKey: string;
  places: PremiumPlaces;
  status: "approved" | "draft";
  approvedLines: string | null;
  rows: {
    userId: string;
    category: keyof typeof PREMIUM_CATEGORY_TITLE;
    note: string;
    name: string;
    staticId: string | null;
    rank: number | null;
    weeks: number | null;
    weeksManual: boolean;
    line: string;
  }[];
  ties: { department: string; place: number; left: number; names: string[] }[];
  overrides: { userId: string; action: string; reason: string; name: string }[];
  staff: { discordId: string; name: string; staticId: string | null }[];
}

type Result = { ok: boolean; message: string } | null;

function Message({ r }: { r: Result }) {
  if (!r) return null;
  return (
    <p role="status" className={`m-0 text-sm ${r.ok ? "text-success" : "text-destructive"}`}>
      {r.message}
    </p>
  );
}

/** Премии недели (Д7): места по отделам, автосписок, ничьи, ручные исключения, утверждение и экспорт. */
export function PremiumPanel({ data }: { data: PremiumPanelData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Result>(null);
  const [places, setPlaces] = useState<Record<string, string>>(() =>
    Object.fromEntries(EMS_DEPARTMENTS.map((d) => [d, String(data.places[d] ?? "")])),
  );
  const [override, setOverride] = useState({ userId: "", action: "add", reason: "" });
  const [copied, setCopied] = useState(false);
  const approved = data.status === "approved";
  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  const lines = approved ? (data.approvedLines ?? "") : data.rows.map((r) => r.line).join("\n");

  return (
    <div className="grid gap-5">
      <Message r={result} />
      <fieldset disabled={approved || pending} className="m-0 grid gap-3 border-0 p-0">
        <legend className="mb-2 text-sm font-medium">Места на премию по отделам</legend>
        <div className="flex flex-wrap items-end gap-3">
          {/* У IN рейтинга нет: премию интерну добавляют вручную. */}
          {EMS_DEPARTMENTS.filter(hasWeekly).map((d) => (
            <label key={d} className="grid gap-1 text-sm">
              <span className="text-muted-foreground">{d}</span>
              <input
                inputMode="numeric"
                value={places[d]}
                onChange={(e) => setPlaces((p) => ({ ...p, [d]: e.target.value }))}
                className={`${FIELD} w-20`}
                aria-label={`Мест в ${d}`}
              />
            </label>
          ))}
          <Button variant="secondary" onClick={() => run(() => savePlaces(data.weekKey, places))}>
            Сохранить места
          </Button>
        </div>
      </fieldset>

      {data.ties.length ? (
        <div className="grid gap-1 rounded-lg border border-amber-300/40 bg-muted px-4 py-3 text-sm">
          <span className="font-medium">Ничья на границе мест — решите вручную:</span>
          {data.ties.map((t) => (
            <span key={`${t.department}-${t.place}`}>
              {t.department}, {t.place} место, осталось мест: {t.left} — {t.names.join(", ")}
            </span>
          ))}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border">
        <table className="phone-cards w-full border-collapse text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Сотрудник</th>
              <th className="px-3 py-2 font-medium">Почему</th>
              <th className="px-3 py-2 font-medium">Ранг</th>
              <th className="px-3 py-2 font-medium">Недель во фракции на конец недели</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length ? (
              data.rows.map((r) => (
                <tr key={r.userId} className="border-t bg-card">
                  <td className="px-3 py-2" data-phone="wide">
                    {r.name}
                    <span className="block font-mono text-xs text-muted-foreground">{r.staticId ?? "—"}</span>
                  </td>
                  <td className="px-3 py-2" data-phone="wide">
                    {PREMIUM_CATEGORY_TITLE[r.category]}
                    <span className="block text-xs text-muted-foreground">
                      <RichLine text={r.note} />
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono" data-label="Ранг">
                    {r.rank ?? "—"}
                  </td>
                  <td className="px-3 py-2" data-label="Недель" data-phone="wide">
                    <WeeksEditor
                      userId={r.userId}
                      weeks={r.weeks}
                      manual={r.weeksManual}
                      onDone={setResult}
                    />
                  </td>
                </tr>
              ))
            ) : (
              <tr className="border-t bg-card">
                <td colSpan={4} className="px-3 py-3 text-muted-foreground">
                  Список пуст: задайте места или добавьте людей вручную.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data.overrides.length ? (
        <ul className="m-0 grid list-none gap-1 p-0 text-sm">
          {data.overrides.map((o) => (
            <li key={o.userId} className="flex flex-wrap items-center gap-2">
              <span>
                {o.action === "add" ? "Добавлен вручную" : "Убран вручную"}: <b>{o.name}</b> —{" "}
                <RichLine text={o.reason} />
              </span>
              {approved ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => run(() => overridePremium(data.weekKey, { userId: o.userId }, true))}
                >
                  Снять
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {approved ? null : (
        <fieldset disabled={pending} className="m-0 grid gap-2 border-0 p-0">
          <legend className="mb-2 text-sm font-medium">Добавить или убрать вручную</legend>
          <div className="flex flex-wrap items-end gap-2">
            <select
              value={override.userId}
              onChange={(e) => setOverride((o) => ({ ...o, userId: e.target.value }))}
              className={FIELD}
              aria-label="Сотрудник"
            >
              <option value="">Сотрудник…</option>
              {data.staff.map((s) => (
                <option key={s.discordId} value={s.discordId}>
                  {s.name}
                  {s.staticId ? ` · ${s.staticId}` : ""}
                </option>
              ))}
            </select>
            <select
              value={override.action}
              onChange={(e) => setOverride((o) => ({ ...o, action: e.target.value }))}
              className={FIELD}
              aria-label="Действие"
            >
              <option value="add">Добавить</option>
              <option value="remove">Убрать</option>
            </select>
            <input
              value={override.reason}
              onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))}
              placeholder="Причина"
              maxLength={300}
              className={`${FIELD} min-w-60 flex-1`}
              aria-label="Причина"
            />
            <Button
              variant="secondary"
              onClick={() =>
                run(
                  () => overridePremium(data.weekKey, override),
                  () => setOverride({ userId: "", action: "add", reason: "" }),
                )
              }
            >
              Применить
            </Button>
          </div>
        </fieldset>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {approved ? (
            <>
              <span className="text-sm font-medium text-success">Список утверждён.</span>
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => run(() => approvePremiums(data.weekKey, false))}
              >
                Вернуть в черновик
              </Button>
            </>
          ) : (
            <Button disabled={pending} onClick={() => run(() => approvePremiums(data.weekKey, true))}>
              Утвердить список
            </Button>
          )}
        </div>
        {approved ? (
          <>
            <label className="grid gap-1 text-sm">
              <span className="text-muted-foreground">
                Строки для выплаты: Имя Фамилия;Статик;Ранг;Недели
              </span>
              <textarea
                readOnly
                value={lines}
                rows={Math.min(12, Math.max(3, lines.split("\n").length))}
                className={`${FIELD} font-mono text-sm`}
              />
            </label>
            <div>
              <Button
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard.writeText(lines);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "Скопировано" : "Скопировать всё"}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Недели во фракции: показать, задать на сегодня (дальше +1 сама) или вернуть отсчёт от входа. */
function WeeksEditor({
  userId,
  weeks,
  manual,
  onDone,
}: {
  userId: string;
  weeks: number | null;
  manual: boolean;
  onDone: (r: Result) => void;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(weeks === null ? "" : String(weeks));
  const [pending, start] = useTransition();
  const save = (v: string | null) =>
    start(async () => {
      const r = await setWeeks(userId, v);
      onDone(r);
      if (r.ok) {
        setEdit(false);
        router.refresh();
      }
    });
  if (!edit)
    return (
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-mono">{weeks ?? "—"}</span>
        {manual ? <span className="text-xs text-muted-foreground">задано вручную</span> : null}
        <Button variant="ghost" size="sm" onClick={() => setEdit(true)}>
          Изменить
        </Button>
      </span>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className={`${FIELD} w-20`}
        aria-label="Недель во фракции сейчас"
      />
      <Button size="sm" disabled={pending} onClick={() => save(value)}>
        Сохранить
      </Button>
      {manual ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => save(null)}>
          От входа на сервер
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" onClick={() => setEdit(false)}>
        Отмена
      </Button>
    </span>
  );
}
