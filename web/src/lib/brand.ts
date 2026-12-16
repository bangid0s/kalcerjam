import { defaults, type Content } from "./content";

/** Brand images with the built-in fallbacks applied: a field cleared in /admin never leaves a hole. */
export type Brand = {
  name: string;
  eventName: string;
  organizer: string;
  logo: string;
  /** Logo for light backgrounds, and whether it still needs turning black with a CSS filter. */
  logoOnLight: string;
  logoOnLightFilter: boolean;
  heroLogo: string;
  heroLogoBlack: boolean;
  heroYear: string;
  crewLogo: string;
  favicon: string;
  shareImage: string;
};

export function resolveBrand(b: Content["brand"] = defaults.brand): Brand {
  const d = defaults.brand;
  const logo = b.logo || d.logo;
  return {
    name: b.name || d.name,
    eventName: b.eventName || d.eventName,
    organizer: b.organizer || d.organizer,
    logo,
    logoOnLight: b.lightLogo || logo,
    logoOnLightFilter: !b.lightLogo,
    heroLogo: b.heroLogo || logo,
    heroLogoBlack: b.heroLogoBlack,
    heroYear: b.heroYear,
    crewLogo: b.crewLogo || d.crewLogo,
    favicon: b.faviconImage,
    shareImage: b.shareImage,
  };
}
