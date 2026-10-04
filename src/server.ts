import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import {makeCancelSignal} from '@remotion/renderer';
import {mediaDir} from './paths.js';
import {isRemoteMediaUrl} from './remote-media.js';
import {renderSocialArt, renderVideo} from './render.js';
import {ensureStorage, failInterruptedJobs, isValidJobId, readJob, updateJob, writeJob} from './storage.js';
import type {RenderInput, RenderJob, SocialArtElement, SocialArtFormat, SocialArtInput, SocialArtJob, SocialArtSlide} from './types.js';

const app = express();
const port = Number(process.env.PORT || 4788);
const host = process.env.TDDR_VIDEO_HOST || '127.0.0.1';
const apiKey = process.env.TDDR_VIDEO_API_KEY || '';
const publicBaseUrl = process.env.TDDR_VIDEO_PUBLIC_BASE_URL || `http://127.0.0.1:${port}`;
const serviceVersion = '1.0.1';
const configuredRenderTimeoutMs = Number(process.env.TDDR_VIDEO_RENDER_TIMEOUT_MS || 10 * 60 * 1000);
const renderTimeoutMs = Number.isFinite(configuredRenderTimeoutMs) && configuredRenderTimeoutMs > 0 ? configuredRenderTimeoutMs : 10 * 60 * 1000;
const configuredMediaTtlHours = Number(process.env.TDDR_VIDEO_MEDIA_TTL_HOURS || 48);
const mediaTtlMs = Number.isFinite(configuredMediaTtlHours) && configuredMediaTtlHours > 0 ? configuredMediaTtlHours * 60 * 60 * 1000 : 48 * 60 * 60 * 1000;
const configuredMediaCleanupIntervalMs = Number(process.env.TDDR_VIDEO_MEDIA_CLEANUP_INTERVAL_MS || 24 * 60 * 60 * 1000);
const mediaCleanupIntervalMs = Number.isFinite(configuredMediaCleanupIntervalMs) && configuredMediaCleanupIntervalMs > 0 ? configuredMediaCleanupIntervalMs : 24 * 60 * 60 * 1000;
const cleanupMediaExtensions = new Set(['.jpg', '.jpeg', '.png', '.mp4']);
const configuredMaxConcurrentRenders = Number(process.env.TDDR_VIDEO_MAX_CONCURRENT_RENDERS || 1);
const maxConcurrentRenders = Number.isFinite(configuredMaxConcurrentRenders)
  ? Math.max(1, Math.min(4, Math.floor(configuredMaxConcurrentRenders)))
  : 1;
const insecureExampleApiKeys = new Set(['troque-por-uma-chave-forte', 'uma-chave-interna']);

if (!['127.0.0.1', '::1', 'localhost'].includes(host.toLowerCase()) && (!apiKey || insecureExampleApiKeys.has(apiKey))) {
  throw new Error('TDDR_VIDEO_API_KEY must be configured with a private value when the worker listens outside localhost.');
}

app.use(express.json({limit: '1mb'}));

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number, message: string, onTimeout?: () => void): Promise<T> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          onTimeout?.();
          reject(new Error(message));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
};

const asyncHandler = (handler: (request: express.Request, response: express.Response) => Promise<void>): express.RequestHandler => (
  request,
  response,
  next
) => {
  void handler(request, response).catch(next);
};

const renderQueue: Array<() => Promise<void>> = [];
let activeRenders = 0;

