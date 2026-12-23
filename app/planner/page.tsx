import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isAdminRequest } from "@/app/lib/adminAuth";
import Planner from "./Planner";
import PlannerLogin from "./PlannerLogin";

export const metadata: Metadata = {
  title: "Trip planner | Parkrating",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function PlannerPage() {
  const admin = await isAdminRequest({ cookies: await cookies() });
  return (
    <main className="w-full min-h-screen bg-[#0f172a] text-slate-200">
      {admin ? <Planner /> : <PlannerLogin />}
    </main>
  );
}
