/**
 * Роли тестового сервера EMS: их создаёт `setup-test-server.ts` и выдаёт тестовая панель (`test-panel.ts`).
 * Названия — как на боевом сервере, чтобы сопоставление в /admin/roles повторялось один в один.
 */
import type { EmsDepartment } from "@shelby/core/site";

/** Тестовые инструменты не работают на сервере больше этого числа участников: защита от боевого. */
export const TEST_MAX_MEMBERS = 30;

export const TEST_ROLE = {
  chief: "Chief",
  vice: "Vice Chief Doctor",
  deputy: "Deputy Chief",
  acd: "Assistant Chief Doctor",
  curator: "Curator of Department",
  head: "Head of Department",
  depHead: "Dep.Head of Department",
  highStaff: "High Staff",
  instructor: "Instructor of Department",
  therapist: "Терапевт",
  staff: "Staff EMS",
} as const;

export const TEST_DEPARTMENT_ROLE: Record<EmsDepartment, string> = {
  HAD: "HAD | Hospital Administration Department",
  DI: "DI | Department of Internship",
  PSID: "PSID | Psychological and Sanitary-Epidemiological Department",
  PM: "PM | Paramedic",
  IN: "IN | Internship",
};

/** Роли сверху вниз. `site` — какая роль сайта ей сопоставляется в /admin/roles (для отчёта). */
export const TEST_ROLES: { name: string; color: number; site: string }[] = [
  { name: TEST_ROLE.chief, color: 0x8e44ad, site: "Chief Doctor (CD)" },
  { name: TEST_ROLE.vice, color: 0x7b2fbe, site: "Deputy Chief Doctor (DCD)" },
  { name: TEST_ROLE.deputy, color: 0xe84393, site: "не сопоставлена" },
  { name: TEST_ROLE.acd, color: 0xd291bc, site: "Assistant Chief Doctor (ACD)" },
  { name: TEST_ROLE.curator, color: 0x16a085, site: "Куратор (без отдела)" },
  { name: TEST_ROLE.head, color: 0x2e7d5b, site: "Head (без отдела)" },
  { name: TEST_ROLE.depHead, color: 0x1abc9c, site: "Dep Head (без отдела)" },
  { name: TEST_ROLE.highStaff, color: 0x95a5a6, site: "HighStaff" },
  { name: TEST_ROLE.instructor, color: 0x7f8c8d, site: "Инструктор (без отдела)" },
  { name: TEST_DEPARTMENT_ROLE.HAD, color: 0x34495e, site: "Отдел HAD" },
  { name: TEST_DEPARTMENT_ROLE.DI, color: 0xe07b5f, site: "Отдел DI" },
  { name: TEST_DEPARTMENT_ROLE.PSID, color: 0x8e5bd6, site: "Отдел PSID" },
  { name: TEST_DEPARTMENT_ROLE.PM, color: 0x2471a3, site: "Отдел PM" },
  { name: TEST_DEPARTMENT_ROLE.IN, color: 0x2ecc71, site: "Отдел IN" },
  { name: TEST_ROLE.therapist, color: 0x5dade2, site: "Терапевт" },
  { name: TEST_ROLE.staff, color: 0xe74c3c, site: "Сотрудник EMS" },
];
