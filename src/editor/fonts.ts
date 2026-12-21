import barlow400 from './fonts/barlow-latin-400-normal.woff2?url'
import barlow500 from './fonts/barlow-latin-500-normal.woff2?url'
import barlow600 from './fonts/barlow-latin-600-normal.woff2?url'
import barlow700 from './fonts/barlow-latin-700-normal.woff2?url'
import condensed600 from './fonts/barlow-condensed-latin-600-normal.woff2?url'
import condensed800 from './fonts/barlow-condensed-latin-800-normal.woff2?url'
import mono500 from './fonts/jetbrains-mono-latin-500-normal.woff2?url'
import mono700 from './fonts/jetbrains-mono-latin-700-normal.woff2?url'

const STYLE_ID = 'level-editor-kit-fonts'
const FACES: Array<[family: string, weight: number, url: string]> = [
  ['Barlow', 400, barlow400],
  ['Barlow', 500, barlow500],
  ['Barlow', 600, barlow600],
  ['Barlow', 700, barlow700],
  ['Barlow Condensed', 600, condensed600],
  ['Barlow Condensed', 800, condensed800],
  ['JetBrains Mono', 500, mono500],
  ['JetBrains Mono', 700, mono700],
]

export function installFonts(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = FACES.map(([family, weight, url]) => `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weight};src:url(${url}) format('woff2')}`).join('\n')
  document.head.append(style)
}
