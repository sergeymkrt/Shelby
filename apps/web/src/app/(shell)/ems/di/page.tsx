import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел DI" };

export default function DIPage() {
  return <DeptPage dept="DI" code="Г3" name="Department of Internship" />;
}
