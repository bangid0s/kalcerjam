import { AdminApp } from "@/components/admin/AdminApp";
import { getContent } from "@/lib/cms";
import { resolveBrand } from "@/lib/brand";

export default async function AdminPage() {
  const b = resolveBrand((await getContent()).brand);
  return <AdminApp logo={b.logo} logoOnLight={b.logoOnLight} logoOnLightFilter={b.logoOnLightFilter} />;
}
