// Cada tipo tem uma sigla curta e uma das cores do tema (--c-*).
const types: Record<string, [label: string, color: string]> = {
  ts: ['TS', 'blue'],
  mts: ['TS', 'blue'],
  cts: ['TS', 'blue'],
  tsx: ['TX', 'cyan'],
  js: ['JS', 'yellow'],
  mjs: ['JS', 'yellow'],
  cjs: ['JS', 'yellow'],
  jsx: ['JX', 'cyan'],
  json: ['{}', 'yellow'],
  html: ['<>', 'orange'],
  css: ['#', 'blue'],
  scss: ['#', 'red'],
  less: ['#', 'violet'],
  vue: ['V', 'green'],
  svelte: ['S', 'orange'],
  md: ['M↓', 'blue'],
  mdx: ['M↓', 'yellow'],
  py: ['PY', 'blue'],
  java: ['JV', 'orange'],
  kt: ['KT', 'violet'],
  cs: ['C#', 'violet'],
  c: ['C', 'blue'],
  h: ['H', 'violet'],
  cpp: ['C+', 'blue'],
  hpp: ['H+', 'violet'],
  rs: ['RS', 'orange'],
  go: ['GO', 'cyan'],
  php: ['PH', 'violet'],
  rb: ['RB', 'red'],
  lua: ['LU', 'blue'],
  luau: ['LU', 'cyan'],
  csproj: ['C#', 'muted'],
  sln: ['C#', 'muted'],
  slnx: ['C#', 'muted'],
  swift: ['SW', 'orange'],
  dart: ['DA', 'cyan'],
  sql: ['DB', 'cyan'],
  sh: ['$', 'green'],
  ps1: ['>_', 'blue'],
  bat: ['>_', 'green'],
  yml: ['Y', 'red'],
  yaml: ['Y', 'red'],
  toml: ['T', 'orange'],
  xml: ['<>', 'green'],
  uxml: ['UX', 'cyan'],
  uss: ['US', 'blue'],
  tss: ['US', 'violet'],
  shader: ['SH', 'violet'],
  hlsl: ['SH', 'blue'],
  cginc: ['SH', 'blue'],
  compute: ['SH', 'orange'],
  asmdef: ['{}', 'muted'],
  svg: ['◇', 'yellow'],
  png: ['▣', 'violet'],
  jpg: ['▣', 'violet'],
  jpeg: ['▣', 'violet'],
  gif: ['▣', 'violet'],
  webp: ['▣', 'violet'],
  ico: ['▣', 'violet'],
  lock: ['•', 'muted']
}
const names: Record<string, [string, string]> = {
  dockerfile: ['DK', 'blue'],
  makefile: ['MK', 'orange'],
  '.gitignore': ['G', 'red'],
  '.gitattributes': ['G', 'red'],
  license: ['§', 'yellow']
}

export function FileIcon({ name }: { name: string }) {
  const lower = name.toLowerCase()
  const [label, color] = names[lower] ??
    (lower.startsWith('.env') ? ['E', 'yellow'] : types[lower.split('.').at(-1)!]) ?? ['≡', 'muted']
  return (
    <span className="file-icon" style={{ '--c': `var(--c-${color})` }} aria-hidden="true">
      {label}
    </span>
  )
}
