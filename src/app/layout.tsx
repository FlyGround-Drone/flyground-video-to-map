import { preferences } from "@/i18n/request";
import { PreferencesProvider } from "@/components/preferences";
import localFont from "next/font/local";
import "./globals.css";
import "./site.css";
import "./preferences.css";
import "@/components/studio/studio.css";
const manrope = localFont({
  src: "./manrope.woff2",
  weight: "400 800",
  display: "swap",
  variable: "--font-manrope",
});
export async function generateMetadata() {
  const { messages } = await preferences();
  return { title: messages.siteTitle, description: messages.siteDescription };
}
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const initial = await preferences();
  return (
    <html lang={initial.locale} className={manrope.variable}>
      <body>
        <PreferencesProvider initial={initial}>
          {children}
        </PreferencesProvider>
      </body>
    </html>
  );
}
