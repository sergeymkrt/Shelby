import type { SiteAudience } from "@shelby/core/site";
import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { LockIcon } from "lucide-react";
import Link from "next/link";
import { PageHead } from "@/components/shell/page-head";
import { loginHref } from "@/lib/next-path";
import type { SitePage } from "@/lib/pages";

const WHO: Record<Exclude<SiteAudience, "public">, string> = {
  "signed-in": "всем, кто вошёл",
  ems: "сотрудникам EMS",
  "ems-staff": "сотрудникам EMS с нужной ролью",
  family: "участникам семьи",
  admin: "техническим администраторам",
};

/** «Нет доступа»: гостю — войти, вошедшему — кому открыт раздел. Название раздела не раскрываем. */
export function Denied({ page, signedIn, path }: { page: SitePage; signedIn: boolean; path: string }) {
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
              <Link href="/">Открыть главную</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link href={loginHref(path)}>Войти через Discord</Link>
            </Button>
          )
        }
      >
        {signedIn
          ? `Раздел открыт ${who}. Если доступ нужен по работе, напишите руководству.`
          : `Раздел открыт ${who}. Войдите через Discord, и сайт возьмёт ваши роли с сервера.`}
      </EmptyState>
    </>
  );
}
