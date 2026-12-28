import { useMemo } from 'react'
import { botGlyph, GLYPH_BOX } from '@/components/avatar/glyphShape'

/**
 * A Bot's glyph, for a Bot without a picture of its own. It leans and glances when its row or button
 * is pointed at; a working Bot looks up and blinks a few times, then holds still.
 */
export function BotGlyph({ id, tint, main, working, cutOut }: { id: string; tint?: string; main: boolean; working: boolean; cutOut: boolean }) {
  const { form, path, lean, face, body, eyes } = useMemo(() => botGlyph(id, tint, main), [id, tint, main])
  return (
    <svg className="bot-glyph" viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`} data-form={form} data-working={working || undefined} focusable="false">
      <g className="bot-glyph-form">
        {/* Parts it from the avatar it overlaps, following its own outline. */}
        {cutOut && <path d={path} fill="var(--window)" stroke="var(--window)" strokeWidth={6} strokeLinejoin="round" />}
        <path d={path} fill={body} />
        <g transform={`translate(${GLYPH_BOX / 2 + face[0]} ${GLYPH_BOX / 2 + face[1]}) rotate(${lean})`}>
          <g className="bot-glyph-gaze" fill={eyes}>
            {[-6.6, 6.6].map((x) => (
              <g key={x} transform={`translate(${x} 0) rotate(${lean < 0 ? -13 : 13})`}>
                <ellipse className="bot-glyph-eye" rx={3.1} ry={5.4} />
              </g>
            ))}
          </g>
        </g>
      </g>
    </svg>
  )
}
