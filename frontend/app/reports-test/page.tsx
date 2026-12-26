import { redirect } from "next/navigation";

export default function ReportsTestPage() {
  redirect("/?view=report_unified");
}
