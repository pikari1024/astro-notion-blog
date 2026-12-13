import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  adjacentListedPosts,
  isListedPost,
  listedPosts,
  mergeUnlistedRobotsHeaders,
  numberOfPages,
  paginate,
  postSlugFromPageUrl,
  postsWithTag,
  readPostFlags,
  readUnlistedPageIds,
  readUnlistedSlugs,
  robotsMetaContent,
  shouldIncludeInSitemap,
  tagsFromListedPosts,
  unlistedPageIdsFile,
  unlistedRobotsHeaderBlock,
  writeUnlistedPageIds,
  writeUnlistedSlugs,
} from './visibility.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const posts = [
  {
    Slug: 'newest',
    Unlisted: false,
    Rank: 1,
    Tags: [{ id: 'ai', name: 'AI', color: 'blue' }],
  },
  {
    Slug: 'secret',
    Unlisted: true,
    Rank: 9,
    Tags: [
      { id: 'secret', name: 'SecretOnly', color: 'red' },
      { id: 'ai', name: 'AI', color: 'blue' },
    ],
  },
  {
    Slug: 'legacy',
    Rank: 0,
    Tags: [{ id: 'life', name: 'Life', color: 'green' }],
  },
  {
    Slug: 'older',
    Unlisted: false,
    Rank: 2,
    Tags: [{ id: 'life', name: 'Life', color: 'green' }],
  },
]

test('Unlisted defaults to listed when the checkbox is missing or unchecked', () => {
  assert.deepEqual(readPostFlags({ Published: { checkbox: true } }), {
    published: true,
    unlisted: false,
  })
  assert.deepEqual(
    readPostFlags({
      Published: { checkbox: true },
      Unlisted: { checkbox: false },
    }),
    { published: true, unlisted: false }
  )
  assert.deepEqual(
    readPostFlags({
      Published: { checkbox: true },
      Unlisted: { checkbox: true },
    }),
    { published: true, unlisted: true }
  )
  assert.equal(isListedPost({}), true)
  assert.equal(isListedPost({ Unlisted: false }), true)
  assert.equal(isListedPost({ Unlisted: true }), false)
})

test('Published false is not generated even when Unlisted is checked', () => {
  assert.deepEqual(
    readPostFlags({
      Published: { checkbox: false },
      Unlisted: { checkbox: true },
    }),
    { published: false, unlisted: true }
  )
  assert.equal(readPostFlags(undefined).published, false)
  assert.equal(readPostFlags({}).published, false)
})

test('listings, tags, ranking neighbors, and pagination omit unlisted posts', () => {
  assert.deepEqual(
    listedPosts(posts).map((post) => post.Slug),
    ['newest', 'legacy', 'older']
  )

  assert.deepEqual(
    postsWithTag(posts, 'AI').map((post) => post.Slug),
    ['newest']
  )
  assert.deepEqual(
    postsWithTag(posts, 'SecretOnly').map((post) => post.Slug),
    []
  )
  assert.deepEqual(postsWithTag(posts, ''), [])

  assert.deepEqual(
    tagsFromListedPosts(posts).map((tag) => tag.name),
    ['AI', 'Life']
  )

  const ranked = listedPosts(posts)
    .filter((post) => !!post.Rank)
    .sort((a, b) => b.Rank - a.Rank)
  assert.deepEqual(
    ranked.map((post) => post.Slug),
    ['older', 'newest']
  )

  assert.deepEqual(adjacentListedPosts(posts, 'newest'), {
    prev: posts[2],
    next: null,
  })
  assert.deepEqual(adjacentListedPosts(posts, 'legacy'), {
    prev: posts[3],
    next: posts[0],
  })
  assert.deepEqual(adjacentListedPosts(posts, 'older'), {
    prev: null,
    next: posts[2],
  })
  assert.deepEqual(adjacentListedPosts(posts, 'secret'), {
    prev: null,
    next: null,
  })

  const listed = listedPosts(posts)
  assert.equal(numberOfPages(listed.length, 2), 2)
  assert.equal(numberOfPages(posts.length, 2), 2)
  assert.deepEqual(
    paginate(listed, 1, 2).map((post) => post.Slug),
    ['newest', 'legacy']
  )
  assert.deepEqual(
    paginate(listed, 2, 2).map((post) => post.Slug),
    ['older']
  )
  assert.deepEqual(paginate(listed, 0, 2), [])

  const tenListed = Array.from({ length: 10 }, (_, index) => ({
    Slug: `p${index}`,
    Unlisted: false,
  }))
  const withOneSecret = [...tenListed, { Slug: 'secret', Unlisted: true }]
  assert.equal(numberOfPages(listedPosts(withOneSecret).length, 10), 1)
  assert.equal(numberOfPages(withOneSecret.length, 10), 2)
})

