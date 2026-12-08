"use client";

import { type FormMediaAnswer, type FormQuestion, RATING_LIMITS } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileField } from "@/components/forms/form-fill";
import { chooseHonor, requestHonorUpload } from "@/lib/rating-actions";

const FIELD = "rounded-md border border-input bg-card px-3 py-2 text-[15px]";
const PHOTO_Q = {
  id: "photo",
  title: "Фото (необязательно — иначе аватар Discord)",
  hint: "",
  required: false,
  showIf: null,
  type: "photo",
  maxFiles: 1,
  links: false,
  weight: null,
} satisfies FormQuestion;

/** В6: куратор выбирает победителя недели своего отдела из рейтинга — фото и описание. */
export function HonorForm({
  weekKey,
  department,
  candidates,
  current,
}: {
  weekKey: string;
  department: string;
  candidates: { userId: string; name: string; place: number | null }[];
  current: { userId: string; description: string; photo: string | null } | null;
}) {
  const router = useRouter();
  const [userId, setUserId] = useState(current?.userId ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [photo, setPhoto] = useState<FormMediaAnswer>({
    files: current?.photo ? [current.photo] : [],
    links: [],
  });
  const [uploading, setUploading] = useState(0);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  if (!candidates.length)
    return (
      <p className="m-0 text-sm text-muted-foreground">
        {department === "IN"
          ? "В отделе нет сотрудников — выбрать некого."
          : "В рейтинге недели нет сотрудников с принятым недельником — выбрать некого."}
      </p>
    );
  return (
    <div className="grid max-w-xl gap-3">
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">Сотрудник</span>
        <select value={userId} onChange={(e) => setUserId(e.target.value)} className={FIELD}>
          <option value="">Выберите…</option>
          {candidates.map((c) => (
            <option key={c.userId} value={c.userId}>
              {c.place === null ? c.name : `${c.place} место — ${c.name}`}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">За что</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={RATING_LIMITS.honorDescription}
          rows={3}
          className={`${FIELD} resize-y`}
        />
      </label>
      <FileField
        q={PHOTO_Q}
        value={photo}
        update={(fn) => setPhoto((v) => fn(v))}
        request={(file) => requestHonorUpload("photo", file)}
        invalid={false}
        onUploading={(d) => setUploading((n) => n + d)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={pending || uploading > 0}
          onClick={() =>
            start(async () => {
              const r = await chooseHonor(weekKey, {
                department,
                userId,
                description,
                photo: photo.files[0] ?? null,
              });
              setResult(r);
              if (r.ok) router.refresh();
            })
          }
        >
          {current ? "Заменить" : "Выбрать"}
        </Button>
        {result ? (
          <span role="status" className={`text-sm ${result.ok ? "text-success" : "text-destructive"}`}>
            {result.message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
