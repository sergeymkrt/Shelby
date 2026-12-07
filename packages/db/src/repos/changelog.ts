import {
  CHANGELOG,
  CHANGELOG_SCOPE,
  changelogMessage,
  type ChangelogEntry,
  type ChangelogSettings,
  parseChangelogSettings,
  pendingChangelog,
} from "@shelby/core/site";
import type { Db } from "../client";
import { getEmsNorms, saveEmsNorms } from "./norms";
import { enqueueOutbox } from "./site";

export async function getChangelogSettings(db: Db): Promise<ChangelogSettings & { version: number }> {
  const row = await getEmsNorms(db, CHANGELOG_SCOPE);
  return { version: row?.version ?? 0, ...parseChangelogSettings(row?.data) };
}

/**
 * Канал списка изменений; null — не публиковать. Пока канала не было, записи не копятся: после включения
 * выйдет только свежая, если её ещё не публиковали.
 */
export async function setChangelogChannel(
  db: Db,
  channelId: string | null,
  authorId: string,
  entries: readonly ChangelogEntry[] = CHANGELOG,
): Promise<boolean> {
  const s = await getChangelogSettings(db);
  const posted =
    !s.channelId && s.posted !== null && pendingChangelog(s.posted, entries).length > 1
      ? entries.at(-2)!.id
      : s.posted;
  const data = JSON.stringify({ channelId, posted });
  return (await saveEmsNorms(db, { scope: CHANGELOG_SCOPE, base: s.version, data, authorId })) !== null;
}

/** Бот EMS после выкладки: новые записи — в очередь, по одному разу. Сколько поставлено. */
export async function publishChangelog(
  db: Db,
  entries: readonly ChangelogEntry[] = CHANGELOG,
  now = new Date(),
): Promise<number> {
  return db.transaction(async (tx) => {
    const row = await getEmsNorms(tx, CHANGELOG_SCOPE);
    const s = parseChangelogSettings(row?.data);
    if (!row || !s.channelId) return 0;
    const due = pendingChangelog(s.posted, entries);
    if (!due.length) return 0;
    const data = JSON.stringify({ ...s, posted: due.at(-1)!.id });
    const saved = await saveEmsNorms(
      tx,
      { scope: CHANGELOG_SCOPE, base: row.version, data, authorId: row.authorId },
      now,
    );
    if (saved === null) return 0;
    let n = 0;
    for (const e of due)
      if (
        await enqueueOutbox(
          tx,
          {
            kind: "channel",
            target: s.channelId,
            message: changelogMessage(e),
            dedupeKey: `changelog:${e.id}`,
          },
          now,
        )
      )
        n++;
    return n;
  });
}
