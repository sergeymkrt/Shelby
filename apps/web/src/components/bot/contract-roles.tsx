"use client";

import { Button } from "@shelby/ui/button";
import { XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FamilyRoleOption } from "@/components/family/settings-form";
import { saveContractRoles, setContractFlag } from "@/lib/contract-actions";

export interface ContractRoleScope {
  categoryId: number;
  title: string;
  bindings: { roleId: string; flags: Record<string, boolean> }[];
}

const FLAGS: [key: string, label: string][] = [
  ["mention", "Тегать"],
  ["can_review", "Одобрять"],
  ["can_payout", "Выплачивать"],
  ["can_catalog", "Каталог"],
  ["can_settings", "Настройки"],
];

const control =
  "h-10 w-full rounded-md border border-input bg-muted px-3 text-[15px] text-foreground disabled:opacity-50";

/** Ответственные роли контрактов: общие и по категориям, флаги каждой роли. */
export function ContractRoles({ scopes, roles }: { scopes: ContractRoleScope[]; roles: FamilyRoleOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ scope: number; ok: boolean; message: string } | null>(null);
  const byId = new Map(roles.map((r) => [r.roleId, r.name]));

  const act = (scope: number, work: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const res = await work();
      setResult({ scope, ...res });
      if (res.ok) router.refresh();
    });

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-5" aria-labelledby="contract-roles">
      <header className="grid gap-1">
        <h2 id="contract-roles" className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">
          Ответственные роли
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Кто проверяет отчёты, проводит выплату, правит каталог и настройки. Новая роль получает «Тегать»,
          «Одобрять» и «Выплачивать», как в боте. У категории без своих ролей действуют общие. Доступ к этой
          панели роли не дают.
        </p>
      </header>
      {scopes.map((scope) => {
        const current = scope.bindings.map((b) => b.roleId);
        return (
          <div key={scope.categoryId} className="grid gap-2">
            <h3 className="m-0 text-sm font-semibold">{scope.title}</h3>
            {scope.bindings.length ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="bg-muted text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Роль</th>
                      {FLAGS.map(([key, label]) => (
                        <th key={key} className="px-2 py-2 text-center font-medium">
                          {label}
                        </th>
                      ))}
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {scope.bindings.map((b) => {
                      const name = byId.get(b.roleId) ?? `Роль удалена (${b.roleId})`;
                      return (
                        <tr key={b.roleId} className="border-t">
                          <td className="px-3 py-2">{name}</td>
                          {FLAGS.map(([key, label]) => (
                            <td key={key} className="px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={b.flags[key] ?? false}
                                disabled={pending}
                                aria-label={`${name}: ${label}`}
                                onChange={(e) =>
                                  act(scope.categoryId, () =>
                                    setContractFlag(scope.categoryId, b.roleId, key, e.target.checked),
                                  )
                                }
                                className="size-4 accent-primary"
                              />
                            </td>
                          ))}
                          <td className="px-1 py-2">
                            <button
                              type="button"
                              disabled={pending}
                              aria-label={`Убрать ${name}`}
                              onClick={() =>
                                act(scope.categoryId, () =>
                                  saveContractRoles(
                                    scope.categoryId,
                                    current.filter((id) => id !== b.roleId),
                                  ),
                                )
                              }
                              className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                              <XIcon className="size-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">
                {scope.categoryId === 0 ? "Ролей нет." : "Своих ролей нет: действуют общие."}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <select
                value=""
                disabled={pending}
                aria-label={`Добавить роль: ${scope.title}`}
                onChange={(e) =>
                  e.target.value &&
                  act(scope.categoryId, () =>
                    saveContractRoles(scope.categoryId, [...current, e.target.value]),
                  )
                }
                className={`${control} max-w-sm`}
              >
                <option value="">Добавить роль…</option>
                {roles
                  .filter((r) => !current.includes(r.roleId))
                  .map((r) => (
                    <option key={r.roleId} value={r.roleId}>
                      {r.name}
                    </option>
                  ))}
              </select>
              {result?.scope === scope.categoryId ? (
                <span
                  role={result.ok ? "status" : "alert"}
                  className={`text-sm ${result.ok ? "text-success" : "text-ems-foreground"}`}
                >
                  {result.message}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
      {pending ? (
        <Button variant="ghost" disabled className="justify-self-start">
          Сохраняем
        </Button>
      ) : null}
    </section>
  );
}
