import { defineConfig } from 'astro/config';
import { CUSTOM_DOMAIN, BASE_PATH } from './src/server-constants';
import CoverImageDownloader from './src/integrations/cover-image-downloader';
import CustomIconDownloader from './src/integrations/custom-icon-downloader';
import FeaturedImageDownloader from './src/integrations/featured-image-downloader';
import PublicNotionCopier from './src/integrations/public-notion-copier';
import UnlistedRobotsHeaders from './src/integrations/unlisted-robots-headers';
import sitemap from '@astrojs/sitemap';
import {
  readUnlistedSlugs,
  shouldIncludeInSitemap,
} from './src/lib/visibility';

// The slug list is written by getAllPosts() during astro:build:start, before
// @astrojs/sitemap runs its filter at astro:build:done. Read it lazily so a
// missing file fails the build instead of publishing unlisted URLs.
let cachedUnlistedSlugs;
const loadUnlistedSlugs = () => {
  if (!cachedUnlistedSlugs) {
    cachedUnlistedSlugs = readUnlistedSlugs();
  }
  return cachedUnlistedSlugs;
};

const getSite = function () {
  if (CUSTOM_DOMAIN) {
    return new URL(BASE_PATH, `https://${CUSTOM_DOMAIN}`).toString();
  }

  if (process.env.VERCEL && process.env.VERCEL_URL) {
    return new URL(BASE_PATH, `https://${process.env.VERCEL_URL}`).toString();
  }

  if (process.env.CF_PAGES) {
    if (process.env.CF_PAGES_BRANCH !== 'main') {
      return new URL(BASE_PATH, process.env.CF_PAGES_URL).toString();
    }

    return new URL(
      BASE_PATH,
      `https://${new URL(process.env.CF_PAGES_URL).host
        .split('.')
        .slice(1)
        .join('.')}`
    ).toString();
  }

  return new URL(BASE_PATH, 'http://localhost:4321').toString();
};

// https://astro.build/config
export default defineConfig({
  site: 'https://biliotech.com/', // ここにあなたの独自ドメインを設定
  base: BASE_PATH,
  integrations: [
    CoverImageDownloader(),
    CustomIconDownloader(),
    FeaturedImageDownloader(),
    PublicNotionCopier(),
    sitemap({
      filter: (page) =>
        shouldIncludeInSitemap(page, loadUnlistedSlugs(), BASE_PATH),
    }),
    UnlistedRobotsHeaders(),
  ],
});
