import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний EMS" };

export default function KbPage() {
  return <KbSectionPage section="ems" />;
}
