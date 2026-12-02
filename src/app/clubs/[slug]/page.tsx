import type { Metadata } from "next";
import { Suspense } from "react";
import { ClubDetailClient } from "@/components/clubs/ClubDetailClient";
import { loadPublicClubDetail } from "@/lib/data/serverLoader";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const detail = await loadPublicClubDetail(slug);
  if (!detail) {
    return { title: "Club" };
  }
  return {
    title: detail.club.name,
    description: detail.club.tagline || `Running club in ${detail.club.homeArea} on Tubwiggles.`,
  };
}

export default async function ClubDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const detail = await loadPublicClubDetail(slug);
  return (
    <Suspense fallback={<div className="card card--padded muted">Loading club...</div>}>
      <ClubDetailClient initialDetail={detail} slug={slug} />
    </Suspense>
  );
}
