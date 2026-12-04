import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел IN" };

export default function INPage() {
  return <DeptPage dept="IN" code="Г2" name="Internship" />;
}
