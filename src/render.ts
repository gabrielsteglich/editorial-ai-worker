import path from 'node:path';
import {bundle} from '@remotion/bundler';
import {renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import type {CancelSignal} from '@remotion/renderer';
import {mediaDir, remotionEntry} from './paths.js';
import {ensureStorage, readJob, updateJob} from './storage.js';
import {prepareMediaUrls} from './remote-media.js';
import type {RenderInput, SocialArtElement, SocialArtFormat, SocialArtInput, SocialArtResult, SocialArtSlide, VideoSceneSource, VideoTemplate} from './types.js';

const compositionId = 'AstroSocialVideo';
const socialArtCompositionIds: Record<SocialArtFormat, string> = {
  square: 'SocialArtSquare',
  vertical: 'SocialArtVertical',
  portrait: 'SocialArtPortrait',
};
const configuredCarouselConcurrency = Number(process.env.TDDR_SOCIAL_ART_CAROUSEL_CONCURRENCY || 2);
const carouselRenderConcurrency = Number.isFinite(configuredCarouselConcurrency)
  ? Math.max(1, Math.min(4, Math.floor(configuredCarouselConcurrency)))
  : 2;

const webpackOverride = (config: any) => ({
  ...config,
  resolve: {
    ...(config.resolve || {}),
    extensionAlias: {
      ...(config.resolve?.extensionAlias || {}),
      '.js': ['.js', '.ts', '.tsx'],
    },
  },
});

let serveUrlPromise: Promise<string> | undefined;

const getServeUrl = async () => {
  if (!serveUrlPromise) {
    serveUrlPromise = bundle({
      entryPoint: remotionEntry,
      webpackOverride,
    }).catch((error: unknown) => {
      serveUrlPromise = undefined;
      throw error;
    });
  }

  return serveUrlPromise;
};

const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>
) => {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let stopped = false;
  const workerCount = Math.min(limit, items.length);

  const settled = await Promise.allSettled(Array.from({length: workerCount}, async () => {
    while (!stopped) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) {
        break;
      }

      try {
        results[index] = await mapper(items[index], index);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  }));
  const failure = settled.find((result) => result.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;

  return results;
};

const normalizeInput = (input: RenderInput): RenderInput => {
  const maxScenes = Math.max(3, Math.min(8, Number(input.maxScenes || 5)));
  const scenes = Array.isArray(input.scenes)
    ? input.scenes
        .filter((scene) => scene && typeof scene.title === 'string' && typeof scene.body === 'string')
        .slice(0, maxScenes)
    : [];
  const template = ['editorial_astro', 'cover_topics', 'narrated_script'].includes(String(input.template))
    ? input.template as VideoTemplate
    : 'editorial_astro';
  const sceneSource = ['auto', 'carousel', 'reel_script', 'article_summary'].includes(String(input.sceneSource))
    ? input.sceneSource as VideoSceneSource
    : 'auto';

  return {
    title: input.title || 'Céu do momento',
    caption: input.caption || '',
    tiktokHookOverlay: input.tiktokHookOverlay || '',
    cta: input.cta || 'Calcule seu mapa astral gratuito',
    brand: input.brand || 'Toque de Despertar',
    durationSeconds: Math.max(15, Math.min(45, Number(input.durationSeconds || 30))),
    hashtags: Array.isArray(input.hashtags) ? input.hashtags.slice(0, 8) : [],
    postId: input.postId,
    audioUrl: input.audioUrl || '',
    musicUrl: input.musicUrl || '',
    musicVolume: Math.max(0, Math.min(0.6, Number(input.musicVolume ?? 0.18))),
    template,
    sceneSource,
    maxScenes,
    scenes: scenes.length > 0 ? scenes : [{title: input.title || 'Céu do momento', body: input.caption || ''}],
  };
};

const cancellationCheck = (cancelSignal?: CancelSignal) => {
  let cancelled = false;
  cancelSignal?.(() => {cancelled = true;});
  return () => {
    if (cancelled) throw new Error('render_cancelled');
  };
};

export const renderVideo = async (jobId: string, input: RenderInput, publicBaseUrl: string, cancelSignal?: CancelSignal) => {
  await updateJob(jobId, {status: 'rendering', progress: 0.02});
  const media = await prepareMediaUrls([
    {url: input.audioUrl || '', kind: 'audio'},
    {url: input.musicUrl || '', kind: 'audio'},
  ], cancelSignal);
  try {
    await renderPreparedVideo(jobId, {...input, audioUrl: media.url(input.audioUrl || ''), musicUrl: media.url(input.musicUrl || '')}, publicBaseUrl, cancelSignal);
  } finally {
    await media.close();
  }
};

const renderPreparedVideo = async (jobId: string, input: RenderInput, publicBaseUrl: string, cancelSignal?: CancelSignal) => {
  const checkCancelled = cancellationCheck(cancelSignal);
  checkCancelled();
  await ensureStorage();
  const normalizedInput = normalizeInput(input);
  await updateJob(jobId, {status: 'rendering', progress: 0.05});

  const serveUrl = await getServeUrl();
  checkCancelled();

  const composition = await selectComposition({
    serveUrl,
    id: compositionId,
    inputProps: normalizedInput,
  });
  checkCancelled();

  const outputLocation = path.join(mediaDir, `${jobId}.mp4`);
  const coverLocation = path.join(mediaDir, `${jobId}.jpg`);

  await renderStill({
    composition,
    serveUrl,
    inputProps: normalizedInput,
    output: coverLocation,
    frame: 45,
    imageFormat: 'jpeg',
    jpegQuality: 90,
    cancelSignal,
  });

  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    outputLocation,
    inputProps: normalizedInput,
    crf: 18,
    imageFormat: 'jpeg',
    jpegQuality: 88,
    concurrency: '50%',
    cancelSignal,
    onProgress: ({progress}) => {
      void updateJob(jobId, {progress: Math.max(0.05, Math.min(0.98, progress))})
        .catch(() => console.warn('TDDR could not persist video progress', jobId));
    },
  });

  const base = publicBaseUrl.replace(/\/$/, '');
  const currentJob = await readJob(jobId);
  if (currentJob?.status === 'failed') {
    return;
  }

  await updateJob(jobId, {
    status: 'completed',
    progress: 1,
    outputUrl: `${base}/media/${jobId}.mp4`,
    coverUrl: `${base}/media/${jobId}.jpg`,
  });
};

