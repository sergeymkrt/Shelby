import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел DI" };

export default function DIPage() {
  return <DeptPage dept="DI" name="Department of Internship" />;
}
