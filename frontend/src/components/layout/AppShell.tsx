"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import {
  Building2,
  ClipboardCheck,
  Compass,
  CreditCard,
  ExternalLink,
  FileText,
  History,
  LayoutDashboard,
  Menu,
  Scale,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from "lucide-react";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Overview",
    items: [
      { href: "/walkthrough", label: "Start here", icon: Compass },
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    title: "Clinical & EHR",
    items: [
      { href: "/patients", label: "Patients", icon: Users },
      // { href: "/encounters", label: "Encounters", icon: Stethoscope },
      // { href: "/insurance", label: "Insurance", icon: CreditCard },
      { href: "/documents", label: "Documents", icon: FileText },
    ],
  },
  {
    title: "Revenue Cycle",
    items: [
      { href: "/payers", label: "Payers", icon: Building2 },
      { href: "/eligibility", label: "Eligibility", icon: ShieldCheck },
      { href: "/claims", label: "Claims", icon: ClipboardCheck },
      // { href: "/denial-automation", label: "AI Claims & Denial Management", icon: Sparkles },
      { href: "/rcm-studio", label: "AI Claims Studio", icon: ClipboardCheck },
      { href: "/history", label: "Eligibility History", icon: History },
    ],
  },
  // {
  //   title: "Intelligence",
  //   items: [
  //     { href: "/policy", label: "Policy Copilot", icon: Scale },
  //     { href: "/assistant", label: "Capstone AI", icon: Sparkles },
  //   ],
  // },
];

export function AppShell({
  children,
  activeHref,
  fullWidth = false,
}: {
  children: ReactNode;
  activeHref?: string;
  fullWidth?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand Header with MindInventory Logo */}
        <div className="mb-6 border-b border-white/10 px-2 pb-4 pt-1">
          <a
            href="https://www.mindinventory.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block transition-opacity hover:opacity-90"
            title="MindInventory"
          >
            <Image
              src="/mindinventory-logo-dark.svg"
              alt="MindInventory"
              width={136}
              height={48}
              className="h-9 w-auto"
              priority
            />
          </a>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Smart RCM
            </p>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              FHIR R4
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-400">
            Healthcare Gateway
          </p>
        </div>

        {/* Grouped Navigation */}
        <nav className="space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-400/80">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = activeHref === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-all duration-150 ${
                        active
                          ? "bg-teal-500/15 text-teal-300 shadow-[inset_3px_0_0_0_#2dd4bf]"
                          : "text-slate-300 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          active
                            ? "text-teal-300"
                            : "text-slate-400 group-hover:text-slate-200"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Live Endpoint Card */}
      <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs">
        <div className="flex items-center gap-2 font-medium text-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Epic FHIR + Availity Live</span>
        </div>
        <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
          fhir.epic.com · api.availity.com
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f6f8fb] text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Midnight Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen overflow-y-auto bg-gradient-to-b from-[#0b1324] via-[#0f172a] to-[#111c33] border-r border-slate-800/80 p-4">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col overflow-y-auto bg-[#0f172a] p-4 shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-2.5 backdrop-blur-md md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <a
              href="https://www.mindinventory.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 transition-opacity hover:opacity-85"
              title="MindInventory — Healthcare & AI Engineering"
            >
              <Image
                src="/mindinventory-logo-light.svg"
                alt="MindInventory"
                width={106}
                height={38}
                className="h-7 w-auto"
                priority
              />
            </a>

            <span className="hidden sm:inline text-slate-300">|</span>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="hidden md:inline font-medium text-slate-700">
                Smart RCM Platform
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Epic FHIR R4 · Availity Live
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden md:inline-flex items-center rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600">
              fhir.epic.com
            </span>
            <Link
              href="/walkthrough"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:text-teal-700"
            >
              Architecture
            </Link>
          </div>
        </header>

        <main className={fullWidth ? "w-full flex-1 p-0" : "mx-auto w-full max-w-6xl flex-1 p-4 md:p-8"}>
          {children}
        </main>

        {/* Enterprise Footer */}
        <footer className="border-t border-slate-200/80 bg-white/80 px-4 py-5 md:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <a
                href="https://www.mindinventory.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center transition-opacity hover:opacity-85"
                title="Visit MindInventory"
              >
                <Image
                  src="/mindinventory-logo-light.svg"
                  alt="MindInventory"
                  width={106}
                  height={38}
                  className="h-7 w-auto"
                />
              </a>
              <span className="hidden sm:inline text-slate-300">·</span>
              <p className="text-xs text-slate-500">
                Smart RCM &amp; Insurance Eligibility Platform · HL7 FHIR R4 Interoperability
              </p>
            </div>

            <div className="flex items-center gap-4 text-xs text-slate-500">
              <a
                href="https://www.mindinventory.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-slate-600 transition-colors hover:text-teal-700"
              >
                <span>mindinventory.com</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <span className="text-slate-300">·</span>
              <span>© {new Date().getFullYear()} MindInventory</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
