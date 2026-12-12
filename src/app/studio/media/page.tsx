import { academyBackend } from '@/lib/identity/provider';
import { typedContentPageContext } from '@/features/admin/content-review-production';
import { loadStudioMedia } from '@/features/studio/content-lists-data';
import { MediaLibraryView } from '@/features/studio/ui/content/MediaLibraryView';

type PageProps = { searchParams?: Promise<{ id?: string | string[] }> };

export default async function StudioMediaPage({ searchParams }: PageProps) {
  const context = await typedContentPageContext('content.edit', 'media.upload');
  const assets = await loadStudioMedia(context);
  const id = (await searchParams)?.id;
  const initialAssetId = assets.find(asset => asset.id === id)?.id;
  const recoveryScope = context.scope.kind === 'central' ? 'central' : `branch:${context.scope.branchId}`;
  return <MediaLibraryView initialAssetId={initialAssetId} deletionEnabled={academyBackend() === 'azure'} assets={assets} recoveryKeyPrefix={`studio:${context.actor.userId}:${recoveryScope}`} />;
}
