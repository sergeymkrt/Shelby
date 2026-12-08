"use client";

import {
  ASSIGNABLE_STANDINGS,
  EMS_DEPARTMENTS,
  MEMBER_NOTE_MAX,
  MEMBER_STANDING_TITLE,
  type MemberStanding,
} from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { confirmAction } from "@/components/confirm";
import { control } from "@/components/work/fields";
import { type MemberResult, saveMember } from "@/lib/member-actions";

/** На что назначают; HighStaff — только если он у человека уже есть без должности (№101). */
const standingsFor = (now: MemberStanding) =>
  now === "high_staff" ? [...ASSIGNABLE_STANDINGS, now] : ASSIGNABLE_STANDINGS;

interface Place {
  department: string | null;
  standing: MemberStanding;
  rank: number | null;
}

/** Отдел, должность и ранг прямо в карточке (№91): роли Discord меняет бот. */
export function MemberEditForm({ userId, name, place }: { userId: string; name: string; place: Place }) {
  const router = useRouter();
  const [department, setDepartment] = useState(place.department ?? "");
  const [standing, setStanding] = useState<MemberStanding>(place.standing);
  const [rank, setRank] = useState(place.rank === null ? "" : String(place.rank));
  const [note, setNote] = useState("");
  const [result, setResult] = useState<MemberResult | null>(null);
  const [pending, start] = useTransition();
  const roles = department !== (place.department ?? "") || standing !== place.standing;

  async function save() {
    if (
      roles &&
      !(await confirmAction(
        `Сменить место сотрудника ${name}? Бот сразу поменяет роли и ник на сервере EMS.`,
        {
          action: "Сменить",
        },
      ))
    )
      return;
    start(async () => {
      const r = await saveMember(userId, { department, standing, rank, note }, place);
      setResult(r);
      if (r.ok) {
        setNote("");
        router.refresh();
      }
    });
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1.5 text-sm font-medium">
          Отдел
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={control}>
            <option value="">Без отдела</option>
            {EMS_DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Должность
          <select
            value={standing}
            onChange={(e) => setStanding(e.target.value as MemberStanding)}
            className={control}
          >
            {standingsFor(place.standing).map((s) => (
              <option key={s} value={s}>
                {MEMBER_STANDING_TITLE[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Ранг
          <select value={rank} onChange={(e) => setRank(e.target.value)} className={control}>
            {place.rank === null ? <option value="">Не выдан</option> : null}
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">
        Заметка
        <input
          value={note}
          maxLength={MEMBER_NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Необязательно: её увидит сотрудник"
          className={control}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={pending} onClick={() => void save()}>
          Сохранить
        </Button>
        {result ? (
          <span role="status" className={result.ok ? "text-sm" : "text-sm text-destructive"}>
            {result.message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
