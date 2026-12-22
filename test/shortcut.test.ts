import { expect, it } from 'vitest'
import { typedLetter } from '../src/editor/shortcut'

it.each([
  ['QWERTY Z', 'z', 'KeyZ', 'z'],
  ['AZERTY Z', 'z', 'KeyW', 'z'],
  ['AZERTY W', 'w', 'KeyZ', 'w'],
  ['Shift + Z', 'Z', 'KeyZ', 'z'],
  ['Russian, key of Z', 'я', 'KeyZ', 'z'],
])('reads the letter of %s', (_, key, code, letter) => {
  expect(typedLetter({ key, code })).toBe(letter)
})
