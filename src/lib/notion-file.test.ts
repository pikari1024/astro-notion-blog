import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import test from 'node:test'
import ExifTransformer from 'exif-be-gone'
import {
  attachmentFilename,
  contentTypeFromHeader,
  resolveFileBlockLink,
  shouldStripImageMetadata,
} from './notion-file.ts'

const notionPdf =
  'https://prod-files-secure.s3.us-west-2.amazonaws.com/workspace/file-id/report%20final.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=3600'

test('Notion-hosted files keep a stable public path and a download name', () => {
  const link = resolveFileBlockLink({
    notionFileUrl: notionPdf,
    toPublicPath: (url) =>
      `/notion/${url.pathname.split('/').slice(-2).join('/')}`,
  })
  assert.ok(link)
  assert.equal(link.href, '/notion/file-id/report%20final.pdf')
  assert.equal(link.filename, 'report final.pdf')
  assert.equal(link.downloadFilename, 'report final.pdf')
  assert.equal(link.extensionLabel, 'PDF')
  assert.equal(link.actionLabel, 'ダウンロード')
  assert.equal(link.openInNewTab, false)
})

test('external file URLs stay external and are not forced through the static downloader', () => {
  const link = resolveFileBlockLink({
    externalUrl: 'https://example.com/files/manual.pdf',
    notionFileUrl: notionPdf,
    toPublicPath: () => {
      throw new Error('external files are not copied')
    },
  })
  assert.ok(link)
  assert.equal(link.href, 'https://example.com/files/manual.pdf')
  assert.equal(link.downloadFilename, undefined)
  assert.equal(link.actionLabel, '開く')
  assert.equal(link.openInNewTab, true)
})

test('invalid or empty file URLs do not produce a link', () => {
  assert.equal(
    resolveFileBlockLink({
      notionFileUrl: 'not a url',
      toPublicPath: (url) => url.toString(),
    }),
    null
  )
  assert.equal(
    resolveFileBlockLink({
      toPublicPath: (url) => url.toString(),
    }),
    null
  )
})

test('PDF, ZIP, and other attachments are saved unchanged while images still strip metadata', () => {
  const binaries = [
    ['application/pdf', 'report.pdf'],
    ['application/zip', 'archive.zip'],
    ['application/octet-stream', 'notes.pdf'],
    [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'doc.docx',
    ],
    ['text/csv', 'table.csv'],
    ['video/mp4', 'clip.mp4'],
    ['', 'bundle.zip'],
    [undefined, 'readme.txt'],
  ] as const
  for (const [contentType, filename] of binaries) {
    assert.equal(
      shouldStripImageMetadata(contentType, filename),
      false,
      `${contentType} ${filename}`
    )
  }

  assert.equal(shouldStripImageMetadata('image/jpeg', 'photo.jpg'), true)
  assert.equal(shouldStripImageMetadata('image/png', 'photo.png'), true)
  assert.equal(shouldStripImageMetadata('image/webp', 'photo.webp'), true)
  assert.equal(shouldStripImageMetadata('image/gif', 'anim.gif'), true)
  assert.equal(
    shouldStripImageMetadata('application/octet-stream', 'scan.JPG'),
    true
  )
  assert.equal(shouldStripImageMetadata(undefined, 'scan.jpeg'), true)
})

test('the image metadata transformer can drop bytes a PDF must keep', async () => {
  const payload = Buffer.concat([
    Buffer.from('%PDF-1.7 '),
    Buffer.from('ffe1000a4578696600000102', 'hex'),
    Buffer.from(' '.repeat(80)),
    Buffer.from('trailer'),
  ])
  const chunks: Buffer[] = []
  await pipeline(
    Readable.from([payload]),
    new ExifTransformer(),
    async function* (source) {
      for await (const chunk of source) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      }
    }
  )
  const output = Buffer.concat(chunks)
  assert.notEqual(output.equals(payload), true)
  assert.equal(shouldStripImageMetadata('application/pdf', 'report.pdf'), false)
  assert.equal(
    shouldStripImageMetadata('application/zip', 'archive.zip'),
    false
  )
})

test('attachment names and content-type headers are normalized', () => {
  assert.equal(attachmentFilename(new URL(notionPdf)), 'report final.pdf')
  assert.equal(contentTypeFromHeader('application/pdf'), 'application/pdf')
  assert.equal(
    contentTypeFromHeader(['application/zip', 'application/octet-stream']),
    'application/zip'
  )
  assert.equal(contentTypeFromHeader(undefined), '')
})
