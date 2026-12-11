import { canOpen } from "@shelby/core/site";
import { listPendingRoleChanges } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { MemberTable } from "@/components/members/member-table";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { memberRows } from "@/lib/members";
import { pageByPath } from "@/lib/pages";
import { getViewer, initialsOf } from "@/lib/viewer";

export const metadata: Metadata = { title: "Сотрудники" };

const dateFmt = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeZone: "Europe/Moscow" });

/** Д11 «Сотрудники» (№95): таблица участников сервера EMS. Руководству — все, HAD — все сотрудники (№111), старшему составу — свой отдел. */
export default async function MembersPage() {
  const viewer = await getViewer();
  const page = pageByPath("/ems/work/members");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const [rows, tasks] = await Promise.all([memberRows(viewer), listPendingRoleChanges(getDb())]);
  const waiting = new Set(tasks.map((t) => t.target));
  const roleTasks = rows.filter((r) => waiting.has(r.discordId));
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Нажмите на человека, чтобы открыть его карточку и историю. В списке — те, кто хоть раз входил на сайт: бота на сервере EMS нет, всех участников сайт не видит."
      />
      {roleTasks.length ? (
        <p role="note" className="m-0 rounded-md border border-primary/40 bg-glow px-3 py-2 text-sm">
          Ждут ролей в Discord:{" "}
          {roleTasks.map((r, i) => (
            <span key={r.discordId}>
              {i ? ", " : ""}
              <Link
                href={`/ems/work/members/${r.discordId}`}
                className="text-amber-300 no-underline hover:underline"
              >
                {r.name}
              </Link>
            </span>
          ))}
          . Что выдать и снять — в карточке.
        </p>
      ) : null}
      <MemberTable
        people={rows.map(({ joinedAt, ...r }) => ({
          ...r,
          initials: initialsOf(r.name),
          joined: joinedAt ? dateFmt.format(joinedAt) : null,
        }))}
      />
    </>
  );
}
