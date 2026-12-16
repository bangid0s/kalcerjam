import { ProjectorScreen } from "@/components/ProjectorScreen";
import { getContent } from "@/lib/cms";
import { resolveBrand } from "@/lib/brand";

// /screen: open on the venue laptop, plug into the projector, go full screen. Updates by itself.
export default async function Screen() {
  const b = resolveBrand((await getContent()).brand);
  return <ProjectorScreen logo={b.logo} logoOnLight={b.logoOnLight} logoOnLightFilter={b.logoOnLightFilter} name={b.name} />;
}
