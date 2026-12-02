import type { Metadata } from "next";
import { RunDetailClient } from "@/components/runs/RunDetailClient";
import { loadPublicRunDetail } from "@/lib/data/serverLoader";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await loadPublicRunDetail(id);
  if (!detail) {
    return { title: "Run Details" };
  }
  return {
    title: detail.run.title,
    description: `${detail.run.distanceKm.toFixed(1)} km run in ${detail.run.area} on Tubwiggles.`,
  };
}

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await loadPublicRunDetail(id);
  return <RunDetailClient initialDetail={detail} idOrSlug={id} />;
}
