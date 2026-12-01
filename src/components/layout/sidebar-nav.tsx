"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminNavItems, masterNavItems, traineeNavItems } from "./nav-items";

const STAFF_GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "Overview", hrefs: ["/dashboard", "/reports"] },
  { label: "Training", hrefs: ["/trainees", "/attendance", "/assessments", "/schedule"] },
  { label: "Administration", hrefs: ["/staff", "/audit", "/support", "/how-to-use", "/settings"] },
];

const TRAINEE_GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "Learning", hrefs: ["/portal", "/attendance", "/schedule", "/assessments"] },
  { label: "Account", hrefs: ["/profile"] },
];

export function SidebarNav({
  role,
  openTicketCount = 0,
  onNavigate,
}: {
  role: string;
  openTicketCount?: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const items =
    role === "master_admin"
      ? masterNavItems
      : role === "admin"
        ? adminNavItems
        : traineeNavItems;

  const groups = role === "master_admin" || role === "admin" ? STAFF_GROUPS : TRAINEE_GROUPS;
  const itemByHref = new Map(items.map((item) => [item.href, item]));

  return (
    <nav className="flex flex-col gap-5">
      {groups.map((group) => {
        const groupItems = group.hrefs
          .map((href) => itemByHref.get(href))
          .filter((item): item is (typeof items)[number] => Boolean(item));
        if (groupItems.length === 0) return null;

        return (
          <div key={group.label} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant/60">
              {group.label}
            </p>
            <div className="flex flex-col gap-0.5">
              {groupItems.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-150 ${
                      active
                        ? "bg-primary-container text-on-primary-container shadow-sm"
                        : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                    }`}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.href === "/support" && openTicketCount > 0 ? (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-error px-1.5 text-[11px] font-bold text-on-error tabular-nums">
                        {openTicketCount}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
