import { canEditKbArticle, KB_SECTION_TITLE } from "@shelby/core/site";
import { getEmsKbArticle, getEmsMemberNames, listEmsKbArticles } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { PencilIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied } from "@/components/denied";
import { KbBody, KbToc } from "@/components/kb/kb-body";
import { kbSectionPath } from "@/components/kb/kb-section-page";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import {
  canReadKb,
  canReadKbArticle,
  editableKbSections,
  kbCategoriesOf,
  readableKbSections,
} from "@/lib/kb";
import { mediaUrl } from "@/lib/media-url";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";
import { RichText } from "@/components/content/rich-text";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = Number((await params).id);
  const a = Number.isSafeInteger(id) && id > 0 ? await getEmsKbArticle(getDb(), id) : null;
  const readable = a ? await readableKbSections(await getViewer()) : [];
  return { title: a && canReadKbArticle(readable, a.sections) ? a.title : "Статья базы знаний" };
}

/** Статья базы знаний: обложка, оглавление, текст, разделы и связанные статьи; правка — кто правит раздел. */
export default async function KbArticlePage({ params }: Props) {
  const viewer = await getViewer();
  const page = pageByPath("/ems/kb/[id]");
  if (!canReadKb(viewer)) return <Denied page={page} signedIn={viewer.access.signedIn} path="/ems/kb" />;
  const id = Number((await params).id);
  const db = getDb();
  const a = Number.isSafeInteger(id) && id > 0 ? await getEmsKbArticle(db, id) : null;
  if (!a) notFound();
  const readable = await readableKbSections(viewer);
  if (!canReadKbArticle(readable, a.sections))
    return <Denied page={page} signedIn path="/ems/kb" reason="Статья открыта другому отделу." />;
  const [editable, names, all, categories] = await Promise.all([
    editableKbSections(viewer),
    getEmsMemberNames(db, [a.authorId, a.updatedBy]),
    a.related.length ? listEmsKbArticles(db) : [],
    kbCategoriesOf(a.sections.filter((s) => readable.includes(s))),
  ]);
  const name = (d: string) => names.get(d) ?? d;
  const home = a.sections.find((s) => readable.includes(s)) ?? "ems";
  const open = new Set(all.filter((x) => canReadKbArticle(readable, x.sections)).map((x) => x.id));
  const related = a.related.filter((r) => open.has(r.id));

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          {
            href: kbSectionPath(home),
            label:
              home === "ems"
                ? "База знаний"
                : home === "inst"
                  ? "База знаний инструкторов"
                  : `База знаний ${KB_SECTION_TITLE[home]}`,
          },
          { label: a.title },
        ]}
        overline={Object.values(categories).flat().includes(a.category) ? a.category : "База знаний"}
        title={a.title}
        lead={a.summary ? <RichText text={a.summary} /> : undefined}
        actions={
          canEditKbArticle(editable, a.sections) ? (
            <Button asChild variant="secondary">
              <Link href={`/ems/kb/${a.id}/edit`}>
                <PencilIcon />
                Править
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px]">
        <article className="grid min-w-0 content-start gap-5 rounded-xl border bg-card p-6">
          {a.coverKey ? (
            // eslint-disable-next-line @next/next/no-img-element -- картинка через /media
            <img
              src={mediaUrl(a.coverKey)}
              alt=""
              className="aspect-video w-full rounded-lg border object-cover"
            />
          ) : null}
          <KbBody body={a.body} />
        </article>
        <aside className="grid content-start gap-5 text-sm lg:sticky lg:top-20 lg:self-start">
          <KbToc body={a.body} />
          <div className="grid gap-1">
            <span className="eyebrow text-[11px] text-muted-foreground">Разделы</span>
            <div className="flex flex-wrap gap-1.5">
              {a.sections
                .filter((s) => readable.includes(s))
                .map((s) => (
                  <Link
                    key={s}
                    href={kbSectionPath(s)}
                    className="inline-flex h-7 items-center rounded-full border px-2.5 text-[13px] text-foreground no-underline hover:border-primary/60"
                  >
                    {KB_SECTION_TITLE[s]}
                  </Link>
                ))}
            </div>
          </div>
          <div className="grid gap-1 text-muted-foreground">
            <span>Автор: {name(a.authorId)}</span>
            <span>
              Обновлено {formatMsk(a.updatedAt)}
              {a.updatedBy !== a.authorId ? ` · ${name(a.updatedBy)}` : ""}
            </span>
          </div>
          {related.length ? (
            <div className="grid gap-1">
              <span className="eyebrow text-[11px] text-muted-foreground">Связанные статьи</span>
              {related.map((r) => (
                <Link
                  key={r.id}
                  href={`/ems/kb/${r.id}`}
                  className="text-amber-300 no-underline hover:underline"
                >
                  {r.title}
                </Link>
              ))}
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
