const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const {
  UNLISTED_PAGE_IDS_RELATIVE,
  collectUnlistedCacheIds,
  publicCacheMetadata,
  publishNotionCache,
  readUnlistedPageIds,
  unlistedIdsFromDatabasePages,
  writeUnlistedPageIds,
} = require('./public-notion-cache.cjs')

test('public cache metadata drops unlisted page ids and keeps the version', () => {
  const meta = publicCacheMetadata(
    {
      version: 1,
      'public-page': '2026-01-01T00:00:00.000Z',
      'secret-page': '2026-01-02T00:00:00.000Z',
    },
    new Set(['secret-page'])
  )
  assert.deepEqual(meta, {
    version: 1,
    'public-page': '2026-01-01T00:00:00.000Z',
  })
})

test('deployed cache omits unlisted pages, nested blocks, and stale copies', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notion-cache-'))
  const cacheDir = path.join(root, 'cache')
  const distDir = path.join(root, 'dist')
  fs.mkdirSync(cacheDir)
  fs.mkdirSync(distDir)

  fs.writeFileSync(
    path.join(cacheDir, 'public-page.json'),
    JSON.stringify([
      { id: 'public-child', type: 'paragraph', has_children: true },
    ])
  )
  fs.writeFileSync(
    path.join(cacheDir, 'public-child.json'),
    JSON.stringify([{ id: 'public-leaf', type: 'paragraph', has_children: false }])
  )
  fs.writeFileSync(
    path.join(cacheDir, 'secret-page.json'),
    JSON.stringify([
      {
        id: 'secret-child',
        type: 'paragraph',
        has_children: true,
        paragraph: { rich_text: [{ plain_text: 'secret body' }] },
      },
      {
        id: 'secret-sync',
        type: 'synced_block',
        synced_block: { synced_from: { block_id: 'secret-source' } },
      },
      {
        id: 'secret-link',
        type: 'link_to_page',
        link_to_page: { type: 'page_id', page_id: 'public-page' },
      },
    ])
  )
  fs.writeFileSync(
    path.join(cacheDir, 'secret-child.json'),
    JSON.stringify([{ id: 'secret-leaf', type: 'paragraph', has_children: false }])
  )
  fs.writeFileSync(
    path.join(cacheDir, 'secret-source.json'),
    JSON.stringify([{ id: 'secret-source-child', type: 'paragraph' }])
  )
  fs.writeFileSync(
    path.join(cacheDir, 'notion-cache-meta.json'),
    JSON.stringify({
      version: 1,
      'public-page': '2026-01-01',
      'secret-page': '2026-01-02',
    })
  )
  fs.writeFileSync(path.join(distDir, 'secret-page.json'), '{"stale":true}')
  fs.writeFileSync(path.join(distDir, 'secret-child.json'), '{"stale":true}')

  const { omitted } = publishNotionCache({
    cacheDir,
    distDir,
    unlistedPageIds: new Set(['secret-page']),
  })

  assert.deepEqual(fs.readdirSync(distDir).sort(), [
    'notion-cache-meta.json',
    'public-child.json',
    'public-page.json',
  ])
  const deployed = fs
    .readdirSync(distDir)
    .map((name) => fs.readFileSync(path.join(distDir, name), 'utf8'))
    .join('\n')
  assert.equal(deployed.includes('secret body'), false)
  assert.equal(deployed.includes('secret-page'), false)
  assert.equal(deployed.includes('secret-child'), false)
  const meta = JSON.parse(
    fs.readFileSync(path.join(distDir, 'notion-cache-meta.json'), 'utf8')
  )
  assert.equal(meta['secret-page'], undefined)
  assert.equal(meta['public-page'], '2026-01-01')
  assert.equal(meta.version, 1)
  assert.equal(
    fs.readFileSync(path.join(cacheDir, 'secret-page.json'), 'utf8').includes('secret body'),
    true
  )
  assert.ok(omitted.includes('secret-page.json'))
  assert.ok(omitted.includes('secret-child.json'))
  assert.ok(omitted.includes('secret-source.json'))

  const excluded = collectUnlistedCacheIds(cacheDir, ['secret-page'])
  assert.equal(excluded.has('public-page'), false)
  assert.equal(excluded.has('public-child'), false)
})

test('a missing unlisted page id list refuses to publish the cache', () => {
  const missing = path.join(os.tmpdir(), `missing-unlisted-${process.pid}.json`)
  assert.equal(fs.existsSync(missing), false)
  assert.throws(() => readUnlistedPageIds(missing), /Refusing to publish/)
})

test('database rows without a checked Unlisted box are not omitted', () => {
  const ids = unlistedIdsFromDatabasePages([
    { id: 'secret', properties: { Unlisted: { checkbox: true } } },
    { id: 'public', properties: { Unlisted: { checkbox: false } } },
    { id: 'legacy', properties: {} },
    { id: 'draft', properties: { Unlisted: { checkbox: true } } },
  ])
  assert.deepEqual(ids, ['secret', 'draft'])

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unlisted-ids-'))
  const filePath = path.join(dir, 'unlisted-page-ids.json')
  writeUnlistedPageIds(ids, filePath)
  assert.deepEqual([...readUnlistedPageIds(filePath)].sort(), ['draft', 'secret'])
})

test('page id file lives beside the slug list used by the sitemap filter', () => {
  assert.equal(
    UNLISTED_PAGE_IDS_RELATIVE,
    'node_modules/.cache/astro-notion-blog/unlisted-page-ids.json'
  )
})
