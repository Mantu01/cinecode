export const PLATFORM_PRESET_IDS = [
  "youtube-1080p",
  "youtube-4k",
  "youtube-shorts",
  "tiktok",
  "instagram-reels",
  "instagram-feed-square",
  "instagram-feed-portrait",
  "instagram-post",
  "linkedin",
  "twitter",
  "vimeo-pro",
  "broadcast-sdi",
  "archival-master",
  "web-gif",
  "web-webp",
] as const;

export type PlatformPresetId = (typeof PLATFORM_PRESET_IDS)[number];
