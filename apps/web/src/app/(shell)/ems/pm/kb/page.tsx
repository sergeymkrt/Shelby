import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний PM" };

export default function PMKbPage() {
  return <KbSectionPage section="PM" />;
}
