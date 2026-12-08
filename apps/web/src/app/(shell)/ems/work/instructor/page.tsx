import { redirect } from "next/navigation";

/** Прежний адрес «Отчётов на повышение» (Д1): теперь это вкладка «Отчётов». Ссылки остались в Discord и закладках. */
export default function InstructorPage() {
  redirect("/ems/work/reports?kind=promotion");
}
