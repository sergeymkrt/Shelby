import { canOpen } from "@shelby/core/site";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Denied } from "@/components/denied";
import { StubPage } from "@/components/stub-page";
import { findPage } from "@/lib/pages";
import { getViewer } from "@/lib/viewer";

/**
 * Заглушки разделов А–Ж из каталога (src/lib/pages.ts). Готовая страница получает свой page.tsx —
 * он важнее этого маршрута. Адрес не из каталога — 404.
 */
type Props = { params: Promise<{ path?: string[] }> };

const toPath = (path?: string[]) => "/" + (path ?? []).map(decodeURIComponent).join("/");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findPage(toPath((await params).path));
  return page ? { title: page.path === "/" ? { absolute: "Shelby" } : page.title } : {};
}

export default async function Page({ params }: Props) {
  const path = toPath((await params).path);
  const page = findPage(path);
  if (!page) notFound();
  const { access } = await getViewer();
  if (!canOpen(access, page.audience)) return <Denied page={page} signedIn={access.signedIn} path={path} />;
  return <StubPage page={page} />;
}
