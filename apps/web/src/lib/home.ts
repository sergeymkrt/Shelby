import "server-only";

import {
  EMS_DEPARTMENTS,
  EMS_HOME_PREF,
  EMS_SITE_ROLE_INFO,
  type EmsDepartment,
  type EmsHomeBlock,
  type EmsHomeLayout,
  holds,
  isHighStaffOf,
  isLeadership,
  normalizeEmsHomeLayout,
} from "@shelby/core/site";
import { getUserPref } from "@shelby/db/site";
import { getDb } from "./db";
import { navLabel, pageByPath } from "./pages";
import type { Viewer } from "./viewer";

export interface HomeLink {
  href: string;
  label: string;
  hint?: string;
}

export interface HomeBlockLinks {
  id: Exclude<EmsHomeBlock, "widgets">;
  title: string;
  links: HomeLink[];
}

const page = (path: string, hint?: string): HomeLink => ({
  href: path,
  label: navLabel(pageByPath(path)),
  hint,
});
const deptSlug = (d: EmsDepartment) => d.toLowerCase();

/** Старший состав отдела: HighStaff отдела, куратор, Head или Dep Head. */
const seniorOf = (actor: NonNullable<Viewer["actor"]>, d: EmsDepartment) =>
  isHighStaffOf(actor, d) ||
  holds(actor, "curator", d) ||
  holds(actor, "head", d) ||
  holds(actor, "dep_head", d);

/**
 * Ролевые блоки В1 в порядке ТЗ: руководство → HighStaff → HighStaff отдела → инструктор → мой отдел → EMS.
 * Блок «Мой отдел» не дублирует отделы, где человек уже в старшем составе. «Мои квалификации» — этап 10.
 */
export function homeBlocks(viewer: Viewer): HomeBlockLinks[] {
  const a = viewer.actor;
  if (!a) return [];
  const mine = EMS_DEPARTMENTS.filter((d) => a.departments.has(d));
  const senior = EMS_DEPARTMENTS.filter((d) => seniorOf(a, d));
  const instructor = EMS_DEPARTMENTS.filter((d) => holds(a, "instructor", d));
  const blocks: HomeBlockLinks[] = [];

  if (isLeadership(a) || a.admin)
    blocks.push({
      id: "leadership",
      title: "Руководство EMS",
      links: [
        page("/ems/work/management"),
        page("/ems/work/personnel", "Ранги и кадровый аудит"),
        page("/ems/work/reports", "Отчёты всех отделов"),
        page("/ems/work/ratings", "Рейтинги и премии"),
        page("/ems/work/control", "Брифинги и проделанная работа"),
      ],
    });
  if (a.highStaff)
    blocks.push({
      id: "highstaff",
      title: "HighStaff",
      links: [
        page("/ems/work/highstaff", "Общие обязанности старшего состава"),
        page("/ems/work/reports", "Отчёты на проверку"),
        page("/ems/work/control", "Контроль работы"),
      ],
    });
  if (senior.length)
    blocks.push({
      id: "highstaff-dept",
      title: `HighStaff ${senior.join(", ")}`,
      links: [
        ...senior.map((d) => ({
          href: `/ems/${deptSlug(d)}`,
          label: `Главная ${d}`,
          hint: "Отдел и его формы",
        })),
        page("/ems/work/personnel", "Выдать и сменить ранг"),
        ...senior.map((d) => ({
          href: `/ems/${deptSlug(d)}/kb`,
          label: `База знаний ${d}`,
          hint: "Статьи отдела",
        })),
        page("/ems/kb/highstaff", "Для старшего состава"),
        page("/ems/kb/instructors", "Материалы для инструкторов"),
      ],
    });
  if (instructor.length)
    blocks.push({
      id: "instructor",
      title: `Инструктор ${instructor.join(", ")}`,
      links: [
        page("/ems/work/instructor", "Проверить отчёты отдела"),
        ...instructor.map((d) => ({
          href: `/ems/${deptSlug(d)}/kb`,
          label: `База знаний ${d}`,
          hint: "Статьи отдела",
        })),
        page("/ems/kb/instructors", "Материалы для инструкторов"),
      ],
    });
  const ordinary = mine.filter((d) => !senior.includes(d));
  if (ordinary.length)
    blocks.push({
      id: "department",
      title: ordinary.length === 1 ? `Мой отдел · ${ordinary[0]}` : `Мои отделы · ${ordinary.join(", ")}`,
      links: ordinary.flatMap((d) => [
        { href: `/ems/${deptSlug(d)}`, label: `Главная ${d}`, hint: "Отчёты, формы и сервисы отдела" },
        { href: `/ems/${deptSlug(d)}/kb`, label: `База знаний ${d}`, hint: "Регламенты и гайды" },
      ]),
    });
  blocks.push({
    id: "ems",
    title: "EMS",
    links: [
      page("/ems/tools", "Кадровые, рабочее время, отчётность"),
      page("/ems/kb", "Общая база знаний"),
      page("/ems/me/applications", "Черновики и поданные"),
      page("/ems/me/discipline", "Взыскания и отработка"),
      page("/ems/me/absences", "Перерыв, IC- и OOC-отпуск"),
      page("/ems/charter", "Правила фракции"),
    ],
  });
  return blocks;
}

/** Должности человека по отделам: «Куратор PM», «Инструктор DI». */
export function positionTitles(viewer: Viewer): string[] {
  const a = viewer.actor;
  if (!a) return [];
  const out: string[] = [];
  if (a.cd) out.push(EMS_SITE_ROLE_INFO.cd.title);
  if (a.dcd) out.push(EMS_SITE_ROLE_INFO.dcd.title);
  if (a.acd) out.push(EMS_SITE_ROLE_INFO.acd.title);
  for (const [d, set] of a.positions) for (const p of set) out.push(`${EMS_SITE_ROLE_INFO[p].title} ${d}`);
  if (a.highStaff) out.push("HighStaff");
  return out;
}

export async function getHomeLayout(viewer: Viewer): Promise<EmsHomeLayout> {
  const raw = viewer.discordId ? await getUserPref(getDb(), viewer.discordId, EMS_HOME_PREF) : null;
  return normalizeEmsHomeLayout(raw);
}
