declare module 'virtual:monaco-pt-br'
declare namespace React {
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined
  }
}
