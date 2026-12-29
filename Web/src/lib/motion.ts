/** Event handlers outside React follow both the browser and this device's app preference. */
export function prefersStillness(): boolean {
  return typeof window !== 'undefined' && (document.documentElement.hasAttribute('data-reduced-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true)
}
