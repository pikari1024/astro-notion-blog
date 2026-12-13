import rss from '@astrojs/rss'
import { getDatabase, getListedPosts } from '../lib/notion/client'
import { getPostLink } from '../lib/blog-helpers'
import { SITE_DESCRIPTION } from '../server-constants'

export async function GET() {
  const [posts, database] = await Promise.all([getListedPosts(), getDatabase()])

  return rss({
    title: database.Title,
    description: database.Description?.trim() || SITE_DESCRIPTION,
    site: import.meta.env.SITE,
    items: posts.map((post) => ({
      link: new URL(getPostLink(post.Slug), import.meta.env.SITE).toString(),
      title: post.Title,
      description: post.Excerpt,
      pubDate: new Date(post.Date),
    })),
    customData: '<language>ja</language>',
  })
}
