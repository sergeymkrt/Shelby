import { listCharter, listCheatsheets } from "@shelby/db/site";
import type { Metadata } from "next";
import { CharterView } from "@/components/charter/charter-view";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canEditCharter } from "@/lib/public-ems";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Устав EMS" };

/** Б2 «Устав EMS»: открыт всем; шпаргалки — тем, кто вошёл; правка — CD/DCD и техадминистратору. */
export default async function CharterPage() {
  const db = getDb();
  const viewer = await getViewer();
  const [{ chapters, articles }, sheets, canEdit] = await Promise.all([
    listCharter(db),
    viewer.access.signedIn && viewer.discordId ? listCheatsheets(db, viewer.discordId) : null,
    canEditCharter(viewer),
  ]);
  return (
    <>
      <PageHead
        crumbs={[{ href: "/ems/info", label: "EMS" }, { label: "Устав" }]}
        overline="Б2"
        title="Устав EMS"
        lead="Поиск по номеру, тексту и главе. Соберите свои шпаргалки — устав они не меняют."
      />
      <CharterView
        chapters={chapters.map((c) => ({ id: c.id, number: c.number, title: c.title }))}
        articles={articles.map((a) => ({
          id: a.id,
          chapterId: a.chapterId,
          number: a.number,
          title: a.title,
          body: a.body,
          version: a.version,
        }))}
        sheets={
          sheets?.map((s) => ({
            id: s.id,
            title: s.title,
            items: s.items.map((i) => ({
              articleId: i.articleId,
              number: i.number,
              title: i.title,
              body: i.body,
              note: i.note,
              version: i.version,
              seenVersion: i.seenVersion,
              deleted: i.deleted,
            })),
          })) ?? null
        }
        canEdit={canEdit}
      />
    </>
  );
}
