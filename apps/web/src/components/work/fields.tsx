"use client";

import { type FormMediaAnswer, type FormQuestion, WORK_LIMITS } from "@shelby/core/site";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { FileField } from "@/components/forms/form-fill";
import { requestEvidenceUpload } from "@/lib/punishment-actions";

export const control =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-[15px] text-foreground placeholder:text-muted-foreground";

export interface WorkEmployee {
  discordId: string;
  name: string;
  staticId: string | null;
  departments: string[];
  /** Руководство: отчёт по брифингу не запрашивают (№111). */
  leader?: boolean;
}

/** Сотрудник из списка: поиск по имени или Static, выбранный — с крестиком. Сверка по Discord ID. */
export function EmployeePicker({
  label,
  employees,
  value,
  onChange,
}: {
  label: string;
  employees: WorkEmployee[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const [search, setSearch] = useState("");
  const chosen = employees.find((e) => e.discordId === value) ?? null;
  const q = search.trim().toLowerCase();
  const found = q
    ? employees.filter((e) => e.name.toLowerCase().includes(q) || (e.staticId ?? "").includes(q)).slice(0, 10)
    : [];
  const meta = (e: WorkEmployee) => [e.staticId, ...e.departments].filter(Boolean).join(" · ");
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {chosen ? (
        <div className="flex h-9 items-center gap-2 rounded-md border border-primary/60 bg-primary/10 px-3 text-[15px]">
          <span className="min-w-0 truncate">{chosen.name}</span>
          <span className="font-mono text-xs text-muted-foreground">{meta(chosen)}</span>
          <button
            type="button"
            aria-label="Выбрать другого"
            onClick={() => onChange(null)}
            className="ml-auto text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Имя или Static"
            aria-label={label}
            className={control}
          />
          {found.length ? (
            <ul className="absolute inset-x-0 top-10 z-10 m-0 grid max-h-72 list-none overflow-auto rounded-md border bg-popover p-1 shadow-lg">
              {found.map((e) => (
                <li key={e.discordId}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(e.discordId);
                      setSearch("");
                    }}
                    className="flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    <span>{e.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{meta(e)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : q ? (
            <p className="m-0 mt-1 text-xs text-muted-foreground">Никого не нашли.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

const PHOTO_Q = {
  id: "photos",
  title: "Фото",
  hint: "",
  required: false,
  showIf: null,
  type: "photo",
  maxFiles: WORK_LIMITS.photos,
  links: true,
  weight: null,
} satisfies FormQuestion;
const VIDEO_Q = {
  ...PHOTO_Q,
  id: "videos",
  title: "Видео",
  type: "video",
  maxFiles: WORK_LIMITS.videos,
  links: false,
} satisfies FormQuestion;

export const EMPTY_EVIDENCE: FormMediaAnswer = { files: [], links: [] };

/** Доказательства: фото со ссылками и видео отдельно (лимиты вопроса формы), на сервер — одним списком. */
export function EvidenceField({
  photos,
  videos,
  setPhotos,
  setVideos,
  onUploading,
}: {
  photos: FormMediaAnswer;
  videos: FormMediaAnswer;
  setPhotos: (fn: (v: FormMediaAnswer) => FormMediaAnswer) => void;
  setVideos: (fn: (v: FormMediaAnswer) => FormMediaAnswer) => void;
  onUploading: (delta: number) => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Доказательства: фото и ссылки</span>
        <FileField
          q={PHOTO_Q}
          value={photos}
          update={setPhotos}
          request={(file) => requestEvidenceUpload("photo", file)}
          invalid={false}
          onUploading={onUploading}
        />
      </div>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Видео (необязательно)</span>
        <FileField
          q={VIDEO_Q}
          value={videos}
          update={setVideos}
          request={(file) => requestEvidenceUpload("video", file)}
          invalid={false}
          onUploading={onUploading}
        />
      </div>
    </div>
  );
}

export const mergeEvidence = (photos: FormMediaAnswer, videos: FormMediaAnswer): FormMediaAnswer => ({
  files: [...photos.files, ...videos.files],
  links: photos.links,
});

export function Result({ result }: { result: { ok: boolean; message: string } | null }) {
  if (!result) return null;
  return (
    <p
      role={result.ok ? "status" : "alert"}
      className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
    >
      {result.message}
    </p>
  );
}
