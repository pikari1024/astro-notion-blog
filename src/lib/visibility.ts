import fs from 'node:fs'
import path from 'node:path'

export const UNLISTED_ROBOTS = 'noindex, nofollow'

const UNLISTED_HEADER_MARKER =
  '# Unlisted posts are reachable by URL but must not be indexed.'

export function unlistedSlugsFile(cwd = process.cwd()): string {
  return path.join(
    cwd,
    'node_modules/.cache/astro-notion-blog/unlisted-slugs.json'
  )
}

export function unlistedPageIdsFile(cwd = process.cwd()): string {
  return path.join(
    cwd,
    'node_modules/.cache/astro-notion-blog/unlisted-page-ids.json'
  )
}

export function isPublishedCheckbox(value: boolean | undefined): boolean {
  return value === true
}

export function isUnlistedCheckbox(value: boolean | undefined): boolean {
  return value === true
}

/**
 * Published must be checked for a page to be generated.
 * Unlisted does not publish a draft: an unchecked Published stays unpublished.
 */
export function readPostFlags(
  properties:
    | {
        Published?: { checkbox?: boolean }
        Unlisted?: { checkbox?: boolean }
      }
    | null
    | undefined
): { published: boolean; unlisted: boolean } {
  return {
    published: isPublishedCheckbox(properties?.Published?.checkbox),
    unlisted: isUnlistedCheckbox(properties?.Unlisted?.checkbox),
  }
}

export function isListedPost(post: { Unlisted?: boolean }): boolean {
  return post.Unlisted !== true
}

export function listedPosts<T extends { Unlisted?: boolean }>(
  posts: readonly T[]
): T[] {
  return posts.filter(isListedPost)
}

export function postsWithTag<
  T extends { Unlisted?: boolean; Tags: readonly { name: string }[] },
>(posts: readonly T[], tagName: string): T[] {
  if (!tagName) return []
  return listedPosts(posts).filter((post) =>
    post.Tags.some((tag) => tag.name === tagName)
  )
}

export function tagsFromListedPosts<
  T extends {
    Unlisted?: boolean
    Tags: readonly { id: string; name: string; color: string }[]
  },
>(posts: readonly T[]): { id: string; name: string; color: string }[] {
  const seen = new Set<string>()
  const tags: { id: string; name: string; color: string }[] = []
  for (const post of listedPosts(posts)) {
    for (const tag of post.Tags) {
      if (seen.has(tag.name)) continue
      seen.add(tag.name)
      tags.push(tag)
    }
  }
  return tags.sort((a, b) => a.name.localeCompare(b.name))
}

export function paginate<T>(
  items: readonly T[],
  page: number,
  perPage: number
): T[] {
  if (page < 1 || perPage < 1) return []
  const start = (page - 1) * perPage
  return items.slice(start, start + perPage)
}

export function numberOfPages(count: number, perPage: number): number {
  if (count <= 0 || perPage < 1) return 0
  return Math.floor(count / perPage) + (count % perPage > 0 ? 1 : 0)
}

/**
 * Posts are ordered newest first, matching the Notion query.
 * "next" is the newer neighbor and "prev" is the older neighbor.
 * Unlisted posts are skipped, and an unlisted slug has no neighbors,
 * so one secret URL does not reveal another.
 */
export function adjacentListedPosts<
  T extends { Slug: string; Unlisted?: boolean },
>(posts: readonly T[], slug: string): { prev: T | null; next: T | null } {
  const listed = listedPosts(posts)
  const index = listed.findIndex((post) => post.Slug === slug)
  if (index < 0) {
    return { prev: null, next: null }
  }
  return {
    prev: listed[index + 1] ?? null,
    next: index > 0 ? listed[index - 1] : null,
  }
}

export function robotsMetaContent(unlisted: boolean): string | undefined {
  return unlisted ? UNLISTED_ROBOTS : undefined
}

export function normalizeBasePath(basePath: string): string {
  if (!basePath || basePath === '/') return ''
  const withSlash = basePath.startsWith('/') ? basePath : `/${basePath}`
  return withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash
}

export function postSlugFromPageUrl(
  pageUrl: string,
  basePath = ''
): string | null {
  let pathname: string
  try {
    pathname = new URL(pageUrl).pathname
  } catch {
    pathname = pageUrl.startsWith('/') ? pageUrl : ''
  }

  const base = normalizeBasePath(basePath)
  if (base) {
    if (!pathname.startsWith(`${base}/`) && pathname !== base) return null
    pathname = pathname.slice(base.length) || '/'
  }

  const match = pathname.match(/^\/posts\/([^/]+)\/?$/)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

export function shouldIncludeInSitemap(
  pageUrl: string,
  unlistedSlugs: ReadonlySet<string>,
  basePath = ''
): boolean {
  if (pageUrl.includes('/contact/thanks')) return false
  const slug = postSlugFromPageUrl(pageUrl, basePath)
  if (slug !== null && unlistedSlugs.has(slug)) return false
  return true
}

export function unlistedRobotsHeaderBlock(
  slugs: readonly string[],
  basePath = ''
): string {
  const unique = [...new Set(slugs)].filter((slug) => slug.length > 0).sort()
  if (unique.length === 0) return ''

  const base = normalizeBasePath(basePath)
  const lines = ['', UNLISTED_HEADER_MARKER]
  for (const slug of unique) {
    const prefix = `${base}/posts/${encodeURIComponent(slug)}`
    lines.push(prefix, '  X-Robots-Tag: noindex, nofollow')
    lines.push(`${prefix}/`, '  X-Robots-Tag: noindex, nofollow')
  }
  return `${lines.join('\n')}\n`
}

export function mergeUnlistedRobotsHeaders(
  existing: string,
  block: string
): string {
  if (!block.trim()) return existing
  if (existing.includes(UNLISTED_HEADER_MARKER)) return existing
  if (existing.length === 0) {
    return block.replace(/^\n/, '')
  }
  const separator = existing.endsWith('\n') ? '' : '\n'
  return existing + separator + block
}

export function writeUnlistedSlugs(
  slugs: readonly string[],
  filePath = unlistedSlugsFile()
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const unique = [...new Set(slugs)].sort()
  fs.writeFileSync(filePath, `${JSON.stringify(unique)}\n`)
}

export function writeUnlistedPageIds(
  pageIds: readonly string[],
  filePath = unlistedPageIdsFile()
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const unique = [...new Set(pageIds.filter((id) => id.length > 0))].sort()
  fs.writeFileSync(filePath, `${JSON.stringify(unique)}\n`)
}

export function readUnlistedPageIds(
  filePath = unlistedPageIdsFile()
): Set<string> {
  return readStringSet(
    filePath,
    'Unlisted page id list was not written. Refusing to publish the Notion block cache.'
  )
}

function readStringSet(filePath: string, missingMessage: string): Set<string> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${missingMessage} (${filePath})`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (err) {
    throw new Error(
      `Unlisted list is invalid (${filePath}): ${err instanceof Error ? err.message : String(err)}`
    )
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((entry) => typeof entry !== 'string')
  ) {
    throw new Error(`Unlisted list is invalid (${filePath}).`)
  }
  return new Set(parsed)
}

export function readUnlistedSlugs(filePath = unlistedSlugsFile()): Set<string> {
  return readStringSet(
    filePath,
    'Unlisted slug list was not written. Refusing to build a sitemap that might include unlisted posts.'
  )
}
