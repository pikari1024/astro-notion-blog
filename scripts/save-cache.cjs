const fs = require('fs')
const path = require('path')
const {
  publishNotionCache,
  readUnlistedPageIds,
} = require('./public-notion-cache.cjs')

const CACHE_DIR = path.join(__dirname, '../node_modules/.astro/notion-cache')
const DIST_CACHE_DIR = path.join(__dirname, '../dist/notion-cache')

if (!fs.existsSync(CACHE_DIR)) {
  console.log('No cache found to save.')
  return
}

// dist/ is deployed. Keep unlisted page bodies and their ids out of it.
// The local cache in node_modules is unchanged so the build can still render
// those pages.
const unlistedPageIds = readUnlistedPageIds()
const { copied, omitted } = publishNotionCache({
  cacheDir: CACHE_DIR,
  distDir: DIST_CACHE_DIR,
  unlistedPageIds,
})
console.log(
  `Saved cache to dist/notion-cache. Copied ${copied.length} file(s), omitted ${omitted.length} unlisted file(s).`
)
