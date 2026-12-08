import { getEmsDoc, getEmsMemberNames, listEmsDocVersions } from "@shelby/db/site";
import { Button } from "@shelby/ui/button";
import { DownloadIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocMetaForm, DocStatusActions } from "@/components/docs/doc-manage";
import { NewVersion } from "@/components/docs/doc-upload";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { canDeleteDoc, canEditDoc, canPublishDocs, canViewDoc, docDay, docFileLinks } from "@/lib/docs";
import { getViewer } from "@/lib/viewer";
import { RichLine, RichText } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Документ" };

const sectionTitle = "m-0 font-display text-lg font-semibold tracking-[-0.02em]";
const sizeOf = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`;

/** Документ: файл (открыть, скачать), история версий; автору — правка, новая версия, публикация, удаление. */
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const viewer = await getViewer();
  const db = getDb();
  const doc = Number.isSafeInteger(id) && id > 0 ? await getEmsDoc(db, id) : null;
  if (!doc || !canViewDoc(viewer, doc)) notFound();
  const [versions, publish, remove] = await Promise.all([
    listEmsDocVersions(db, id),
    canPublishDocs(viewer),
    canDeleteDoc(viewer, doc),
  ]);
  const edit = canEditDoc(viewer, doc);
  const names = await getEmsMemberNames(db, [doc.authorId, ...versions.map((v) => v.createdBy)]);
  const name = (discordId: string) => names.get(discordId) ?? discordId;
  const draft = doc.status === "draft";
  const links = doc.file ? docFileLinks(doc.file) : null;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { href: "/ems/documents", label: "Документы" },
          { label: doc.title },
        ]}
        overline={draft ? "Черновик" : doc.category || "Документ"}
        title={doc.title}
        lead={doc.description ? <RichText text={doc.description} /> : undefined}
      />

      <section className="grid gap-4 rounded-xl border bg-card p-5">
        <dl className="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-muted-foreground">Автор</dt>
          <dd className="m-0">{name(doc.authorId)}</dd>
          {doc.category ? (
            <>
              <dt className="text-muted-foreground">Категория</dt>
              <dd className="m-0">{doc.category}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">{draft ? "Изменён" : "Опубликован"}</dt>
          <dd className="m-0">{docDay.format(doc.publishedAt ?? doc.updatedAt)}</dd>
          {doc.file ? (
            <>
              <dt className="text-muted-foreground">Файл</dt>
              <dd className="m-0">
                {doc.file.fileName} <span className="text-muted-foreground">· {sizeOf(doc.file.size)}</span> ·
                версия {doc.version}
              </dd>
            </>
          ) : null}
        </dl>
        {links ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href={links.open} target="_blank" rel="noreferrer">
                Открыть
              </a>
            </Button>
            <Button asChild variant="secondary">
              <a href={links.download}>
                <DownloadIcon />
                Скачать
              </a>
            </Button>
          </div>
        ) : null}
        {draft ? (
          <p className="m-0 text-sm text-muted-foreground">
            Черновик видите только вы. После публикации документ появится в реестре для всех.
          </p>
        ) : null}
        {(draft && edit && publish) || remove ? (
          <DocStatusActions id={doc.id} draft={draft} publish={edit && publish} remove={remove} />
        ) : null}
      </section>

      {edit ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="grid content-start gap-3 rounded-xl border bg-card p-5">
            <h2 className={sectionTitle}>Описание</h2>
            <DocMetaForm
              id={doc.id}
              title={doc.title}
              category={doc.category}
              description={doc.description}
            />
          </section>
          <section className="grid content-start gap-3 rounded-xl border bg-card p-5">
            <h2 className={sectionTitle}>Новая версия</h2>
            <NewVersion id={doc.id} />
          </section>
        </div>
      ) : null}

      <section className="grid gap-3">
        <h2 className={sectionTitle}>История версий</h2>
        <ol className="m-0 grid list-none gap-2 p-0">
          {versions.map((v) => {
            const l = docFileLinks(v);
            return (
              <li
                key={v.version}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card px-4 py-3 text-sm"
              >
                <span className="font-mono font-semibold text-primary">v{v.version}</span>
                <span className="min-w-0 flex-1">
                  {v.fileName}
                  {v.note ? (
                    <span className="text-muted-foreground">
                      {" "}
                      — <RichLine text={v.note} />
                    </span>
                  ) : null}
                </span>
                <span className="text-muted-foreground">
                  {name(v.createdBy)} · {docDay.format(v.createdAt)}
                </span>
                <a href={l.download} className="text-amber-300">
                  Скачать
                </a>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
