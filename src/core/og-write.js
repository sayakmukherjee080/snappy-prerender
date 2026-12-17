import { ogImagePublicUrl, routeToOgImageFile, shouldGenerateOgImage } from './og-images.js';
import {
  applyOgTags,
  documentHasMetaKey,
  prepareOgMetadata,
  removeGeneratedOgTags,
  shouldApplyOgTags,
} from './og-tags.js';
import { writeBufferIfChanged } from './output.js';
import { collectPageMetaFromDocument } from './page-meta.js';

/**
 * Runs the Open Graph stage for one route: removes stale generated tags, renders
 * and writes a per-route card when needed, then fills missing OG/Twitter tags.
 * @param {{ document: object, route: string, config: object, outputDir: string, report: object, cardRenderer?: object | null }} input
 * @returns {Promise<{ changed: boolean, ogImage: object | null }>}
 */
export async function applyRouteOpenGraph({
  document,
  route,
  config,
  outputDir,
  report,
  cardRenderer = null,
}) {
  let changed = removeGeneratedOgTags(document);
  let ogImage = null;
  if (!config.ogTags.enabled || !shouldApplyOgTags(route, config.ogTags)) {
    return { changed, ogImage };
  }
  const meta = collectPageMetaFromDocument(document);
  const prepared = await prepareOgMetadata({ route, meta, config });
  const explicitImage = documentHasMetaKey(document, 'og:image');
  if (
    cardRenderer &&
    config.ogImages.enabled &&
    !explicitImage &&
    shouldGenerateOgImage(route, config.ogImages)
  ) {
    const imageFile = routeToOgImageFile(route, config.ogImages);
    const imageUrl = ogImagePublicUrl({ file: imageFile, pageUrl: prepared.url, config });
    let buffer;
    try {
      buffer = await cardRenderer.render({ route, meta, prepared });
    } catch (error) {
      throw new Error(`og image render failed: ${error.message}`);
    }
    if (config.dryRun) {
      report.files.push({
        route,
        file: imageFile,
        status: 'dry-run',
        bytes: buffer.length,
      });
    } else {
      const written = await writeBufferIfChanged({
        dir: outputDir,
        file: imageFile,
        buffer,
      });
      report.files.push({ route, ...written });
    }
    ogImage = {
      file: imageFile,
      url: imageUrl,
      width: config.ogImages.width,
      height: config.ogImages.height,
      format: config.ogImages.format,
      alt: prepared.title ?? prepared.siteName ?? route,
    };
  }
  if (
    await applyOgTags({
      document,
      route,
      config,
      meta,
      prepared,
      generatedImage: ogImage,
    })
  ) {
    changed = true;
  }
  return { changed, ogImage };
}