const normalizeSocialArtInput = (input: SocialArtInput): SocialArtInput => {
  const assetScope = ['covers', 'carousel', 'all'].includes(String(input.assetScope))
    ? input.assetScope
    : 'all';
  const requestedFormats: SocialArtFormat[] = Array.isArray(input.formats) && input.formats.length > 0
    ? input.formats.filter((format): format is SocialArtFormat => 'square' === format || 'vertical' === format || 'portrait' === format)
    : [];
  const requestedSlides: SocialArtSlide[] = Array.isArray(input.slides)
    ? input.slides
        .filter((slide) => slide && typeof slide.title === 'string' && typeof slide.body === 'string')
        .map((slide) => ({
          title: String(slide.title).replace(/\s+/g, ' ').trim().slice(0, 220),
          body: String(slide.body).replace(/\s+/g, ' ').trim().slice(0, 520),
          imageUrl: slide.imageUrl ? String(slide.imageUrl).slice(0, 900) : undefined,
        }))
        .slice(0, 10)
    : [];
  const formats: SocialArtFormat[] = assetScope === 'carousel'
    ? []
    : requestedFormats.length > 0
      ? Array.from(new Set(requestedFormats))
      : ['square', 'vertical'];
  const slides: SocialArtSlide[] = assetScope === 'covers'
    ? []
    : requestedSlides;
  const element = ['fire', 'earth', 'air', 'water'].includes(String(input.element))
    ? input.element as SocialArtElement
    : undefined;

  return {
    postId: input.postId,
    baseImageUrl: input.baseImageUrl,
    title: input.title || 'Céu do momento',
    subtitle: input.subtitle || '',
    badge: input.badge || 'Astrologia',
    brand: input.brand || 'Toque de Despertar',
    element,
    assetScope,
    formats,
    template: input.template || 'editorial-cover-v1',
    slides,
    layout: input.layout || 'cover',
    slideIndex: Number(input.slideIndex || 0),
    slideCount: Number(input.slideCount || slides.length || 1),
  };
};

