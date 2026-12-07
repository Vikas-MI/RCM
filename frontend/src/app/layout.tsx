import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart RCM · MindInventory Healthcare Interoperability",
  description:
    "Enterprise Revenue Cycle Management & Insurance Eligibility Platform by MindInventory — HL7 FHIR R4",
  icons: {
    icon: [
      { url: "/mindinventory-logo-light.svg", type: "image/svg+xml" },
    ],
    shortcut: "/mindinventory-logo-light.svg",
    apple: "/mindinventory-logo-light.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className="h-full antialiased">
      <body suppressHydrationWarning className="min-h-full flex flex-col font-sans bg-[#f6f8fb] text-slate-900 selection:bg-teal-100 selection:text-teal-900">
        {children}
      </body>
    </html>
  );
}
