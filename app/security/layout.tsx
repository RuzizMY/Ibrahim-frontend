"use client";

// Security's pages are listed in the sidebar (Security section), so the section
// carries no tab row of its own.
export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full min-h-0 w-full overflow-y-auto">{children}</div>;
}
