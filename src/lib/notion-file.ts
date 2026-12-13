const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'tif',
  'tiff',
  'avif',
  'heic',
  'bmp',
])

export function contentTypeFromHeader(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  return ''
}

export function fileExtension(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || filename
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
}

export function attachmentFilename(url: URL): string {
  const segment = url.pathname.split('/').pop() || 'download'
  try {
    return decodeURIComponent(segment) || 'download'
  } catch {
    return segment || 'download'
  }
}

export function downloadName(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || 'download'
  const cleaned = base.replace(/[\r\n"]/g, '').trim()
  return cleaned || 'download'
}

/**
 * Image bytes still go through the existing rotate / EXIF strip.
 * PDF, ZIP, and other attachments must be stored unchanged: the EXIF
 * transformer scans for JPEG markers and can delete bytes inside a PDF.
 */
export function shouldStripImageMetadata(
  contentType: string | undefined,
  filename: string
): boolean {
  const mime = (contentType ?? '').split(';')[0].trim().toLowerCase()
  if (mime.startsWith('image/')) return true
  if (
    mime &&
    mime !== 'application/octet-stream' &&
    mime !== 'binary/octet-stream'
  ) {
    return false
  }
  return IMAGE_EXTENSIONS.has(fileExtension(filename))
}

export interface ResolvedFileLink {
  href: string
  filename: string
  extensionLabel: string
  downloadFilename?: string
  openInNewTab: boolean
  actionLabel: string
}

export function resolveFileBlockLink(input: {
  externalUrl?: string
  notionFileUrl?: string
  toPublicPath: (url: URL) => string
}): ResolvedFileLink | null {
  const externalUrl = input.externalUrl?.trim() || ''
  const notionFileUrl = input.notionFileUrl?.trim() || ''
  const raw = externalUrl || notionFileUrl
  if (!raw) return null

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  const filename = attachmentFilename(url)
  const extension = fileExtension(filename)
  const extensionLabel = (extension || 'file').toUpperCase()

  if (externalUrl) {
    return {
      href: url.toString(),
      filename,
      extensionLabel,
      openInNewTab: true,
      actionLabel: '開く',
    }
  }

  return {
    href: input.toPublicPath(url),
    filename,
    extensionLabel,
    downloadFilename: downloadName(filename),
    openInNewTab: false,
    actionLabel: 'ダウンロード',
  }
}
