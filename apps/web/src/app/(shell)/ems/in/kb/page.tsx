import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний IN" };

export default function INKbPage() {
  return <KbSectionPage section="IN" />;
}