const drainRenderQueue = () => {
  while (activeRenders < maxConcurrentRenders && renderQueue.length > 0) {
    const task = renderQueue.shift();
    if (!task) {
      return;
    }

    activeRenders += 1;
    void task()
      .catch((error: unknown) => {
        console.error('TDDR queued render failed', error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        activeRenders -= 1;
        drainRenderQueue();
      });
  }
};

const enqueueRender = (task: () => Promise<void>) => {
  renderQueue.push(task);
  drainRenderQueue();
};

const executeRenderJob = async (
  jobId: string,
  timeoutMessage: string,
  task: (cancelSignal: ReturnType<typeof makeCancelSignal>['cancelSignal']) => Promise<void>
) => {
  const {cancelSignal, cancel} = makeCancelSignal();
  const pending = Promise.resolve().then(() => task(cancelSignal));
  try {
    await withTimeout(pending, renderTimeoutMs, timeoutMessage, cancel);
  } catch (error: unknown) {
    await updateJob(jobId, {
      status: 'failed',
      progress: 1,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    // Uncancelable bundling/composition work must finish before releasing the slot.
    await pending.catch(() => undefined);
  }
};

const sanitizeRemoteUrl = (value: unknown, maxLength: number): string | null => {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }
  if (raw.length > maxLength) {
    return null;
  }

  try {
    if (!isRemoteMediaUrl(raw)) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
};

const cleanupWorkerMedia = async () => {
  const now = Date.now();
  let deleted = 0;

  try {
    const entries = await fs.readdir(mediaDir, {withFileTypes: true});
    for (const entry of entries) {
      if (!entry.isFile() || !cleanupMediaExtensions.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }

      const filePath = path.join(mediaDir, entry.name);
      try {
        const stat = await fs.stat(filePath);
        if (now - stat.mtimeMs < mediaTtlMs) {
          continue;
        }

        await fs.unlink(filePath);
        deleted += 1;
      } catch (error: unknown) {
        console.warn('TDDR media cleanup skipped file', entry.name, error instanceof Error ? error.message : String(error));
      }
    }
  } catch (error: unknown) {
    console.warn('TDDR media cleanup failed', error instanceof Error ? error.message : String(error));
    return;
  }

  if (deleted > 0) {
    console.log(`TDDR media cleanup deleted ${deleted} expired file(s).`);
  }
};

const startMediaCleanup = () => {
  const startupTimer = setTimeout(() => {
    void cleanupWorkerMedia();
  }, 5000);
  startupTimer.unref?.();

  const interval = setInterval(() => {
    void cleanupWorkerMedia();
  }, mediaCleanupIntervalMs);
  interval.unref?.();
};

const requireApiKey: express.RequestHandler = (request, response, next) => {
  if (!apiKey) {
    next();
    return;
  }

  const suppliedKey = request.header('x-tddr-video-key') || '';
  const expectedBuffer = Buffer.from(apiKey);
  const suppliedBuffer = Buffer.from(suppliedKey);
  if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    response.status(401).json({error: 'unauthorized'});
    return;
  }

  next();
};

const sanitizeInput = (raw: unknown): RenderInput | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const input = raw as Partial<RenderInput>;
  const requestedMaxScenes = Number(input.maxScenes || 5);
  const maxScenes = Number.isFinite(requestedMaxScenes)
    ? Math.max(3, Math.min(8, Math.floor(requestedMaxScenes)))
    : 5;
  const scenes = Array.isArray(input.scenes)
    ? input.scenes
        .filter((scene) => scene && typeof scene.title === 'string' && typeof scene.body === 'string')
        .map((scene) => ({
          title: String(scene.title).slice(0, 120),
          body: String(scene.body).slice(0, 320),
        }))
        .slice(0, maxScenes)
    : [];
  const allowedTemplates: NonNullable<RenderInput['template']>[] = ['editorial_astro', 'cover_topics', 'narrated_script'];
  const allowedSceneSources: NonNullable<RenderInput['sceneSource']>[] = ['auto', 'carousel', 'reel_script', 'article_summary'];
  const template = allowedTemplates.includes(input.template as NonNullable<RenderInput['template']>)
    ? input.template as NonNullable<RenderInput['template']>
    : 'editorial_astro';
  const sceneSource = allowedSceneSources.includes(input.sceneSource as NonNullable<RenderInput['sceneSource']>)
    ? input.sceneSource as NonNullable<RenderInput['sceneSource']>
    : 'auto';
  const audioUrl = sanitizeRemoteUrl(input.audioUrl, 600);
  const musicUrl = sanitizeRemoteUrl(input.musicUrl, 600);

  if (!input.title || scenes.length === 0 || null === audioUrl || null === musicUrl) {
    return null;
  }

  return {
    postId: Number.isFinite(Number(input.postId)) ? Number(input.postId) : undefined,
    title: String(input.title).slice(0, 140),
    caption: input.caption ? String(input.caption).slice(0, 900) : '',
    tiktokHookOverlay: input.tiktokHookOverlay ? String(input.tiktokHookOverlay).slice(0, 180) : '',
    cta: input.cta ? String(input.cta).slice(0, 180) : '',
    brand: input.brand ? String(input.brand).slice(0, 80) : 'Toque de Despertar',
    durationSeconds: Number.isFinite(Number(input.durationSeconds)) ? Number(input.durationSeconds) : 30,
    audioUrl,
    musicUrl,
    musicVolume: Number.isFinite(Number(input.musicVolume)) ? Math.max(0, Math.min(0.6, Number(input.musicVolume))) : 0.18,
    template,
    sceneSource,
    maxScenes,
    hashtags: Array.isArray(input.hashtags)
      ? input.hashtags.map((tag) => String(tag).slice(0, 48)).slice(0, 10)
      : [],
    scenes,
  };
};

const sanitizeSocialArtInput = (raw: unknown): SocialArtInput | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const input = raw as Partial<SocialArtInput>;
  const assetScope = ['covers', 'carousel', 'all'].includes(String(input.assetScope))
    ? String(input.assetScope) as NonNullable<SocialArtInput['assetScope']>
    : 'all';
  const requestedFormats: SocialArtFormat[] = Array.isArray(input.formats)
    ? input.formats
        .map((format) => String(format))
        .filter((format): format is SocialArtFormat => 'square' === format || 'vertical' === format)
        .slice(0, 2)
    : [];
  const hasInvalidSlideImageUrl = Array.isArray(input.slides) && input.slides.some((slide) => (
    slide && slide.imageUrl && null === sanitizeRemoteUrl(slide.imageUrl, 900)
  ));
  const requestedSlides: SocialArtSlide[] = Array.isArray(input.slides)
    ? input.slides
        .filter((slide) => slide && typeof slide.title === 'string' && typeof slide.body === 'string')
        .map((slide) => ({
          title: String(slide.title).replace(/\s+/g, ' ').trim().slice(0, 220),
          body: String(slide.body).replace(/\s+/g, ' ').trim().slice(0, 520),
          imageUrl: slide.imageUrl ? sanitizeRemoteUrl(slide.imageUrl, 900) || undefined : undefined,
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
  const baseImageUrl = sanitizeRemoteUrl(input.baseImageUrl, 900);

  if (!baseImageUrl || !input.title || hasInvalidSlideImageUrl) {
    return null;
  }

  if ((assetScope === 'carousel' || assetScope === 'all') && slides.length === 0 && formats.length === 0) {
    return null;
  }

  if (assetScope === 'carousel' && slides.length === 0) {
    return null;
  }

  return {
    postId: Number.isFinite(Number(input.postId)) ? Number(input.postId) : undefined,
    baseImageUrl,
    title: String(input.title).replace(/\s+/g, ' ').trim().slice(0, 220),
    subtitle: input.subtitle ? String(input.subtitle).replace(/\s+/g, ' ').trim().slice(0, 520) : '',
    badge: input.badge ? String(input.badge).slice(0, 60) : 'Astrologia',
    brand: input.brand ? String(input.brand).slice(0, 80) : 'Toque de Despertar',
    element,
    assetScope,
    formats,
    template: input.template ? String(input.template).slice(0, 80) : 'editorial-cover-v1',
    slides,
  };
};

app.get('/health', requireApiKey, asyncHandler(async (_request, response) => {
  try {
    await ensureStorage();
    response.json({
      ok: true,
      service: 'tddr-video-renderer',
      version: serviceVersion,
      publicBaseUrl,
      authRequired: Boolean(apiKey),
      renderTimeoutMs,
      renderQueue: {
        active: activeRenders,
        queued: renderQueue.length,
        maxConcurrent: maxConcurrentRenders,
      },
      capabilities: {
        video: true,
        socialArt: true,
        socialCarousel: true,
        asyncJobs: true,
        staticMedia: true,
      },
      storage: {
        ok: true,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    response.status(500).json({
      ok: false,
      service: 'tddr-video-renderer',
      version: serviceVersion,
      publicBaseUrl,
      authRequired: Boolean(apiKey),
      renderTimeoutMs,
      storage: {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      },
      checkedAt: new Date().toISOString(),
    });
  }
}));

app.use('/media', express.static(mediaDir, {
  immutable: true,
  maxAge: '30d',
}));

app.post('/render', requireApiKey, asyncHandler(async (request, response) => {
  const input = sanitizeInput(request.body);
  if (!input) {
    response.status(400).json({error: 'invalid_render_input'});
    return;
  }

  await ensureStorage();
  const now = new Date().toISOString();
  const job: RenderJob = {
    id: crypto.randomUUID(),
    status: 'queued',
    progress: 0,
    input,
    createdAt: now,
    updatedAt: now,
  };

  await writeJob(job);
  response.status(202).json(job);

  enqueueRender(() => executeRenderJob(
    job.id,
    'video_render_timeout',
    (cancelSignal) => renderVideo(job.id, input, publicBaseUrl, cancelSignal)
  ));
}));

app.post('/social-art', requireApiKey, asyncHandler(async (request, response) => {
  const input = sanitizeSocialArtInput(request.body);
  if (!input) {
    response.status(400).json({error: 'invalid_social_art_input'});
    return;
  }

  await ensureStorage();
  const now = new Date().toISOString();
  const job: SocialArtJob = {
    id: crypto.randomUUID(),
    status: 'queued',
    progress: 0,
    input,
    template: input.template || 'editorial-cover-v1',
    createdAt: now,
    updatedAt: now,
  };

  await writeJob(job);
  response.status(202).json(job);

  enqueueRender(() => executeRenderJob(
    job.id,
    'social_art_render_timeout',
    async (cancelSignal) => {
      await updateJob(job.id, {status: 'rendering', progress: 0.05});
      const result = await renderSocialArt(job.id, input, publicBaseUrl, cancelSignal);
      await updateJob(job.id, {
        status: 'completed',
        progress: 1,
        squareUrl: result.squareUrl,
        verticalUrl: result.verticalUrl,
        carouselUrls: result.carouselUrls,
        template: result.template,
      });
    }
  ));
}));

app.get('/jobs/:id', requireApiKey, asyncHandler(async (request, response) => {
  if (!isValidJobId(request.params.id)) {
    response.status(400).json({error: 'invalid_job_id'});
    return;
  }

  const job = await readJob(request.params.id);
  if (!job) {
    response.status(404).json({error: 'job_not_found'});
    return;
  }

  response.json(job);
}));

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  console.error('TDDR request failed', error instanceof Error ? error.message : String(error));
  if (!response.headersSent) {
    response.status(500).json({error: 'internal_server_error'});
  }
});

await ensureStorage();
await failInterruptedJobs();
startMediaCleanup();
app.listen(port, host, () => {
  console.log(`TDDR video renderer listening on http://${host}:${port}`);
});