test('sitemap keeps public URLs and drops unlisted posts and the thanks page', () => {
  const unlisted = new Set(['secret', '限定公開', 'hello world'])

  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/newest/', unlisted),
    true
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/newest', unlisted),
    true
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/legacy/', unlisted),
    true
  )
  assert.equal(shouldIncludeInSitemap('https://biliotech.com/', unlisted), true)
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/tag/AI/', unlisted),
    true
  )
  assert.equal(
    shouldIncludeInSitemap(
      'https://biliotech.com/posts/tag/SecretOnly/',
      unlisted
    ),
    true
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/page/2/', unlisted),
    true
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/contact/', unlisted),
    true
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/feed', unlisted),
    true
  )

  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/secret/', unlisted),
    false
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/posts/secret', unlisted),
    false
  )
  assert.equal(
    shouldIncludeInSitemap(
      `https://biliotech.com/posts/${encodeURIComponent('限定公開')}/`,
      unlisted
    ),
    false
  )
  assert.equal(
    shouldIncludeInSitemap(
      'https://biliotech.com/posts/hello%20world/',
      unlisted
    ),
    false
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/contact/thanks', unlisted),
    false
  )
  assert.equal(
    shouldIncludeInSitemap('https://biliotech.com/contact/thanks/', unlisted),
    false
  )

  assert.equal(
    postSlugFromPageUrl('https://biliotech.com/docs/posts/secret/', '/docs'),
    'secret'
  )
  assert.equal(
    shouldIncludeInSitemap(
      'https://biliotech.com/docs/posts/secret/',
      unlisted,
      '/docs'
    ),
    false
  )
  assert.equal(
    shouldIncludeInSitemap(
      'https://biliotech.com/docs/posts/newest/',
      unlisted,
      '/docs'
    ),
    true
  )
  assert.equal(
    shouldIncludeInSitemap(
      'https://biliotech.com/posts/secret/',
      unlisted,
      '/docs'
    ),
    true
  )
})

test('unlisted pages ask crawlers not to index, public pages keep the default', () => {
  assert.equal(robotsMetaContent(true), 'noindex, nofollow')
  assert.equal(robotsMetaContent(false), undefined)
})

test('robots header block does not repeat CSP and merges without changing it', () => {
  const block = unlistedRobotsHeaderBlock(['secret', 'secret', ''], '')
  assert.match(block, /\/posts\/secret\n {2}X-Robots-Tag: noindex, nofollow/)
  assert.match(block, /\/posts\/secret\/\n {2}X-Robots-Tag: noindex, nofollow/)
  assert.equal(unlistedRobotsHeaderBlock([], ''), '')
  assert.doesNotMatch(block, /Content-Security-Policy/)
  assert.doesNotMatch(block, /X-Frame-Options/)
  assert.doesNotMatch(block, /Permissions-Policy/)

  const headers = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8')
  const merged = mergeUnlistedRobotsHeaders(headers, block)
  assert.equal(
    merged.split('Content-Security-Policy').length,
    headers.split('Content-Security-Policy').length
  )
  assert.ok(
    merged.includes(
      "Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
    )
  )
  assert.ok(merged.includes("form-action 'self'"))
  assert.equal(mergeUnlistedRobotsHeaders(merged, block), merged)

  const based = unlistedRobotsHeaderBlock(['secret'], '/docs')
  assert.match(
    based,
    /\/docs\/posts\/secret\n {2}X-Robots-Tag: noindex, nofollow/
  )
})

test('unlisted slug and page id files round-trip sorted unique values', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unlisted-slugs-'))
  const filePath = path.join(dir, 'unlisted-slugs.json')
  writeUnlistedSlugs(['b', 'a', 'a'], filePath)
  assert.deepEqual([...readUnlistedSlugs(filePath)], ['a', 'b'])

  assert.throws(() => readUnlistedSlugs(path.join(dir, 'missing.json')))
  fs.writeFileSync(filePath, '{')
  assert.throws(() => readUnlistedSlugs(filePath))
  fs.writeFileSync(filePath, '{"slug":"secret"}\n')
  assert.throws(() => readUnlistedSlugs(filePath))

  const idPath = path.join(dir, 'unlisted-page-ids.json')
  writeUnlistedPageIds(['page-b', '', 'page-a', 'page-a'], idPath)
  assert.deepEqual([...readUnlistedPageIds(idPath)], ['page-a', 'page-b'])
  assert.equal(
    path.basename(unlistedPageIdsFile('/tmp/project')),
    'unlisted-page-ids.json'
  )
  assert.match(unlistedPageIdsFile('/tmp/project'), /unlisted-page-ids\.json$/)
})

test('astro sitemap filter is wired to the unlisted slug list', () => {
  const source = fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8')
  assert.match(source, /shouldIncludeInSitemap/)
  assert.match(source, /readUnlistedSlugs/)
  assert.match(source, /UnlistedRobotsHeaders/)
})
