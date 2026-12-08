import { canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import { Denied } from "@/components/denied";
import { MemberTable } from "@/components/members/member-table";
import { PageHead } from "@/components/shell/page-head";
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
  const rows = await memberRows(viewer);
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems", label: "EMS" }, { label: "Проверка и управление" }, { label: page.title }]}
        title={page.title}
        lead="Нажмите на человека, чтобы открыть его карточку и историю."
      />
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
