// Símbolos do Unity e do Claude para a barra de ferramentas, no mesmo tamanho dos ícones do lucide.

interface Props {
  size?: number
  strokeWidth?: number
}

/** O cubo do Unity, redesenhado do logotipo. Pinta com a cor do texto, como os outros ícones da barra. */
export function UnityLogo({ size = 24 }: Props) {
  return (
    <svg className="logo unity-logo" width={size} height={size} viewBox="-60 -40 2024 2032" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M1695 0 1904 775 1785 976 1904 1176 1695 1951 917 1744 802 1543 568 1545 0 976 568 409 802 410 917 208Z M820 443 1415 290 1074 880 391 880Z M391 1072 1074 1072 1415 1660 820 1508Z M1240 976 1582 387 1747 976 1582 1565Z" />
    </svg>
  )
}

const RAYS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]

/** A estrela do Claude, com raios de comprimentos alternados. */
export function ClaudeLogo({ size = 24 }: Props) {
  return (
    <svg className="logo claude-logo" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {RAYS.map((angle, i) => (
        <rect key={angle} x="11" y={i % 2 ? 3.6 : 1.6} width="2" height={i % 2 ? 8.6 : 10.6} rx="1" transform={`rotate(${angle} 12 12)`} />
      ))}
    </svg>
  )
}
