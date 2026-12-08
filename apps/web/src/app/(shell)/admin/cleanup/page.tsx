import { canOpen } from "@shelby/core/site";
import { countCleanup } from "@shelby/db/site";
import type { Metadata } from "next";
import { CleanupForm } from "@/components/cleanup/cleanup-form";
import { Denied } from "@/components/denied";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Очистка данных" };

/** Ж8 «Очистка данных»: накопленное удаляется группами, настройки остаются. Только техадминистратор. */
export default async function CleanupPage() {
  const viewer = await getViewer();
  const page = pageByPath("/admin/cleanup");
  if (!canOpen(viewer.access, page.audience))
    return <Denied page={page} signedIn={viewer.access.signedIn} path={page.path} />;
  return (
    <>
      <PageHead
        crumbs={[{ label: "Администрирование" }, { label: page.title }]}
        title={page.title}
        lead="Удаляет накопленные данные EMS. Устав, база знаний, документы, формы, нормативы, роли, каналы, тексты, журнал действий и данные бота семьи остаются."
      />
      <p className="m-0 rounded-xl border border-primary/40 bg-card px-5 py-4 text-sm">
        Отменить очистку нельзя. Сначала сделайте копию базы: в Discord семьи — /бэкап → «Сделать сейчас».
      </p>
      <CleanupForm counts={await countCleanup(getDb())} />
    </>
  );
}
