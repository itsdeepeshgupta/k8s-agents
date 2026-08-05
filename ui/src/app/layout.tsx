import "./globals.css";

export const metadata = {
  title: "K8s AI SRE Platform",
  description: "Autonomous AI SRE platform for Kubernetes clusters",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
