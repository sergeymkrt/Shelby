import type { Metadata } from "next";
import { DeptPage } from "@/components/ems-dept/dept-page";

export const metadata: Metadata = { title: "Отдел PM" };

export default function PMPage() {
  return <DeptPage dept="PM" code="Г1" name="Paramedic" />;
}
