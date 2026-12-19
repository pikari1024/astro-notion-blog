export function bootImageLightbox(): void {
  if (document.body.dataset.lightboxEnabled !== 'on') return
  void import('./image-lightbox').then(({ initImageLightbox }) => {
    initImageLightbox()
  })
}
