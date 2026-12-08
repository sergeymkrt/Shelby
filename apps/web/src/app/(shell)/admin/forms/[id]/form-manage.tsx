"use client";

import { Button } from "@shelby/ui/button";
import { useActionState, useRef, useState } from "react";
import { cloneForm, deleteForm, type FormActionState } from "../actions";
import { confirmAction } from "@/components/confirm";

const control = "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground";

function Alert({ state }: { state: FormActionState }) {
  return state ? (
    <span role="alert" className="text-sm text-ems-foreground">
      {state.message}
    </span>
  ) : null;
}

/** Копия формы (Ж3): настройки и сохранённый черновик вопросов, с новым адресом. */
export function CloneForm({
  formId,
  title,
  slug,
  department,
  departments,
}: {
  formId: number;
  title: string;
  slug: string;
  department: string;
  departments: string[];
}) {
  const [state, action, pending] = useActionState(cloneForm.bind(null, formId), null);
  return (
    <form action={action} className="grid content-start gap-4 rounded-xl border bg-card p-5">
      <div className="grid gap-1">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Копия формы</h2>
        <p className="m-0 text-sm text-muted-foreground">
          Копируются настройки и сохранённый черновик вопросов. Заявки и версии не копируются, копия появится
          неопубликованной.
        </p>
      </div>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input name="title" required maxLength={200} defaultValue={`${title} (копия)`} className={control} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Адрес</span>
          <input
            name="slug"
            required
            maxLength={63}
            pattern="[a-z0-9][a-z0-9\-]{1,62}"
            defaultValue={`${slug}-copy`.slice(0, 63)}
            className={`${control} font-mono text-sm`}
          />
        </label>
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Отдел</span>
          <select
            name="department"
            defaultValue={departments.includes(department) ? department : departments[0]}
            className={control}
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                {d || "Общая (без отдела)"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Копируем" : "Создать копию"}
        </Button>
        <Alert state={state} />
      </div>
    </form>
  );
}

/**
 * Удаление формы. Без заявок — с обычным подтверждением. С заявками — только техадминистратору и только
 * после ввода названия формы: заявки, история, файлы и уведомления удаляются навсегда.
 */
export function DeleteForm({
  formId,
  title,
  submissions,
  admin,
}: {
  formId: number;
  title: string;
  submissions: number;
  admin: boolean;
}) {
  const [state, action, pending] = useActionState(deleteForm.bind(null, formId), null);
  const [confirm, setConfirm] = useState("");
  const locked = submissions > 0 && !admin;
  const needsTitle = submissions > 0;
  const confirmed = useRef(false);

  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (needsTitle || confirmed.current) {
          confirmed.current = false;
          return;
        }
        e.preventDefault();
        const form = e.currentTarget;
        void confirmAction(`Удалить форму «${title}»? Вернуть её будет нельзя.`, {
          action: "Удалить",
          danger: true,
        }).then((ok) => {
          if (!ok) return;
          confirmed.current = true;
          form.requestSubmit();
        });
      }}
      className="grid content-start gap-4 rounded-xl border border-primary/40 bg-card p-5"
    >
      <div className="grid gap-1">
        <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Удалить форму</h2>
        <p className="m-0 text-sm text-muted-foreground">
          {submissions === 0
            ? "Заявок по форме нет: удалятся сама форма, её версии и черновики. Вернуть нельзя."
            : locked
              ? `По форме есть заявки (${submissions}): удалить её может только техадминистратор. Чтобы форма больше не принимала заявки, снимите её с подачи.`
              : `Вместе с формой навсегда удалятся заявки (${submissions}), их история, файлы и уведомления. Ссылки на заявки перестанут открываться. Отправленное в Discord останется там.`}
        </p>
      </div>
      {needsTitle && !locked ? (
        <label className="grid content-start gap-1.5">
          <span className="text-sm font-medium">Для подтверждения введите название формы: «{title}»</span>
          <input
            name="confirm"
            autoComplete="off"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={control}
          />
        </label>
      ) : null}
      {locked ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="destructive"
            disabled={pending || (needsTitle && confirm.trim() !== title.trim())}
          >
            {pending ? "Удаляем" : submissions ? "Удалить форму и заявки" : "Удалить форму"}
          </Button>
          <Alert state={state} />
        </div>
      )}
    </form>
  );
}
