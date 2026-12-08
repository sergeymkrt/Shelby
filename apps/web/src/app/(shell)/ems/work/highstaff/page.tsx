import { redirect } from "next/navigation";

/** Прежний адрес «HighStaff» (Д2): теперь это очередь в «Отчётах». Ссылки остались в Discord и закладках. */
export default function HighStaffPage() {
  redirect("/ems/work/reports");
}
