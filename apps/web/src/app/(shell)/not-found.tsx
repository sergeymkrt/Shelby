import { Button } from "@shelby/ui/button";
import { EmptyState } from "@shelby/ui/empty-state";
import { CompassIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/shell/page-head";

export const metadata: Metadata = { title: "Страница не найдена" };

export default function NotFound() {
  return (
    <>
      <PageHead overline="404" title="Страница не найдена" />
      <EmptyState
        icon={<CompassIcon strokeWidth={1.75} />}
        title="Такой страницы нет"
        actions={
          <>
            <Button asChild>
              <Link href="/">Открыть главную</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link href="/help">Открыть помощь</Link>
            </Button>
          </>
        }
      >
        Проверьте адрес. Если вы пришли по ссылке с сайта, напишите об этом в разделе «Помощь».
      </EmptyState>
    </>
  );
}
