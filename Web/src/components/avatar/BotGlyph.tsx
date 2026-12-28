import { useEffect, useMemo, useRef } from 'react'
import { botGlyph, GLYPH_BOX, glyphEyes } from '@/components/avatar/glyphShape'
import { joinIdle } from '@/components/avatar/idleGlances'

/** Smaller than this, a blink is a flicker rather than a blink. */
const livelyFrom = 22

/**
 * A Bot's glyph, for a Bot without a picture of its own. Now and then an idle one blinks or looks
 * aside (`idleGlances`); a working one reads along; pressed, it squashes a little.
 */
export function BotGlyph({ id, tint, shape, main, working, cutOut, size }: { id: string; tint?: string; shape?: string; main: boolean; working: boolean; cutOut: boolean; size: number }) {
  const { form, path, face, body, eyes } = useMemo(() => botGlyph(id, tint, main, shape), [id, tint, main, shape])
  const eye = glyphEyes(size)
  const svg = useRef<SVGSVGElement>(null)
  const lively = !working && size >= livelyFrom
  useEffect(() => (lively && svg.current ? joinIdle(svg.current) : undefined), [lively])
  return (
    <svg ref={svg} className="bot-glyph" viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`} data-form={form} data-working={working || undefined} focusable="false">
      <g className="bot-glyph-form">
        {/* Parts it from the avatar it overlaps, following its own outline. */}
        {cutOut && <path d={path} fill="var(--window)" stroke="var(--window)" strokeWidth={6} strokeLinejoin="round" />}
        <path d={path} fill={body} />
        <g className="bot-glyph-gaze" fill={eyes}>
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(${GLYPH_BOX / 2 + face[0] + (side * eye.apart) / 2} ${GLYPH_BOX / 2 + face[1] - side * 1.3}) rotate(-24)`}>
              <rect className="bot-glyph-eye" x={-eye.width / 2} y={-eye.length / 2} width={eye.width} height={eye.length} rx={eye.width / 2} />
            </g>
          ))}
        </g>
      </g>
    </svg>
  )
}