export const renderSocialArt = async (jobId: string, input: SocialArtInput, publicBaseUrl: string, cancelSignal?: CancelSignal): Promise<SocialArtResult> => {
  const media = await prepareMediaUrls([
    {url: input.baseImageUrl, kind: 'image'},
    ...(input.slides || []).map((slide) => ({url: slide.imageUrl || '', kind: 'image' as const})),
  ], cancelSignal);
  try {
    return await renderPreparedSocialArt(jobId, {
      ...input,
      baseImageUrl: media.url(input.baseImageUrl),
      slides: input.slides?.map((slide) => ({...slide, imageUrl: slide.imageUrl ? media.url(slide.imageUrl) : undefined})),
    }, publicBaseUrl, cancelSignal);
  } finally {
    await media.close();
  }
};

const renderPreparedSocialArt = async (jobId: string, input: SocialArtInput, publicBaseUrl: string, cancelSignal?: CancelSignal): Promise<SocialArtResult> => {
  const checkCancelled = cancellationCheck(cancelSignal);
  checkCancelled();
  await ensureStorage();
  const normalizedInput = normalizeSocialArtInput(input);
  const serveUrl = await getServeUrl();
  checkCancelled();

  const result: SocialArtResult = {
    template: normalizedInput.template || 'editorial-cover-v1',
  };

  for (const format of normalizedInput.formats || []) {
    checkCancelled();
    const composition = await selectComposition({
      serveUrl,
      id: socialArtCompositionIds[format],
      inputProps: {...normalizedInput, format},
    });
    checkCancelled();
    const extension = 'jpg';
    const outputLocation = path.join(mediaDir, `${jobId}-${format}.${extension}`);
    const imageFormat = 'jpeg';

    await renderStill({
      composition,
      serveUrl,
      inputProps: {...normalizedInput, format},
      output: outputLocation,
      frame: 0,
      imageFormat,
      jpegQuality: 90,
      cancelSignal,
    });

    const base = publicBaseUrl.replace(/\/$/, '');
    if ('square' === format) {
      result.squareUrl = `${base}/media/${jobId}-${format}.${extension}`;
    }
    if ('vertical' === format) {
      result.verticalUrl = `${base}/media/${jobId}-${format}.${extension}`;
    }
  }

  const slides = normalizedInput.slides || [];
  if (slides.length > 0) {
    const base = publicBaseUrl.replace(/\/$/, '');
    result.carouselUrls = await mapWithConcurrency(slides, carouselRenderConcurrency, async (slide, index) => {
      checkCancelled();
      const outputLocation = path.join(mediaDir, `${jobId}-carousel-${index + 1}.jpg`);
      const slideInput: SocialArtInput & {format: 'portrait'} = {
        ...normalizedInput,
        format: 'portrait',
        layout: 'narrative',
        slideIndex: index,
        slideCount: slides.length,
        baseImageUrl: slide.imageUrl || normalizedInput.baseImageUrl,
        title: slide.title,
        subtitle: slide.body,
      };
      const composition = await selectComposition({
        serveUrl,
        id: socialArtCompositionIds.portrait,
        inputProps: slideInput,
      });
      checkCancelled();

      await renderStill({
        composition,
        serveUrl,
        inputProps: slideInput,
        output: outputLocation,
        frame: 0,
        imageFormat: 'jpeg',
        jpegQuality: 90,
        cancelSignal,
      });
      return `${base}/media/${jobId}-carousel-${index + 1}.jpg`;
    });
  }

  return result;
};

if (process.argv[1]?.endsWith('render.ts') || process.argv[1]?.endsWith('render.js')) {
  const raw = process.env.TDDR_VIDEO_INPUT_JSON;
  const jobId = process.env.TDDR_VIDEO_JOB_ID || `manual-${Date.now()}`;
  const publicBaseUrl = process.env.TDDR_VIDEO_PUBLIC_BASE_URL || 'http://127.0.0.1:4788';
  if (!raw) {
    throw new Error('TDDR_VIDEO_INPUT_JSON is required');
  }
  await renderVideo(jobId, JSON.parse(raw) as RenderInput, publicBaseUrl);
}
