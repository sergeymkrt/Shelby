import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел HAD" };

export default function HADPage() {
  return <DeptPage dept="HAD" code="Г5" name="HAD" />;
}
