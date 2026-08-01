import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ANGUZU | Lugbarati AI",
  description: "ANGUZU ovu AI aza Lugbarati alatararu.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="lgg" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{const s=JSON.parse(localStorage.getItem('anguzu-settings')||'{}');document.documentElement.dataset.theme=s.theme||'system';document.documentElement.dataset.compact=String(Boolean(s.compact))}catch(e){document.documentElement.dataset.theme='system'}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
