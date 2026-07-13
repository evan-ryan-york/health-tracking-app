import type { ReactNode } from "react";

export function Card({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "li";
}) {
  return (
    <Tag className={`rounded-card-lg border border-line bg-surface ${className}`}>{children}</Tag>
  );
}

export function CardTitle({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`display-tight text-[17px] font-bold ${className}`}>{children}</div>
  );
}
