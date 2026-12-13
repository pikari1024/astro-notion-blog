import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AstroIntegration } from 'astro'
import { BASE_PATH } from '../server-constants'
import {
  mergeUnlistedRobotsHeaders,
  readUnlistedSlugs,
  unlistedRobotsHeaderBlock,
} from '../lib/visibility'

/**
 * Adds X-Robots-Tag for unlisted posts on the built _headers file.
 * CSP, X-Frame-Options, and Permissions-Policy stay on the public/_headers
 * rules and are not repeated here (Cloudflare comma-joins duplicate names).
 */
export default function unlistedRobotsHeaders(): AstroIntegration {
  return {
    name: 'unlisted-robots-headers',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const block = unlistedRobotsHeaderBlock(
          [...readUnlistedSlugs()],
          BASE_PATH
        )
        if (!block) return

        const headersPath = path.join(fileURLToPath(dir), '_headers')
        if (!fs.existsSync(headersPath)) {
          console.warn(
            `[unlisted-robots-headers] ${headersPath} was not found, so X-Robots-Tag was not added. Unlisted pages still render the noindex meta tag.`
          )
          return
        }
        const existing = fs.readFileSync(headersPath, 'utf8')
        fs.writeFileSync(
          headersPath,
          mergeUnlistedRobotsHeaders(existing, block)
        )
      },
    },
  }
}
