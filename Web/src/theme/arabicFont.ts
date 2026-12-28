/** A deployment may supply WhatsApp Sans without publishing the font in the repository.
 * Vite fingerprints the local asset. The browser fetches it only for Arabic text. */
const files = import.meta.glob<string>('./fonts/*.woff2', { eager: true, query: '?url', import: 'default' })
const source = files['./fonts/whatsapp-sans.woff2']

if (source && document.fonts && typeof FontFace !== 'undefined') {
  document.fonts.add(new FontFace('WhatsApp Sans Arabic', `url("${source}") format("woff2")`, {
    style: 'normal',
    weight: '100 900',
    display: 'swap',
    unicodeRange: 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF'
  }))
}
