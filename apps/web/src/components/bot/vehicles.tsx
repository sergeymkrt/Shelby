"use client";

import { Button } from "@shelby/ui/button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FamilyRoleOption } from "@/components/family/settings-form";
import { saveVehicle, saveVehicleRoles, setVehicleState, type VehicleResult } from "@/lib/transport-actions";

export interface VehicleItem {
  id: number;
  name: string;
  kind: string;
  plate: string;
  status: string;
  booked: boolean;
  roleIds: string[];
}

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

function VehicleForm({
  initial,
  onSave,
  pending,
  submit,
}: {
  initial: { name: string; kind: string; plate: string };
  onSave: (v: { name: string; kind: string; plate: string }) => void;
  pending: boolean;
  submit: string;
}) {
  const [v, setV] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
      className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end"
    >
      <label className="grid gap-1 text-sm">
        Название
        <input
          value={v.name}
          maxLength={60}
          required
          onChange={(e) => setV({ ...v, name: e.target.value })}
          className={control}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Тип
        <input
          value={v.kind}
          maxLength={30}
          placeholder="Авто, вертолёт…"
          onChange={(e) => setV({ ...v, kind: e.target.value })}
          className={control}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Номер
        <input
          value={v.plate}
          maxLength={20}
          onChange={(e) => setV({ ...v, plate: e.target.value })}
          className={`${control} font-mono`}
        />
      </label>
      <Button type="submit" disabled={pending || !v.name.trim()}>
        {submit}
      </Button>
    </form>
  );
}

const STATUS: Record<string, string> = { ACTIVE: "Доступна", REPAIR: "На ремонте" };

/** Список машин семьи: добавить, изменить, роли, ремонт, удалить. Список в канале обновляет бот. */
export function Vehicles({ vehicles, roles }: { vehicles: VehicleItem[]; roles: FamilyRoleOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<VehicleResult | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const roleName = new Map(roles.map((r) => [r.roleId, r.name]));

  const act = (work: () => Promise<VehicleResult>, after?: () => void) =>
    start(async () => {
      const res = await work();
      setResult(res);
      if (res.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="vehicles">
      <header className="grid gap-1">
        <h2 id="vehicles" className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          Список машин
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Машины, которые бронируют в канале транспорта. Без ролей машину берёт вся семья. Занятую машину
          перед ремонтом или удалением освобождают в Discord: бот напишет владельцу брони.
        </p>
      </header>
      {vehicles.length ? (
        <ul className="m-0 grid list-none gap-3 p-0">
          {vehicles.map((v) => (
            <li key={v.id} className="grid gap-2 rounded-lg border p-3">
              {editing === v.id ? (
                <VehicleForm
                  initial={{ name: v.name, kind: v.kind, plate: v.plate }}
                  pending={pending}
                  submit="Сохранить"
                  onSave={(x) =>
                    act(
                      () => saveVehicle(v.id, x),
                      () => setEditing(null),
                    )
                  }
                />
              ) : (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-medium">{v.name}</span>
                  {v.kind ? <span className="text-sm text-muted-foreground">{v.kind}</span> : null}
                  {v.plate ? (
                    <span className="font-mono text-sm text-muted-foreground">{v.plate}</span>
                  ) : null}
                  <span className={`text-sm ${v.status === "REPAIR" ? "text-primary" : "text-success"}`}>
                    {v.booked ? "Занята" : (STATUS[v.status] ?? v.status)}
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">Кто берёт:</span>
                {v.roleIds.length ? (
                  v.roleIds.map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        act(() =>
                          saveVehicleRoles(
                            v.id,
                            v.roleIds.filter((x) => x !== r),
                          ),
                        )
                      }
                      className="rounded-full border bg-muted px-2.5 py-0.5 hover:border-primary/50"
                      aria-label={`Убрать роль ${roleName.get(r) ?? r}`}
                    >
                      {roleName.get(r) ?? r} ×
                    </button>
                  ))
                ) : (
                  <span>вся семья</span>
                )}
                <select
                  value=""
                  disabled={pending}
                  aria-label={`Добавить роль: ${v.name}`}
                  onChange={(e) =>
                    e.target.value && act(() => saveVehicleRoles(v.id, [...v.roleIds, e.target.value]))
                  }
                  className={`${control} h-8 max-w-48 text-sm`}
                >
                  <option value="">+ роль</option>
                  {roles
                    .filter((r) => !v.roleIds.includes(r.roleId))
                    .map((r) => (
                      <option key={r.roleId} value={r.roleId}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(editing === v.id ? null : v.id)}
                >
                  {editing === v.id ? "Отмена" : "Изменить"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    act(() => setVehicleState(v.id, v.status === "REPAIR" ? "ACTIVE" : "REPAIR"))
                  }
                >
                  {v.status === "REPAIR" ? "Вернуть из ремонта" : "В ремонт"}
                </Button>
                {confirmDelete === v.id ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={pending}
                      onClick={() =>
                        act(
                          () => setVehicleState(v.id, "DELETED"),
                          () => setConfirmDelete(null),
                        )
                      }
                    >
                      Удалить «{v.name}»?
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                      Отмена
                    </Button>
                  </>
                ) : (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(v.id)}>
                    Удалить
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Машин нет.</p>
      )}
      <div className="grid gap-2">
        <h3 className="m-0 text-sm font-semibold">Добавить машину</h3>
        <VehicleForm
          key={vehicles.length}
          initial={{ name: "", kind: "", plate: "" }}
          pending={pending}
          submit="Добавить"
          onSave={(x) => act(() => saveVehicle(null, x))}
        />
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`m-0 text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
        >
          {result.message}
        </p>
      ) : null}
    </section>
  );
}
