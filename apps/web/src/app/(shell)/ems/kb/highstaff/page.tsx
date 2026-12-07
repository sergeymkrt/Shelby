import type { Metadata } from "next";
import { KbSectionPage } from "@/components/kb/kb-section-page";

export const metadata: Metadata = { title: "База знаний HighStaff" };

export default function HighStaffKbPage() {
  return <KbSectionPage section="hs" />;
}
