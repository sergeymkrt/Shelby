import "server-only";

import { type Actor, ContractsCtx, type ContractsNotifier, invalidateCache } from "@shelby/core";
import type { ContractDiscordAction, FamilyEffect, FamilyJobLog } from "@shelby/core/site";
import { createContractsStore, enqueueFamilyBotJob } from "@shelby/db/site";
import { getDb } from "./db";
import type { Viewer } from "./viewer";

/**
 * Контракты с сайта — та же логика, что у бота (`@shelby/core`, сервис контрактов): проверки, транзакции,
 * аудит. Записи аудита и действия в Discord уходят боту заданием после операции (`flush`).
 *
 * Администратор панели для контрактов — как администратор сервера в боте: настройки — всегда, остальное —
 * если включено «Администраторам все права» (`admin_full_access`).
 */
export function siteContracts(viewer: Viewer) {
  const logs: FamilyJobLog[] = [];
  const effects = new Set<FamilyEffect>();
  const discord: ContractDiscordAction[] = [];
  /** Сообщения в Discord сайт не шлёт: то, что требует бота, копится и уходит ему заданием в `flush`. */
  const notifier: ContractsNotifier = {
    postReport: () => Promise.reject(new Error("Отчёт подают в Discord.")),
    markReviewed: async (report) => void discord.push({ op: "reviewed", reportId: report.id }),
    closeReports: async (reports, remove) =>
      void (reports.length && discord.push({ op: "close", reportIds: reports.map((r) => r.id), remove })),
    dm: async (memberId, kind, report) =>
      void discord.push({ op: "dm", memberId, kind, reportId: report.id }),
    postPanel: () => Promise.reject(new Error("Панель публикует бот: вкладка «Панели Discord».")),
    editPanel: () => Promise.resolve(true),
  };
  const ctx = new ContractsCtx(
    createContractsStore(getDb()),
    {
      log: async (category, action, o) => {
        const files = (o.files ?? []).flatMap(([name, content]): [string, string][] =>
          typeof content === "string" ? [[name, content]] : [],
        );
        logs.push({
          category,
          action,
          message: o.message ?? action,
          user: o.user ?? null,
          ...(files.length ? { files } : {}),
        });
      },
    },
    notifier,
    "site",
  );
  // У сайта свой процесс: кэш настроек и ролей контрактов не должен пережить правку в боте.
  invalidateCache();
  const actor: Actor = {
    id: viewer.discordId!,
    roleIds: new Set(viewer.familyMember && !viewer.familyMember.leftAt ? viewer.familyMember.roleIds : []),
    canManageGuild: true,
    isAdmin: true,
  };
  return {
    ctx,
    actor,
    effect: (e: FamilyEffect) => effects.add(e),
    /** Отдать боту записи лога и действия после операции. */
    flush: async () => {
      await enqueueFamilyBotJob(getDb(), actor.id, {
        changes: [],
        effects: [...effects],
        logs,
        ...(discord.length ? { contracts: [...discord] } : {}),
      });
      logs.length = 0;
      effects.clear();
      discord.length = 0;
    },
  };
}
