import Link from "next/link";
import type { Metadata } from "next";
import Resume from "@/components/Resume";
import { profile } from "@/lib/content";
import { TOUR_TIME } from "@/lib/tour";

export const metadata: Metadata = {
  title: `${profile.identity.name} · Resume`,
  description: profile.identity.tagline,
};

export default function ResumePage() {
  return (
    <main className="resume-page">
      <nav className="resume-nav">
        <Link href="/">← The city</Link>
        <Link href="/?tour">Guided tour ({TOUR_TIME})</Link>
      </nav>
      <Resume />
    </main>
  );
}
