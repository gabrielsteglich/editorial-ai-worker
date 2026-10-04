export type VideoScene = {
  title: string;
  body: string;
};

export type VideoTemplate = 'editorial_astro' | 'cover_topics' | 'narrated_script';
export type VideoSceneSource = 'auto' | 'carousel' | 'reel_script' | 'article_summary';

export type RenderInput = {
  postId?: number;
  title: string;
  caption?: string;
  tiktokHookOverlay?: string;
  cta?: string;
  brand?: string;
  scenes: VideoScene[];
  hashtags?: string[];
  durationSeconds?: number;
  audioUrl?: string;
  musicUrl?: string;
  musicVolume?: number;
  template?: VideoTemplate;
  sceneSource?: VideoSceneSource;
  maxScenes?: number;
};

export type RenderJobStatus = 'queued' | 'rendering' | 'completed' | 'failed';

export type RenderJob = {
  id: string;
  status: RenderJobStatus;
  progress: number;
  input: RenderInput;
  outputUrl?: string;
  coverUrl?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

export type SocialArtFormat = 'square' | 'vertical' | 'portrait';
export type SocialArtElement = 'fire' | 'earth' | 'air' | 'water';

export type SocialArtSlide = {
  title: string;
  body: string;
  imageUrl?: string;
};

export type SocialArtInput = {
  postId?: number;
  baseImageUrl: string;
  title: string;
  subtitle?: string;
  badge?: string;
  brand?: string;
  element?: SocialArtElement;
  assetScope?: 'covers' | 'carousel' | 'all';
  formats?: SocialArtFormat[];
  template?: string;
  slides?: SocialArtSlide[];
  layout?: 'cover' | 'narrative';
  slideIndex?: number;
  slideCount?: number;
};

export type SocialArtResult = {
  squareUrl?: string;
  verticalUrl?: string;
  carouselUrls?: string[];
  template: string;
};

export type SocialArtJob = {
  id: string;
  status: RenderJobStatus;
  progress: number;
  input: SocialArtInput;
  squareUrl?: string;
  verticalUrl?: string;
  carouselUrls?: string[];
  template?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

export type WorkerJob = RenderJob | SocialArtJob;
