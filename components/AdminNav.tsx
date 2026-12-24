"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  Users,
  MessageSquare,
  GraduationCap,
  Trash2,
} from "lucide-react";

const links = [
  {
    href: "/admin",
    label: "Dashboard",
    icon: LayoutDashboard,
  },
   {
    href: "/admin/users",
    label: "Users",
    icon: Users,
  },
  {
    href: "/admin/teams",
    label: "Teams",
    icon: ClipboardList,
  },
  {
    href: "/admin/activity",
    label: "Activity",
    icon: BarChart3,
  },
  {
    href: "/admin/learning",
    label: "Learning",
    icon: GraduationCap,
  },
  {
    href: "/admin/learning/progress",
    label: "Student Progress",
    icon: BarChart3,
  },
  {
  href: "/admin/feedback",
  label: "Feedback",
  icon: MessageSquare,
  },
  {
    href: "/admin/deleted-images",
    label: "Deleted Images",
    icon: Trash2,
  },
  {
    href: "/admin/deleted-meeting-notes",
    label: "Deleted Meeting Notes",
    icon: Trash2,
  },
];

export default function AdminNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap gap-3">
      {links.map((link) => {
        const Icon = link.icon;

        const isActive =
          link.href === "/admin"
            ? pathname === "/admin"
            : link.href === "/admin/learning"
              ? pathname.startsWith(link.href) && !pathname.startsWith("/admin/learning/progress")
              : pathname.startsWith(link.href);

        return (
          <Link
            key={link.href}
            href={link.href}
            className={
              isActive
                ? "inline-flex items-center gap-2 rounded-xl bg-[#1C1F23] px-4 py-2 font-semibold text-white shadow-sm transition"
                : "inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold text-[#1C1F23] shadow-sm transition hover:bg-[#E8F6FF]"
            }
          >
            <Icon size={18} />
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
