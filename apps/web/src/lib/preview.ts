import { GUEST, type SiteViewer } from "@shelby/core/site";

/**
 * Роли для локального просмотра сайта до входа через Discord (этап 1). Удаляется на этапе 2.
 * Данные выдуманы и нигде не хранятся.
 */
export const PREVIEW_COOKIE = "shelby-preview-as";

const signedIn: SiteViewer = { ...GUEST, signedIn: true };
const tommy = { nick: "PM | Томас Шелби | 104233", initials: "ТШ", avatarUrl: null };

export const PREVIEW_ROLES = [
  { id: "guest", label: "Гость", access: GUEST, profile: null },
  { id: "ems", label: "Сотрудник EMS", access: { ...signedIn, ems: true }, profile: tommy },
  {
    id: "staff",
    label: "Старший состав EMS",
    access: { ...signedIn, ems: true, emsStaff: true },
    profile: tommy,
  },
  {
    id: "family",
    label: "Участник семьи",
    access: { ...signedIn, family: true },
    profile: { nick: "Артур Шелби", initials: "АШ", avatarUrl: null },
  },
  {
    id: "admin",
    label: "Техадминистратор",
    access: { ...signedIn, admin: true },
    profile: { nick: "Сергей", initials: "С", avatarUrl: null },
  },
] as const satisfies readonly {
  id: string;
  label: string;
  access: SiteViewer;
  profile: { nick: string; initials: string; avatarUrl: string | null } | null;
}[];

export type PreviewRole = (typeof PREVIEW_ROLES)[number]["id"];
