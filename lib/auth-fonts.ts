// Display faces used only by the auth split-screen marquee. Kept in their own
// module (no "use client") so next/font stays at module scope and each face is
// self-hosted at build time.
import {
  Archivo_Black,
  Bebas_Neue,
  Instrument_Serif,
  JetBrains_Mono,
  Playfair_Display,
  Space_Grotesk,
} from "next/font/google";

export const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["600"],
  style: ["italic"],
});
export const bebas = Bebas_Neue({ subsets: ["latin"], weight: ["400"] });
export const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["500"] });
export const instrumentSerif = Instrument_Serif({ subsets: ["latin"], weight: ["400"] });
export const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["700"] });
export const archivoBlack = Archivo_Black({ subsets: ["latin"], weight: ["400"] });
