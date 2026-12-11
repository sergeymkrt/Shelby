import { EmptyState } from "@shelby/ui/empty-state";
import { SettingsIcon } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginButton } from "@/components/login-button";
import { PageHead } from "@/components/shell/page-head";
import { missingEnv } from "@/lib/env";
import { safeNext } from "@/lib/next-path";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Вход" };

/** Ошибки Better Auth в ?error= после возврата из Discord. */
function errorText(code: string | undefined): string | null {
  if (!code) return null;
  if (code === "access_denied")
    return "Вход отменён в Discord. Чтобы войти, нажмите «Войти через Discord» ещё раз.";
  return "Не получилось войти. Попробуйте ещё раз; если повторится, сообщите техадминистратору код ниже.";
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const viewer = await getViewer();
  if (viewer.access.signedIn) redirect(next);

  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  const missing = missingEnv();

  return (
    <>
      <PageHead
        title="Вход"
        lead="Сайт берёт из Discord ваш ID, имя, аватар и вашу карточку на сервере EMS: имя, Static и доступ — по нику и ролям там."
      />
      {missing.length ? (
        <EmptyState icon={<SettingsIcon strokeWidth={1.75} />} title="Вход ещё не настроен" tone="error">
          {process.env.NODE_ENV === "development"
            ? `Заполните apps/web/.env по образцу .env.example: ${missing.join(", ")}.`
            : "Сообщите техадминистратору: у сайта не заданы настройки входа."}
        </EmptyState>
      ) : (
        <section className="grid max-w-[440px] gap-4 rounded-xl border bg-card p-6">
          <h2 className="m-0 font-display text-lg font-semibold tracking-[-0.015em]">Войти через Discord</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Discord попросит разрешить сайту узнать ваше имя пользователя, аватар и ваши ник и роли на
            серверах (сайт смотрит только сервер EMS). Писать от вашего имени и видеть список ваших серверов
            сайт не сможет.
          </p>
          {error ? (
            <p
              role="alert"
              className="m-0 rounded-md border border-ems/40 bg-ems-glow px-3 py-2 text-sm text-foreground"
            >
              {errorText(error)} <span className="font-mono text-xs text-muted-foreground">{error}</span>
            </p>
          ) : null}
          <LoginButton size="lg" next={next} />
        </section>
      )}
    </>
  );
}
