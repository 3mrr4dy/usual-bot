/** Refresh the Mac app's offline marks with: cd Web && node_modules/.bin/tsx scripts/native-marks.tsx */
import React from "react"
import { writeFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { serviceMarks } from '../src/features/apps/serviceMarks'

const marks = Object.fromEntries(Object.entries(serviceMarks).map(([id, mark]) => {
  const svg = renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox={mark.box ?? '0 0 24 24'} fill="none">
      {mark.draw}
    </svg>
  )
  return [id, { also: mark.also ?? [], words: mark.words ?? '', svg }]
}))
writeFileSync(new URL('../../Packages/UsualUI/Sources/UsualUI/Resources/ServiceMarks.json', import.meta.url), JSON.stringify(marks, null, 2) + '\n')
