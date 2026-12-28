import { expect, it } from 'vitest'
import { textDirection } from '@/lib/bidi'

it.each([
  ['🟢 ١٢٣!', 'auto'],
  ['Harkbook سجّل التجديد بنجاح', 'rtl'],
  ['API الجديد شغال', 'rtl'],
  ['@coder راجع ~/file.ts', 'rtl'],
  ['/retry', 'ltr'],
  ['~/project/file.ts', 'ltr'],
  ['https://example.com مرحبا', 'rtl'],
  ['`yarn run test` جاهز', 'rtl'],
  ['Done. تم تعديل الملف', 'rtl'],
  ['Hello مرحبا', 'ltr'],
  ['مرحبا Hello', 'rtl'],
  ['שלום 123', 'rtl'],
  ['Build finished — بالعربي', 'ltr']
])('%s reads %s', (text, direction) => {
  expect(textDirection(text)).toBe(direction)
})
