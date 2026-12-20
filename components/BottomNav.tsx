"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  {
    href: "/today",
    label: "Today",
    icon: (
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
    ),
  },
  {
    href: "/log",
    label: "Log",
    icon: (
      <path d="M12 5v14M5 12h14M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
    ),
  },
  {
    href: "/progress",
    label: "Progress",
    icon: <path d="M3 17l6-6 4 4 8-8M21 7v5h-5" />,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: (
      <path d="M4 8h10M18 8h2M4 16h2M10 16h10M14 5.5v5M8 13.5v5" />
    ),
  },
];

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed inset-x-0 bottom-0 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto grid max-w-md grid-cols-4">
        {items.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${
                active ? "font-bold text-brand" : "text-muted"
              }`}
            >
              <span
                className={`flex h-8 w-14 items-center justify-center rounded-2xl transition ${
                  active ? "bg-brand-soft" : ""
                }`}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={active ? 2.4 : 1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {item.icon}
                </svg>
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
