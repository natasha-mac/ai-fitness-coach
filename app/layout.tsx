import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import ThemeController from "@/components/ThemeController";

// Poppins — geometric and crisp (client pick for the Berry Bloom refresh).
const poppins = Poppins({
  variable: "--font-app",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Coach",
  description: "Your personal AI fitness coach",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Coach",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  // A single meta the theme script updates by IST time (light #fff5fa / dark #1b1419).
  themeColor: "#fff5fa",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Sets the theme before first paint so there's no flash — mirrors lib/theme
// (light 08:00–21:00 IST, dark otherwise).
const THEME_INIT = `(function(){try{var h=parseInt(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(new Date()),10);var d=h<8||h>=21;document.documentElement.classList.toggle('dark',d);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',d?'#1b1419':'#fff5fa');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${poppins.variable} h-full antialiased`}
    >
      <body className="min-h-dvh">
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
        <ThemeController />
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
