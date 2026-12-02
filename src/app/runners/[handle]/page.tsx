import type { Metadata } from "next";
import { RunnerProfileClient } from "@/components/runners/RunnerProfileClient";
import { loadPublicRunnerProfile } from "@/lib/data/serverLoader";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await params;
  const detail = await loadPublicRunnerProfile(handle);
  if (!detail) {
    return { title: `@${handle}` };
  }
  return {
    title: `${detail.profile.displayName} (@${detail.profile.handle})`,
    description: detail.profile.bio || `Runner profile for @${detail.profile.handle} on Tubwiggles.`,
  };
}

export default async function RunnerProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const detail = await loadPublicRunnerProfile(handle);
  return <RunnerProfileClient initialDetail={detail} handle={handle} />;
}
