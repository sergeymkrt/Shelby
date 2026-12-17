import { EMS_ENABLED } from "@shelby/core/site";
import { notFound } from "next/navigation";
import type * as React from "react";

/** EMS-часть сайта выключена (`EMS_ENABLED`): адреса раздела — 404. */
export default function EmsOnlyLayout({ children }: { children: React.ReactNode }) {
  if (!EMS_ENABLED) notFound();
  return children;
}
