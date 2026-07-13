"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Dashboard" },
  { href: "/reports", label: "Reports" },
  { href: "/profile", label: "Profile" },
] as const;

export function Header() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-[rgba(246,241,231,0.88)] backdrop-blur-[10px]">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-5 px-[22px] py-3.5">
        <Link href="/" className="flex items-center gap-[11px] text-ink hover:text-ink">
          <span className="flex size-[34px] items-center justify-center rounded-[11px] bg-accent shadow-[0_2px_0_var(--color-accent-dark)]">
            <span className="size-[15px] rounded-full border-[3px] border-page" />
          </span>
          <span className="display-tight text-xl font-bold">Macro Estimate</span>
        </Link>

        <nav aria-label="Main" className="ml-auto flex flex-wrap gap-1">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-[10px] px-[15px] py-2 text-sm font-semibold ${
                  active
                    ? "bg-ink text-white hover:text-white"
                    : "bg-transparent text-muted hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
