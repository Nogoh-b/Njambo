import { notFound } from "next/navigation";
import { SystemPackAdmin } from "@/components/admin/SystemPackAdmin";
import { isAssetPackForScope } from "@/domain/assetPacks";
import { isImportedSystemPackId, isSystemAssetKey } from "@/domain/systemAssetPacks";

export const metadata = { title: "Packs d’assets système · Régie du Ter" };

export default async function SystemPacksPage({ params }: { params: Promise<{ detail?: string[] }> }) {
  const { detail = [] } = await params;
  const [packId, group, name] = detail;
  const asset = group && name ? `${group}/${name}` : undefined;
  if (![0, 1, 3].includes(detail.length)
    || (packId && !isImportedSystemPackId(packId) && !isAssetPackForScope(packId, "system", [], []))
    || (asset !== undefined && !isSystemAssetKey(asset))) notFound();
  return <SystemPackAdmin key={detail.join("/")} packId={packId} asset={asset} />;
}
