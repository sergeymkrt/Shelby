import { getEmsLicense, getEmsMemberNames, listEmsLicenseEvents } from "@shelby/db/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LicenseActions } from "@/components/licenses/license-actions";
import { DownloadLicense, LicenseCard } from "@/components/licenses/license-card";
import { PageHead } from "@/components/shell/page-head";
import { getDb } from "@/lib/db";
import { formatMsk } from "@/lib/format";
import { canLicense, getLicenseTerm, licenseView } from "@/lib/licenses";
import { getViewer } from "@/lib/viewer";
import { RichLine } from "@/components/content/rich-text";

export const metadata: Metadata = { title: "Лицензия парамедика" };

const ACTION_TITLE: Record<string, string> = { issue: "Выдана", renew: "Продлена", revoke: "Отозвана" };

/**
 * Карточка лицензии (Б5): данные как в реестре. Скачать PNG — владельцу и старшему составу;
 * история и кнопки «Продлить» / «Отозвать» — старшему составу и руководству.
 */
export default async function LicensePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) notFound();
  const db = getDb();
  const license = await getEmsLicense(db, id);
  if (!license) notFound();
  const viewer = await getViewer();
  const staticId = viewer.member && viewer.member.leftAt === null ? viewer.member.staticId : null;
  const owner =
    viewer.discordId !== null &&
    (license.holderId === viewer.discordId || (!license.holderId && staticId === license.staticId));
  const [staff, renew, revoke, term] = await Promise.all([
    canLicense(viewer, "assign"),
    canLicense(viewer, "assign", license.holderId),
    canLicense(viewer, "revoke", license.holderId),
    getLicenseTerm(),
  ]);
  const v = licenseView(license);
  const events = staff ? await listEmsLicenseEvents(db, id) : [];
  const names = staff
    ? await getEmsMemberNames(db, [...events.map((e) => e.by), license.issuedBy])
    : new Map<string, string>();
  const nameOf = (id: string) => names.get(id) ?? id;

  return (
    <>
      <PageHead
        crumbs={[
          { href: "/ems", label: "EMS" },
          { href: "/ems/licenses", label: "Лицензии" },
          { label: `№ ${v.number}` },
        ]}
        title={`Лицензия № ${v.number}`}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
        <div className="grid gap-4">
          <LicenseCard l={v} />
          {owner || staff ? (
            <div>
              <DownloadLicense l={v} />
            </div>
          ) : null}
        </div>
        {staff ? (
          <div className="grid gap-4">
            {v.status !== "revoked" && (renew || revoke) ? (
              <LicenseActions id={id} term={term} renew={renew} revoke={revoke} />
            ) : null}
            <section className="grid gap-2 rounded-xl border bg-card p-5">
              <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">История</h2>
              <ul className="m-0 grid list-none gap-0 p-0">
                {events.map((e) => (
                  <li key={e.id} className="grid gap-0.5 border-b py-2.5 text-sm last:border-b-0">
                    <span className="flex flex-wrap gap-x-3">
                      <span className="font-semibold">{ACTION_TITLE[e.action] ?? e.action}</span>
                      <span className="text-muted-foreground">{nameOf(e.by)}</span>
                      <span className="ml-auto font-mono text-xs text-muted-foreground">
                        {formatMsk(e.at)}
                      </span>
                    </span>
                    {e.expiresAt ? (
                      <span className="text-muted-foreground">до {formatMsk(e.expiresAt)}</span>
                    ) : null}
                    {e.comment ? (
                      <span className="text-muted-foreground">
                        <RichLine text={e.comment} />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </div>
    </>
  );
}
