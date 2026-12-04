import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний PSID" };

export default function PSIDKbPage() {
  return <KbSectionPage section="PSID" />;
}
