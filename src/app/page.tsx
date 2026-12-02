import { DiscoverClient } from "@/components/runs/DiscoverClient";
import { loadPublicDiscoverRuns } from "@/lib/data/serverLoader";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialRuns = await loadPublicDiscoverRuns();
  return <DiscoverClient initialRuns={initialRuns} />;
}
