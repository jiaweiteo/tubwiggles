import type { Metadata } from "next";
import { ClubsDirectoryClient } from "@/components/clubs/ClubsDirectoryClient";
import { loadPublicClubs } from "@/lib/data/serverLoader";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Run Clubs",
  description: "Explore Singapore running clubs, weekly mass group run schedules, and pace crews.",
};

export default async function ClubsPage() {
  const initialClubs = await loadPublicClubs();
  return <ClubsDirectoryClient initialClubs={initialClubs} />;
}
