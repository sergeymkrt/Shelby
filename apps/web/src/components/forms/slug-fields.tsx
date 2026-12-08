"use client";

import { formSlug } from "@shelby/core/site";
import { useState } from "react";

const control = "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground";

/**
 * Название, адрес и отдел новой формы. Адрес составляется сам из отдела и названия (№75), пока его не
 * поправят руками; занятый сайт дополнит номером.
 */
export function SlugFields({
  initialTitle = "",
  initialDepartment,
  departments,
}: {
  initialTitle?: string;
  initialDepartment: string;
  departments: string[];
}) {
  const [title, setTitle] = useState(initialTitle);
  const [department, setDepartment] = useState(initialDepartment);
  const [manual, setManual] = useState<string | null>(null);
  return (
    <>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Название</span>
        <input
          name="title"
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Отчёт на повышение"
          className={control}
        />
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Отдел</span>
        <select
          name="department"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className={control}
        >
          {departments.map((d) => (
            <option key={d} value={d}>
              {d || "Общая (без отдела)"}
            </option>
          ))}
        </select>
      </label>
      <label className="grid content-start gap-1.5">
        <span className="text-sm font-medium">Адрес</span>
        <input
          name="slug"
          required
          maxLength={63}
          pattern="[a-z0-9][a-z0-9\-]{1,62}"
          value={manual ?? formSlug(title, department)}
          onChange={(e) => setManual(e.target.value || null)}
          className={`${control} font-mono text-sm`}
        />
        <input type="hidden" name="auto" value={manual === null ? "1" : ""} />
        <span className="text-xs text-muted-foreground">
          Составляется сам из отдела и названия, можно поправить
        </span>
      </label>
    </>
  );
}
