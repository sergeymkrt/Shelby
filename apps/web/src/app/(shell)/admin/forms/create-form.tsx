"use client";

import { Button } from "@shelby/ui/button";
import { useActionState } from "react";
import {
  type CreateState,
  createForm,
  createPromotionForms,
  createQualificationForms,
  createStaffForms,
  createWeeklyForms,
  type PresetState,
} from "./actions";

const control = "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground";

/** «+ Создать» (Ж3): название, адрес и отдел; остальное — в редакторе формы. */
export function CreateForm({ departments }: { departments: string[] }) {
  const [state, action, pending] = useActionState<CreateState, FormData>(createForm, null);
  return (
    <form action={action} className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-3">
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input
          name="title"
          required
          maxLength={200}
          placeholder="Отчёт на повышение PM"
          className={control}
        />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Адрес</span>
        <input
          name="slug"
          required
          maxLength={63}
          pattern="[a-z0-9][a-z0-9\-]{1,62}"
          placeholder="pm-promotion"
          className={`${control} font-mono text-sm`}
        />
        <span className="text-xs text-muted-foreground">Латиница, цифры, дефис: /ems/forms/адрес</span>
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Отдел</span>
        <select name="department" defaultValue={departments[0]} className={control}>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d || "Общая (без отдела)"}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Создаём" : "Создать форму"}
        </Button>
        {state ? (
          <span role="alert" className="text-sm text-ems-foreground">
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Стандартные формы повышения и недельники (Приложение А ТЗ): сразу опубликованы, дальше правятся как обычные.
 * Показывается, пока хоть одной из них нет среди форм, которые человек вправе править.
 */
export function PromotionPresets({
  missing,
  kind,
}: {
  missing: string[];
  kind: "promotion" | "weekly" | "qualification" | "staff";
}) {
  const [state, action, pending] = useActionState<PresetState, FormData>(
    kind === "promotion"
      ? createPromotionForms
      : kind === "weekly"
        ? createWeeklyForms
        : kind === "qualification"
          ? createQualificationForms
          : createStaffForms,
    null,
  );
  return (
    <form
      action={action}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed bg-card p-5"
    >
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="font-display text-[17px] font-semibold tracking-[-0.015em]">
          {kind === "promotion"
            ? "Стандартные формы повышения"
            : kind === "weekly"
              ? "Стандартные недельники"
              : kind === "qualification"
                ? "Формы квалификации «Терапевт»"
                : "Кадровые формы"}
        </span>
        <span className="text-sm text-muted-foreground">
          Ещё нет: {missing.join(", ")}. Вопросы — из каталога форм ТЗ;{" "}
          {kind === "promotion"
            ? "ранг подставит сайт"
            : kind === "weekly"
              ? "нормативы — позже"
              : kind === "qualification"
                ? "рассматривает куратор PSID"
                : "кто рассматривает — по виду заявления, отдел и ранг подставит сайт"}
          .
        </span>
        {state ? (
          <span role="status" className={state.ok ? "text-sm text-foreground" : "text-sm text-destructive"}>
            {state.message}
          </span>
        ) : null}
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        Создать стандартные формы
      </Button>
    </form>
  );
}
