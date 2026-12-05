import { listFeedbackOf } from "@shelby/db/site";
import type { Metadata } from "next";
import { EditProvider } from "@/components/content/edit-provider";
import { FeedbackForm } from "@/components/feedback/feedback-form";
import { FeedbackItem } from "@/components/feedback/feedback-item";
import { HelpView } from "@/components/home/help-view";
import { PageHead } from "@/components/shell/page-head";
import { HELP } from "@/content/pages";
import { loadPageContent } from "@/lib/content";
import { getDb } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Помощь" };

const h2 = "m-0 font-display text-lg font-semibold tracking-[-0.015em]";

/**
 * А3 «Помощь»: публичная справка. Служебные инструкции — в базах знаний EMS (В5, Г6), не здесь.
 * Ниже — «Сообщить о проблеме» (замечание техадминистратору) и свои замечания с ответами.
 */
export default async function HelpPage() {
  const [content, viewer] = await Promise.all([loadPageContent(HELP), getViewer()]);
  const mine = viewer.discordId ? await listFeedbackOf(getDb(), viewer.discordId) : [];
  return (
    <EditProvider {...content}>
      <PageHead overline="А3" title="Помощь" />
      <HelpView />

      <section id="feedback" className="grid gap-3 rounded-xl border bg-card p-6">
        <h2 className={h2}>Сообщить о проблеме</h2>
        {viewer.discordId ? (
          <>
            <p className="m-0 max-w-[65ch] text-sm text-muted-foreground">
              Нашли ошибку, неточность или есть идея — напишите. С любой страницы то же самое открывает кнопка
              в шапке сайта.
            </p>
            <FeedbackForm page="" />
          </>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            Чтобы отправить замечание, войдите через Discord.
          </p>
        )}
      </section>

      {mine.length ? (
        <section className="grid gap-3">
          <h2 className={h2}>Мои замечания</h2>
          {mine.map((f) => (
            <FeedbackItem key={f.id} item={f} />
          ))}
        </section>
      ) : null}
    </EditProvider>
  );
}
