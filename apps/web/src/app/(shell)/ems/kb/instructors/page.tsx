import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний инструкторов" };

export default function InstructorsKbPage() {
  return <KbSectionPage section="inst" />;
}
