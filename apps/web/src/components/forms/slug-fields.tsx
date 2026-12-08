"use client";

import { formSlug } from "@shelby/core/site";
import { useState } from "react";

const control = "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground";

/**
 * Название и отдел новой формы. Адрес составляется сам из отдела и названия (№75), поля для него нет (№98);
 * занятый сайт дополнит номером.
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
      <input type="hidden" name="slug" value={formSlug(title, department)} />
      <input type="hidden" name="auto" value="1" />
    </>
  );
}
