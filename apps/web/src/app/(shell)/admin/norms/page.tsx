import { NORM_SCOPE_TITLE, type NormScope } from "@shelby/core/site";
import { getEmsMemberNames, listEmsNormsVersions } from "@shelby/db/site";
import { cn } from "@shelby/ui/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { Denied } from "@/components/denied";
import { NormsEditor } from "@/components/norms/norms-editor";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { currentNorms, editableNormScopes } from "@/lib/norms";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Нормативы и правила" };

const scopeParam = (s: NormScope) => s || "common";

/**
 * Ж4 «Нормативы»: набор отдела правит куратор отдела, общие (устав и High Staff) — CD/DCD;
 * техадминистратор — все. Начинается пустым: числа вписывает куратор (решено 2026-12-04).
 */
export default async function NormsPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const viewer = await getViewer();
  const page = pageByPath("/admin/norms");
  const scopes = await editableNormScopes(viewer);
  if (!scopes.length) return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  const asked = (await searchParams).scope;
  const scope = scopes.find((s) => scopeParam(s) === asked) ?? scopes[0]!;
  const db = getDb();
  const [{ version, norms }, versions] = await Promise.all([
    currentNorms(scope),
    listEmsNormsVersions(db, scope),
  ]);
  const names = await getEmsMemberNames(
    db,
    versions.map((v) => v.authorId),
  );

  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        overline="Ж4"
        title={page.title}
        lead="Требования к повышению и недельнику по отделам. Каждое сохранение — новая версия; отчёт помнит версию, по которой подан."
      />
      {scopes.length > 1 ? (
        <nav aria-label="Наборы нормативов" className="flex flex-wrap gap-1 border-b">
          {scopes.map((s) => (
            <Link
              key={scopeParam(s)}
              href={`/admin/norms?scope=${scopeParam(s)}`}
              aria-current={s === scope ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm no-underline",
                s === scope
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {NORM_SCOPE_TITLE(s)}
            </Link>
          ))}
        </nav>
      ) : null}
      <p className="m-0 text-sm text-muted-foreground">
        {version
          ? `Действует версия ${version}.`
          : "Нормативы ещё не заданы: сотрудники видят только ранг и отчёт."}
      </p>
      <NormsEditor key={`${scope}:${version}`} scope={scope} version={version} initial={norms} />
      {versions.length ? (
        <section className="grid gap-2">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">История версий</h2>
          <ol className="m-0 grid list-none gap-1 p-0 text-sm">
            {versions.map((v) => (
              <li key={v.version}>
                <span className="font-mono">v{v.version}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {names.get(v.authorId) ?? v.authorId} · {formatMsk(v.createdAt)} МСК
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
