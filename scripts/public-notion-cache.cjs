const fs = require('fs')
const path = require('path')

const UNLISTED_PAGE_IDS_RELATIVE =
  'node_modules/.cache/astro-notion-blog/unlisted-page-ids.json'

function unlistedPageIdsFile(cwd = process.cwd()) {
  return path.join(cwd, UNLISTED_PAGE_IDS_RELATIVE)
}

function writeUnlistedPageIds(pageIds, filePath = unlistedPageIdsFile()) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const unique = [
    ...new Set(pageIds.filter((id) => typeof id === 'string' && id.length > 0)),
  ].sort()
  fs.writeFileSync(filePath, `${JSON.stringify(unique)}\n`)
}

function unlistedIdsFromDatabasePages(results) {
  return results
    .filter((result) => {
      const unlisted = result && result.properties && result.properties.Unlisted
      return Boolean(unlisted && unlisted.checkbox === true && result.id)
    })
    .map((result) => result.id)
}

function readUnlistedPageIds(filePath = unlistedPageIdsFile()) {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Unlisted page id list was not written (${filePath}). Refusing to publish the Notion block cache.`
    )
  }
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (err) {
    throw new Error(
      `Unlisted page id list is invalid (${filePath}): ${err instanceof Error ? err.message : String(err)}`
    )
  }
  if (!Array.isArray(parsed) || parsed.some((id) => typeof id !== 'string')) {
    throw new Error(`Unlisted page id list is invalid (${filePath}).`)
  }
  return new Set(parsed)
}

function publicCacheMetadata(meta, unlistedPageIds) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new Error('Notion cache metadata is invalid.')
  }
  const next = {}
  for (const [key, value] of Object.entries(meta)) {
    if (key !== 'version' && unlistedPageIds.has(key)) continue
    next[key] = value
  }
  return next
}

// Page JSON lists child blocks. Nested bodies live in <block-id>.json.
// Follow only block ids, not page mentions, so a link to a public page
// does not drop that page from the deployed cache.
function collectUnlistedCacheIds(cacheDir, pageIds) {
  const excluded = new Set()
  const queue = [...pageIds]
  while (queue.length > 0) {
    const id = queue.shift()
    if (!id || excluded.has(id)) continue
    excluded.add(id)
    const filePath = path.join(cacheDir, `${id}.json`)
    if (!fs.existsSync(filePath)) continue
    let blocks
    try {
      blocks = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    } catch {
      continue
    }
    if (!Array.isArray(blocks)) continue
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue
      if (typeof block.id === 'string') queue.push(block.id)
      const syncedFrom = block.synced_block && block.synced_block.synced_from
      if (syncedFrom && typeof syncedFrom.block_id === 'string') {
        queue.push(syncedFrom.block_id)
      }
    }
  }
  return excluded
}

function publishNotionCache({ cacheDir, distDir, unlistedPageIds }) {
  if (!fs.existsSync(cacheDir)) {
    return { copied: [], omitted: [] }
  }
  fs.mkdirSync(distDir, { recursive: true })
  const excluded = collectUnlistedCacheIds(cacheDir, unlistedPageIds)
  const copied = []
  const omitted = []

  for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
    if (entry.name === 'notion-cache-meta.json') continue
    const src = path.join(cacheDir, entry.name)
    const dest = path.join(distDir, entry.name)
    const id = entry.name.endsWith('.json') ? entry.name.slice(0, -'.json'.length) : ''
    if (id && excluded.has(id)) {
      omitted.push(entry.name)
      if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true })
      continue
    }
    fs.cpSync(src, dest, { recursive: true })
    copied.push(entry.name)
  }

  for (const name of fs.readdirSync(distDir)) {
    if (!name.endsWith('.json') || name === 'notion-cache-meta.json') continue
    const id = name.slice(0, -'.json'.length)
    if (!excluded.has(id)) continue
    fs.rmSync(path.join(distDir, name), { recursive: true, force: true })
    if (!omitted.includes(name)) omitted.push(name)
  }

  const metaPath = path.join(cacheDir, 'notion-cache-meta.json')
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
    fs.writeFileSync(
      path.join(distDir, 'notion-cache-meta.json'),
      `${JSON.stringify(publicCacheMetadata(meta, unlistedPageIds), null, 2)}\n`
    )
  }

  return { copied, omitted }
}

module.exports = {
  UNLISTED_PAGE_IDS_RELATIVE,
  unlistedPageIdsFile,
  writeUnlistedPageIds,
  unlistedIdsFromDatabasePages,
  readUnlistedPageIds,
  publicCacheMetadata,
  collectUnlistedCacheIds,
  publishNotionCache,
}
