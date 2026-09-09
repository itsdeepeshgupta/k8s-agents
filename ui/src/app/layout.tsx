import { Inter } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/layout/AppShell";
import { ClusterProvider } from "@/lib/ClusterContext";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata = {
  title: "KubeAssist — AI SRE Platform",
  description: "AI-first Kubernetes SRE operations platform",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${inter.variable}`}>
      <body className="bg-background font-sans text-text-primary">
        <ClusterProvider>
          <AppShell>{children}</AppShell>
        </ClusterProvider>
      </body>
    </html>
  );
}
