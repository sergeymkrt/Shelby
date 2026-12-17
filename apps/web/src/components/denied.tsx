import { canOpen, type SiteAudience } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { LockIcon } from "lucide-react";
import Link from "next/link";
import { LoginButton } from "@/components/login-button";
import { PageHead } from "@/components/shell/page-head";
import type { SitePage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

const WHO: Record<Exclude<SiteAudience, "public">, string> = {
  "signed-in": "всем, кто вошёл",
  ems: "сотрудникам EMS",
  "ems-staff": "сотрудникам EMS с нужной ролью",
  "ems-had": "отделу HAD, старшему составу и инструкторам",
  family: "участникам семьи",
  "family-lead": "руководству семьи",
  "bot-admin": "администраторам панели бота",
  admin: "техническим администраторам",
  "admin-forms": "CD, DCD, кураторам, Head и Dep Head",
  "admin-norms": "CD, DCD и кураторам",
  "admin-discord": "CD, DCD и куратору PSID",
  "admin-feedback": "CD и DCD",
};

/** «Нет доступа»: гостю — войти, вошедшему — кому открыт раздел. Название раздела не раскрываем. */
export async function Denied({
  page,
  signedIn,
  path,
  reason,
}: {
  page: SitePage;
  signedIn: boolean;
  path: string;
  /** Почему закрыто вошедшему — вместо «Раздел открыт …». */
  reason?: string;
}) {
  const ems = signedIn && canOpen((await getViewer()).access, "ems");
  const who = page.audience === "public" ? "" : WHO[page.audience];
  return (
    <>
      <PageHead title={signedIn ? "Нет доступа" : "Нужно войти"} />
      <EmptyState
        tone="denied"
        icon={<LockIcon strokeWidth={1.75} />}
        title={signedIn ? "Этот раздел вам закрыт" : "Раздел открывается после входа"}
        actions={
          signedIn ? (
            <Button asChild variant="secondary">
              <Link href={ems ? "/ems/home" : "/"}>{ems ? "На главную EMS" : "Открыть главную"}</Link>
            </Button>
          ) : (
            <LoginButton next={path} />
          )
        }
      >
        {signedIn
          ? `${reason ?? `Раздел открыт ${who}.`} Если доступ нужен по работе, напишите руководству.`
          : `Раздел открыт ${who}. Войдите через Discord, и сайт возьмёт ваши роли с сервера.`}
      </EmptyState>
    </>
  );
}
