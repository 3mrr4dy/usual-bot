/**
 * Port of HermesKit/Stores/Demo+Pictures.swift: Forge's chat yesterday, a screenshot you marked up
 * and Forge's three of the fixed page, so the picture viewer has a chat to step through. Drawn
 * here, so the demo needs no files.
 */
import { FileProblem, registerDemoFile } from '@/features/files/fileSource'
import { demoMedia } from '@/demo/media'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

const markedPath = '/home/hermes/shared/search-phone-marked.png'
const desktopPath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-desktop.png'
const tabletPath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-tablet.png'
const phonePath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-phone.png'

export const picturesTurn: HistoryMessage[] = [
  {
    role: 'user',
    text: `The search page is off on a phone.\n\nNotes on search-phone-marked.png: 1: the Filter button is cut off; 2: the last result runs into the footer\n@image:${markedPath}`,
    reactions: []
  },
  { role: 'tool', name: 'write_file', context: 'web/search/results.css', reactions: [] },
  { role: 'tool', name: 'browser_screenshot', context: 'localhost:3000/search, 3 widths', reactions: [] },
  {
    role: 'assistant',
    text: `Fixed both: the filter row wraps on narrow screens, and the results leave room for the footer. Here it is at three widths.\nMEDIA:${desktopPath}\nMEDIA:${tabletPath}\nMEDIA:${phonePath}`,
    reactions: []
  }
]

const gonePath = '/home/hermes/.hermes/profiles/scribe/cache/screenshots/launch-old.png'
const postPictures = ['launch-wide', 'launch-square', 'launch-story', 'launch-card'].map((name) => `/home/hermes/.hermes/profiles/scribe/work/${name}.png`)
const arabicBriefPath = '/home/hermes/.hermes/profiles/scribe/work/ملخص إطلاق البحث للفريق.docx'
const numbersPath = '/home/hermes/.hermes/profiles/scribe/work/search-launch-numbers-by-country-and-plan-october-2026.csv'
const kitPath = '/home/hermes/.hermes/profiles/scribe/work/launch-kit.zip'
const sentPictures = ['/home/hermes/shared/booth-front.png', '/home/hermes/shared/booth-side.png']

/** Scribe's launch pictures and files: several pictures you sent, a run of four with one that's gone, a clip and files of three kinds, one named in Arabic. */
export const launchFilesTurn: HistoryMessage[] = [
  { role: 'user', text: `Make pictures for the launch post in these colours.\n\n${sentPictures.map((path) => `@image:${path}`).join('\n')}`, reactions: [] },
  { role: 'tool', name: 'image_generate', context: 'Launch pictures, 4 shapes', reactions: [] },
  { role: 'assistant', text: `Four shapes, all from your colours. The old one is there to compare.\n${[...postPictures, gonePath].map((path) => `MEDIA:${path}`).join('\n')}`, reactions: [] },
  { role: 'user', text: 'والملفات؟ ابعتهم هنا', reactions: [] },
  { role: 'assistant', text: `الفيديو والملفات جاهزة، والملخص بالعربي للفريق.\nMEDIA:${demoMedia.clipPath}\nMEDIA:${arabicBriefPath}\nMEDIA:${numbersPath}\nMEDIA:${kitPath}`, reactions: [] }
]

/** A launch picture: two colours, a soft sun and a search bar. */
async function launchPicture(width: number, height: number, from: string, to: string): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  const sky = context.createLinearGradient(0, 0, width, height)
  sky.addColorStop(0, from)
  sky.addColorStop(1, to)
  context.fillStyle = sky
  context.fillRect(0, 0, width, height)
  context.fillStyle = 'rgba(255, 255, 255, 0.22)'
  context.beginPath()
  context.arc(width * 0.72, height * 0.34, Math.min(width, height) * 0.24, 0, Math.PI * 2)
  context.fill()
  const bar = Math.min(width * 0.7, 520)
  context.fillStyle = 'rgba(255, 255, 255, 0.94)'
  context.beginPath()
  context.roundRect((width - bar) / 2, height * 0.62, bar, 64, 32)
  context.fill()
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/**
 * A search page: a bar, a search field, a filter button and result rows. Unfixed, the filter
 * button runs off the edge, the last row overlaps the footer, and two red rings mark them.
 */
async function page(width: number, height: number, fixed: boolean): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  const fill = (x: number, y: number, w: number, h: number, color: string, radius = 0) => {
    context.fillStyle = color
    context.beginPath()
    context.roundRect(x, y, w, h, radius)
    context.fill()
  }
  const accent = 'rgb(110, 122, 255)'
  fill(0, 0, width, height, 'rgb(250, 250, 252)')
  fill(0, 0, width, 64, accent)
  const margin = width * 0.06
  const filterWidth = 120
  const fieldWidth = fixed ? width - 2 * margin - filterWidth - 12 : width - 2 * margin
  fill(margin, 88, fieldWidth, 48, '#ffffff', 24)
  // Unfixed, the button starts past the field and runs off the screen.
  fill(fixed ? margin + fieldWidth + 12 : width - margin + 8, 88, filterWidth, 48, accent, 24)
  const footer = 72
  fill(0, height - footer, width, footer, 'rgb(219, 219, 219)')
  const rows = 6
  const rowHeight = (height - 160 - footer - (fixed ? 24 : -28)) / rows - 12
  for (let row = 0; row < rows; row++) {
    const y = 160 + row * (rowHeight + 12)
    fill(margin, y, width - 2 * margin, rowHeight, '#ffffff', 12)
    fill(margin + 16, y + 16, (width - 2 * margin) * 0.5, 14, 'rgb(77, 77, 77)', 7)
    fill(margin + 16, y + 40, (width - 2 * margin) * 0.75, 10, 'rgb(191, 191, 191)', 5)
  }
  if (!fixed) {
    context.strokeStyle = 'rgb(237, 51, 51)'
    context.lineWidth = 5
    const ring = (x: number, y: number, w: number, h: number) => {
      context.beginPath()
      context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      context.stroke()
    }
    ring(width - 70, 70, 84, 84)
    ring(width / 2 - 60, height - footer - 50, 120, 100)
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

registerDemoFile(markedPath, () => page(390, 844, false))
registerDemoFile(desktopPath, () => page(1280, 800, true))
registerDemoFile(tabletPath, () => page(640, 860, true))
registerDemoFile(phonePath, () => page(390, 844, true))

const coral = 'rgb(240, 98, 106)'
const amber = 'rgb(245, 177, 88)'
const violet = 'rgb(126, 87, 232)'
const shapes: [number, number][] = [
  [1200, 675],
  [900, 900],
  [720, 1280],
  [1000, 720]
]
postPictures.forEach((path, index) => registerDemoFile(path, () => launchPicture(...shapes[index], index % 2 ? violet : coral, index > 1 ? violet : amber)))
registerDemoFile(sentPictures[0], () => launchPicture(1000, 750, coral, amber))
registerDemoFile(sentPictures[1], () => launchPicture(750, 1000, amber, coral))
registerDemoFile(gonePath, () => Promise.reject(new FileProblem('The file isn’t on the gateway anymore, or this Bot can’t see it.')))
registerDemoFile(numbersPath, async () => new Blob(['Country,Plan,Searches\nNetherlands,Team,18240\nEgypt,Pro,9120\nJapan,Team,7455\n'], { type: 'text/csv' }))
// Not files another app would open: the demo only shows how they look in a chat.
registerDemoFile(arabicBriefPath, async () => new Blob([new Uint8Array(48_200)]))
registerDemoFile(kitPath, async () => new Blob([new Uint8Array(3_400_000)]))
