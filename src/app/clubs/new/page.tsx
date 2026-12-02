"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { compressImage } from "@/lib/imageCompress";
import { SINGAPORE_AREAS } from "@/lib/singaporePresets";
import type { Club, ClubJoinPolicy } from "@/lib/types";

export default function CreateClubPage() {
  const router = useRouter();
  const { repo, user, loadingUser } = useApp();

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [description, setDescription] = useState("");
  const [homeArea, setHomeArea] = useState(SINGAPORE_AREAS[0]);
  const [joinPolicy, setJoinPolicy] = useState<ClubJoinPolicy>("open");
  const [coverFile, setCoverFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdClubNeedingCover, setCreatedClubNeedingCover] = useState<Club | null>(null);

  if (loadingUser) {
    return (
      <div className="card card--padded">
        <p className="muted">Checking session...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to Create a Run Club
        </h1>
        <p className="muted" style={{ maxWidth: 440 }}>
          Sign in or select a Demo Persona to launch a local running club and schedule recurring pace groups.
        </p>
        <Link href="/auth?next=/clubs/new" className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  async function uploadAndAttachCover(club: Club, file: File) {
    const compressed = await compressImage(file);
    const uploaded = await repo.uploadMedia("club-covers", compressed.blob, {
      clubId: club.id,
    });
    await repo.clubs.updateClub(club.id, { coverImageUrl: uploaded.url });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Club name is required.");
      return;
    }

    setSubmitting(true);
    try {
      // 1. Create club first so club_members owner row exists for club-covers Storage policy
      const club = await repo.clubs.createClub({
        name: name.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        homeArea,
        city: "Singapore",
        coverImageUrl: null,
        joinPolicy,
      });

      // 2. Compress & upload cover image if chosen; retain created club if upload fails
      if (coverFile) {
        try {
          await uploadAndAttachCover(club, coverFile);
        } catch (uploadErr) {
          setCreatedClubNeedingCover(club);
          setError(
            `Club "${club.name}" was created, but cover image upload failed (${
              uploadErr instanceof Error ? uploadErr.message : "storage error"
            }). You can retry below or open your club page now.`
          );
          return;
        }
      }

      router.push(`/clubs/${club.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create club.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryCover() {
    if (!createdClubNeedingCover || !coverFile) return;
    setSubmitting(true);
    setError(null);
    try {
      await uploadAndAttachCover(createdClubNeedingCover, coverFile);
      router.push(`/clubs/${createdClubNeedingCover.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cover retry failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="stack-md" style={{ maxWidth: 680, margin: "0 auto" }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Create a Run Club</h1>
          <p className="page-subtitle">
            Build a home for weekly mass runs, assigned pacers, and neighborhood crews.
          </p>
        </div>
      </div>

      {error && <div className="banner banner--warning">{error}</div>}

      {createdClubNeedingCover ? (
        <div className="card card--padded stack-md">
          <strong>{createdClubNeedingCover.name} is live!</strong>
          <p className="muted" style={{ fontSize: 14 }}>
            Retry uploading your cover image or head straight to your new club page.
          </p>
          <div className="row-wrap">
            {coverFile && (
              <button
                type="button"
                className="btn btn--primary"
                disabled={submitting}
                onClick={() => void handleRetryCover()}
              >
                <RefreshCw size={15} /> {submitting ? "Uploading..." : "Retry Cover Upload"}
              </button>
            )}
            <Link href={`/clubs/${createdClubNeedingCover.slug}`} className="btn btn--outline">
              Go to Club Page
            </Link>
          </div>
        </div>
      ) : (
        <form className="card card--padded stack-md" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span className="field__label">Club Name</span>
            <input
              className="input"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Marina Bay Dawn Pacers"
            />
          </label>

          <label className="field">
            <span className="field__label">Short Tagline</span>
            <input
              className="input"
              maxLength={140}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g. Friendly sunrise 8K loops followed by kopi at Lau Pa Sat."
            />
          </label>

          <label className="field">
            <span className="field__label">Description</span>
            <textarea
              className="textarea"
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe typical paces, meeting spots, bag-drop logistics, and club culture..."
            />
          </label>

          <div className="form-grid-2">
            <label className="field">
              <span className="field__label">Home Area</span>
              <select
                className="select"
                value={homeArea}
                onChange={(e) => setHomeArea(e.target.value)}
              >
                {SINGAPORE_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="field__label">Membership Policy</span>
              <select
                className="select"
                value={joinPolicy}
                onChange={(e) => setJoinPolicy(e.target.value as ClubJoinPolicy)}
              >
                <option value="open">Open — anyone can join right away</option>
                <option value="approval">Approval — captains review join requests</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span className="field__label">Cover Image (optional, 16:9 recommended)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="input"
              onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
            />
            <span className="field__hint">
              Automatically resized and compressed in-browser with EXIF metadata stripped.
            </span>
          </label>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Link href="/clubs" className="btn btn--outline">
              Cancel
            </Link>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? "Creating Club..." : "Create Club"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
