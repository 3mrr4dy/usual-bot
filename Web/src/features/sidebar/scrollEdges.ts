/** Which ends of a scrolling list have more past them, for the fade there (`.scroll-edges` in sidebar.css). */
import { useEffect, useState } from 'react'

export function useScrollEdges(): (element: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!element) return
    const measure = () => {
      element.toggleAttribute('data-more-above', element.scrollTop > 2)
      element.toggleAttribute('data-more-below', element.scrollHeight - element.clientHeight - element.scrollTop > 2)
    }
    measure()
    element.addEventListener('scroll', measure, { passive: true })
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    sizes?.observe(element)
    for (const child of element.children) sizes?.observe(child)
    return () => {
      element.removeEventListener('scroll', measure)
      sizes?.disconnect()
    }
  }, [element])
  return setElement
}
