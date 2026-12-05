import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { saveUserToDatabase } from "@/lib/user-actions";
import { isAdminEmail } from "@/lib/admin-config";
import { getTeamAccessNotice } from "@/lib/team-access";

export const runtime = 'edge';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session) {
    redirect("/auth/signin");
  }

  // Save user to database when they access the dashboard
  try {
    await saveUserToDatabase();
  } catch (error) {
    console.error("Failed to save user to database:", error);
    // Continue even if database save fails
  }

  const isAdmin = isAdminEmail(session.user.email)
  let teamNotice: string | null = null
  try {
    teamNotice = await getTeamAccessNotice(session.user.id, session.user.email)
  } catch (error) {
    console.error("Failed to load team access:", error)
  }

  return <DashboardClient session={session} isAdmin={isAdmin} teamNotice={teamNotice}>{children}</DashboardClient>
}


