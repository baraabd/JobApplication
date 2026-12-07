import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "الفورانس | انضم إلى فريقنا الميداني",
  description: "طلب الانضمام إلى فريق الفورانس في حلب: تعرّف إلى خدماتنا، أظهر مهاراتك، واختر مناطق العمل والدوام المناسب لك.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl">
      <body className="antialiased">{children}</body>
    </html>
  );
}
