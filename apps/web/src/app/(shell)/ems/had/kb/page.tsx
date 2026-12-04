import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний HAD" };

export default function HADKbPage() {
  return <KbSectionPage section="HAD" />;
}
