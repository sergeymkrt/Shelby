import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний DI" };

export default function DIKbPage() {
  return <KbSectionPage section="DI" />;
}
