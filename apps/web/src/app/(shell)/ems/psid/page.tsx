import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел PSID" };

export default function PSIDPage() {
  return <DeptPage dept="PSID" code="Г4" name="PSID" />;
}
