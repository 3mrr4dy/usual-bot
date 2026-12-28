/** The tab's icon with a dot while something is unread or waits on you, for a tab too narrow to show its title. */
const plain = '/icon-192.png'
const size = 64

let wanted = false
let dotted: Promise<string | null> | null = null

function draw(): Promise<string | null> {
  return new Promise((resolve) => {
    const icon = new Image()
    icon.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const context = canvas.getContext('2d')
      if (!context) return resolve(null)
      context.drawImage(icon, 0, 0, size, size)
      const [x, y, radius] = [size - 15, 15, 13]
      // A clear ring round the dot, so it reads on any icon and any tab.
      context.globalCompositeOperation = 'destination-out'
      context.beginPath()
      context.arc(x, y, radius + 4, 0, Math.PI * 2)
      context.fill()
      context.globalCompositeOperation = 'source-over'
      context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--new-pill').trim()
      context.beginPath()
      context.arc(x, y, radius, 0, Math.PI * 2)
      context.fill()
      resolve(canvas.toDataURL('image/png'))
    }
    icon.onerror = () => resolve(null)
    icon.src = plain
  })
}

export function setFaviconDot(on: boolean) {
  if (typeof document === 'undefined' || on === wanted) return
  wanted = on
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) return
  if (!on) {
    link.href = plain
    return
  }
  dotted ??= draw()
  void dotted.then((href) => {
    if (wanted && href) link.href = href
  })
}
