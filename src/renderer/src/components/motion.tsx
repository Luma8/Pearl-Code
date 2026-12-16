import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { animated } from '../store'

/** Fundo iluminado que desliza até o item escolhido (aria-selected ou aria-pressed) do elemento pai. */
export function Glider() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const self = ref.current!
    const target = self.parentElement!.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]')
    self.toggleAttribute('data-on', !!target)
    if (!target) return
    self.style.setProperty('--x', `${target.offsetLeft}px`)
    self.style.setProperty('--y', `${target.offsetTop}px`)
    self.style.setProperty('--w', `${target.offsetWidth}px`)
    self.style.setProperty('--h', `${target.offsetHeight}px`)
    // Da primeira vez já nasce no lugar, sem voar do canto.
    if (!self.hasAttribute('data-ready')) requestAnimationFrame(() => self.setAttribute('data-ready', ''))
  })
  return <span ref={ref} className="glider" aria-hidden="true" />
}

/** Texto em que só as letras que mudaram giram para o novo valor. */
export function Roll({ text }: { text: string }) {
  return (
    <span className="roll">
      {[...text].map((char, i) => (
        <span key={`${i}${char}`}>{char}</span>
      ))}
    </span>
  )
}

/** Escreve cada frase letra por letra, apaga e passa para a próxima. */
export function Typewriter({ lines }: { lines: string[] }) {
  const [index, setIndex] = useState(0)
  const [length, setLength] = useState(0)
  const [erasing, setErasing] = useState(false)
  const line = lines[index % lines.length]

  useEffect(() => {
    const next = () => {
      setErasing(false)
      setIndex((i) => i + 1)
    }
    if (!animated()) {
      setLength(line.length)
      const timer = setTimeout(next, 7000)
      return () => clearTimeout(timer)
    }
    const step = erasing
      ? length > 0
        ? { wait: 12, run: () => setLength(length - 1) }
        : { wait: 250, run: next }
      : length < line.length
        ? { wait: 30, run: () => setLength(length + 1) }
        : { wait: 4500, run: () => setErasing(true) }
    const timer = setTimeout(step.run, step.wait)
    return () => clearTimeout(timer)
  }, [line, length, erasing])

  return (
    <>
      {line.slice(0, length)}
      <span className="typing-caret" />
    </>
  )
}
