import { useState } from 'react'
import { CaseSensitive, ChevronRight, Regex, WholeWord } from 'lucide-react'
import { run } from '../commands'
import { openFile } from '../editor'
import { attempt, basename, useStore } from '../store'
import { runSearch, updateSearch } from '../workspace'
import { FileIcon } from './FileIcon'

const toggles = [
  { key: 'caseSensitive', label: 'Diferenciar maiúsculas e minúsculas', icon: CaseSensitive },
  { key: 'wholeWord', label: 'Só palavras inteiras', icon: WholeWord },
  { key: 'regex', label: 'Usar expressão regular', icon: Regex }
] as const

export function SearchView() {
  const { root, search, searchResult: result, searchError, searching } = useStore()
  const [closed, setClosed] = useState<Record<string, boolean>>({})

  const summary = searchError
    ? searchError
    : !search.query
      ? 'Digite para buscar em todos os arquivos da pasta.'
      : !result
        ? 'Buscando…'
        : !result.total
          ? 'Nenhum resultado. Confira os filtros e o .gitignore.'
          : `${result.truncated ? 'Primeiros ' : ''}${result.total} ${result.total === 1 ? 'resultado' : 'resultados'} em ${result.files.length} ${result.files.length === 1 ? 'arquivo' : 'arquivos'}`

  return (
    <>
      <header className="side-head"><h2>Buscar</h2></header>
      {!root ? (
        <div className="empty">
          <p>Abra uma pasta para buscar nos arquivos.</p>
          <button className="primary" onClick={() => run('folder.open')}>Abrir pasta</button>
        </div>
      ) : (
        <>
          <form className="search-form" onSubmit={(e) => { e.preventDefault(); void runSearch() }}>
            <div className="field">
              <input
                data-autofocus="search"
                aria-label="Texto a buscar"
                placeholder="Buscar"
                spellCheck={false}
                value={search.query}
                onChange={(e) => updateSearch({ query: e.target.value })}
              />
              {toggles.map(({ key, label, icon: Icon }) => (
                <button key={key} type="button" title={label} aria-label={label} aria-pressed={search[key]} onClick={() => updateSearch({ [key]: !search[key] })}>
                  <Icon size={15} />
                </button>
              ))}
            </div>
            <input aria-label="Arquivos a incluir" placeholder="Incluir: src, *.ts" spellCheck={false} value={search.include} onChange={(e) => updateSearch({ include: e.target.value })} />
            <input aria-label="Arquivos a excluir" placeholder="Excluir: dist, *.min.js" spellCheck={false} value={search.exclude} onChange={(e) => updateSearch({ exclude: e.target.value })} />
          </form>
          <p className="search-summary" data-error={!!searchError || undefined} data-busy={searching || undefined} role="status">{summary}</p>
          <div className="results">
            {result?.files.map((file) => (
              <section key={file.path} style={{ containIntrinsicHeight: 24 + (closed[file.path] ? 0 : file.matches.length * 22) }}>
                <button className="result-file" aria-expanded={!closed[file.path]} title={file.path} onClick={() => setClosed((c) => ({ ...c, [file.path]: !c[file.path] }))}>
                  <ChevronRight className="twist" size={14} />
                  <FileIcon name={file.rel} />
                  <span className="label">{basename(file.rel)}</span>
                  <span className="dir">{file.rel.replace(/[\\/]?[^\\/]*$/, '')}</span>
                  <span className="count">{file.matches.length}</span>
                </button>
                {!closed[file.path] &&
                  file.matches.map((match, i) => (
                    <button
                      key={i}
                      className="result-line"
                      title={`Linha ${match.line}`}
                      onClick={() => attempt(() => openFile(file.path, { preview: true, focus: false, at: match }))}
                      onDoubleClick={() => attempt(() => openFile(file.path, { at: match }))}
                    >
                      {match.preview.slice(0, match.hlStart)}
                      <mark>{match.preview.slice(match.hlStart, match.hlEnd)}</mark>
                      {match.preview.slice(match.hlEnd)}
                    </button>
                  ))}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  )
}
