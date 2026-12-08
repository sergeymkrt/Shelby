import { redirect } from "next/navigation";

/** Прежние «Инструменты EMS» (В2): всё, что там было, — в «Заявлениях» и вкладках разделов. */
export default function ToolsPage() {
  redirect("/ems/forms");
}
