import { canOpen, EMS_ENABLED } from "@shelby/core/site";
import { getEmsRank, listPublishedEmsForms } from "@shelby/db/site";
import type { SearchEntry } from "@/components/shell/search";
import { getDb } from "@/lib/db";
import { isFormListed } from "@/lib/forms";
import { memberRows } from "@/lib/members";
import { pageByPath } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

export const dynamic = "force-dynamic";

/** Поиск в шапке: формы и сотрудники, которых видно этому человеку. Страницы сайт берёт из меню. */
export async function GET() {
  // EMS выключен (`EMS_ENABLED`): ни форм EMS, ни сотрудников.
  if (!EMS_ENABLED) return Response.json([], { headers: { "Cache-Control": "private, no-store" } });
  const viewer = await getViewer();
  const db = getDb();
  const rank = viewer.discordId ? await getEmsRank(db, viewer.discordId) : null;
  const [forms, people] = await Promise.all([
    listPublishedEmsForms(db),
    canOpen(viewer.access, pageByPath("/ems/work/members").audience) ? memberRows(viewer) : [],
  ]);
  const entries: SearchEntry[] = [
    ...forms
      .filter((r) => isFormListed(viewer, r.form, rank))
      .map(({ form, version }) => ({
        group: "form" as const,
        href: `/ems/forms/${form.slug}`,
        label: version.title,
        hint: "",
      })),
    ...people.map((p) => ({
      group: "person" as const,
      href: `/ems/work/members/${p.discordId}`,
      label: p.name,
      hint: [
        p.staticId,
        p.departments.join(", "),
        p.positions.join(", ") || (p.employee ? "" : "не сотрудник"),
        `@${p.username}`,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  ];
  return Response.json(entries, { headers: { "Cache-Control": "private, no-store" } });
}
