import { getEmsMemberNames, listEmsLicenses, listMyEmsLicenses } from "@shelby/db/site";
import type { Metadata } from "next";
import Link from "next/link";
import { EditProvider } from "@/components/content/edit-provider";
import { EImage, ELink, ERich, EText } from "@/components/content/editable";
import { IssueLicense, LicenseRegistry, LicenseTerm } from "@/components/licenses/license-registry";
import { PageHead } from "@/components/shell/page-head";
import { EMS_LICENSES } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { canLicense, getLicenseTerm, licenseView } from "@/lib/licenses";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Лицензии парамедика" };

const sectionTitle = "m-0 font-display text-xl font-semibold tracking-[-0.02em]";

/**
 * Б5 «Лицензии парамедика»: о лицензии (блоки ✎) и заявление; мои лицензии; реестр с поиском и статусом.
 * Старший состав выдаёт и продлевает, руководство отзывает; срок — CD/DCD и техадминистратор.
 */
export default async function LicensesPage() {
  const db = getDb();
  const viewer = await getViewer();
  const [content, all, term, staff, configure] = await Promise.all([
    loadPageContent(EMS_LICENSES),
    listEmsLicenses(db),
    getLicenseTerm(),
    canLicense(viewer, "assign"),
    canLicense(viewer, "configure"),
  ]);
  const staticId = viewer.member && viewer.member.leftAt === null ? viewer.member.staticId : null;
  const mine = viewer.discordId ? await listMyEmsLicenses(db, viewer.discordId, staticId) : [];
  const issuers = staff
    ? await getEmsMemberNames(
        db,
        all.map((l) => l.issuedBy),
      )
    : new Map<string, string>();
  const now = new Date();
  const rows = all.map((l) => ({
    ...licenseView(l, now),
    issuedBy: staff ? (issuers.get(l.issuedBy) ?? l.issuedBy) : null,
  }));

  return (
    <EditProvider {...content}>
      <PageHead
        crumbs={[{ href: "/ems/info", label: "EMS" }, { label: "Лицензии" }]}
        overline="Б5"
        title="Лицензии парамедика"
        lead="Как получить лицензию, проверка по реестру и скачивание своей электронной лицензии."
      />

      <section className="grid gap-6 rounded-xl border bg-card p-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <EImage k="about.image" className="overflow-hidden rounded-lg" imgClassName="w-full object-cover" />
        <div className="grid content-start gap-4">
          <EText k="about.title" as="h2" className={sectionTitle} />
          <ERich k="about.body" className="text-muted-foreground" />
          <p className="m-0 text-sm text-muted-foreground">
            Срок действия — {term} дн. Продление — тем же заявлением.
          </p>
          <ELink
            k="apply"
            className="inline-flex h-10 items-center justify-self-start rounded-md bg-primary px-4 text-[15px] font-semibold text-primary-foreground no-underline hover:bg-amber-300"
          />
        </div>
      </section>

      {mine.length ? (
        <section className="grid gap-3">
          <h2 className={sectionTitle}>Мои лицензии</h2>
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {mine.map((l) => {
              const v = licenseView(l, now);
              return (
                <li key={l.id}>
                  <Link
                    href={`/ems/licenses/${l.id}`}
                    className="flex items-center gap-4 rounded-xl border bg-card p-4 text-foreground no-underline hover:border-primary/50"
                  >
                    <span className="font-mono text-lg font-semibold text-primary">№ {v.number}</span>
                    <span className="grid gap-0.5 text-sm">
                      <span>до {v.expiresAt}</span>
                      <span className="text-muted-foreground">{v.statusTitle}</span>
                    </span>
                    <span className="ml-auto text-sm text-amber-300">Открыть</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={sectionTitle}>Реестр</h2>
          {configure ? <LicenseTerm term={term} /> : null}
        </div>
        {staff ? <IssueLicense term={term} /> : null}
        <LicenseRegistry rows={rows} staff={staff} />
      </section>
    </EditProvider>
  );
}
