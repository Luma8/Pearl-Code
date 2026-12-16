import { spawn } from 'node:child_process'
import { join, normalize } from 'node:path'
import type { GitChange, GitStatus } from '../shared/types'

// core.fsmonitor pode apontar para um programa qualquer dentro do .git/config de um projeto
// baixado; desligar evita executá-lo só por abrir a pasta.
const SAFE = ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false']

function git(cwd: string, args: string[], input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...SAFE, ...args], {
      cwd,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' }
    })
    const out: Buffer[] = []
    let err = ''
    child.stdout.on('data', (chunk) => out.push(chunk))
    child.stderr.on('data', (chunk) => (err += chunk))
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'ENOENT' ? new Error('Git não encontrado. Instale em git-scm.com e reabra o Pearl Code.') : error)
    )
    child.on('close', (code) =>
      code === 0
        ? resolve(Buffer.concat(out))
        : reject(new Error(err.trim() || Buffer.concat(out).toString().trim() || `git ${args[0]} falhou (${code})`))
    )
    child.stdin.on('error', () => {})
    child.stdin.end(input ?? '')
  })
}

const text = async (cwd: string, args: string[]): Promise<string> => (await git(cwd, args)).toString().trim()

async function repoOf(root: string): Promise<string | null> {
  try {
    return normalize(await text(root, ['rev-parse', '--show-toplevel']))
  } catch {
    return null
  }
}

async function requireRepo(root: string): Promise<string> {
  const repo = await repoOf(root)
  if (!repo) throw new Error('Esta pasta não é um repositório Git.')
  return repo
}

export async function status(root: string): Promise<GitStatus | null> {
  const repo = await repoOf(root)
  if (!repo) return null
  const raw = await git(repo, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'])
  const result: GitStatus = {
    repo,
    branch: '',
    upstream: null,
    ahead: 0,
    behind: 0,
    hasCommits: true,
    staged: [],
    changes: []
  }
  let oid = ''
  const change = (rel: string, code: string, from?: string): GitChange => ({
    path: join(repo, rel),
    rel,
    status: code,
    from
  })
  const records = raw.toString().split('\0')

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    const fields = record.split(' ')
    if (record.startsWith('# branch.oid ')) {
      oid = fields[2]
      result.hasCommits = oid !== '(initial)'
    } else if (record.startsWith('# branch.head ')) {
      result.branch = fields[2] === '(detached)' ? oid.slice(0, 7) : fields[2]
    } else if (record.startsWith('# branch.upstream ')) result.upstream = fields[2]
    else if (record.startsWith('# branch.ab ')) {
      result.ahead = Number(fields[2])
      result.behind = Math.abs(Number(fields[3]))
    } else if (fields[0] === '1' || fields[0] === '2') {
      const renamed = fields[0] === '2'
      const rel = fields.slice(renamed ? 9 : 8).join(' ')
      const from = renamed ? records[++i] : undefined
      const [index, worktree] = fields[1]
      if (index !== '.') result.staged.push(change(rel, index, from))
      if (worktree !== '.') result.changes.push(change(rel, worktree))
    } else if (fields[0] === 'u') result.changes.push(change(fields.slice(10).join(' '), 'C'))
    else if (fields[0] === '?') result.changes.push(change(record.slice(2), 'U'))
  }
  return result
}

export const init = (root: string): Promise<unknown> => git(root, ['init'])

/** Passa os caminhos por stdin: listas grandes estouram o limite da linha de comando do Windows. */
async function withPaths(root: string, args: string[], rels: string[]): Promise<void> {
  if (rels.length)
    await git(await requireRepo(root), [...args, '--pathspec-from-file=-', '--pathspec-file-nul'], rels.join('\0'))
}

export const stage = (root: string, rels: string[]): Promise<void> => withPaths(root, ['add', '-A'], rels)

export async function unstage(root: string, rels: string[]): Promise<void> {
  const hasHead = await git(root, ['rev-parse', '--verify', 'HEAD']).then(
    () => true,
    () => false
  )
  await withPaths(root, hasHead ? ['reset', '-q'] : ['rm', '--cached', '-q', '-f'], rels)
}

export async function discard(
  root: string,
  changes: GitChange[],
  trash: (path: string) => Promise<void>
): Promise<void> {
  const tracked = changes.filter((c) => c.status !== 'U')
  await withPaths(
    root,
    ['restore', '--worktree'],
    tracked.map((c) => c.rel)
  )
  for (const item of changes.filter((c) => c.status === 'U')) await trash(item.path)
}

export async function commit(root: string, message: string): Promise<void> {
  await git(await requireRepo(root), ['commit', '-F', '-'], message)
}

/** Versão de comparação: HEAD para o que está preparado, índice para o que não está. */
export async function show(root: string, rel: string, staged: boolean): Promise<Buffer> {
  return git(await requireRepo(root), ['show', `${staged ? 'HEAD' : ''}:${rel}`]).catch(() => Buffer.alloc(0))
}

export async function branches(root: string): Promise<string[]> {
  const out = await text(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads'])
  return out.split('\n').filter(Boolean)
}

export async function checkout(root: string, branch: string, create: boolean): Promise<void> {
  if (branch.startsWith('-')) throw new Error('Nome de branch inválido.')
  await git(root, create ? ['switch', '-c', branch] : ['switch', branch])
}

export async function push(root: string): Promise<void> {
  const current = await status(root)
  if (current?.upstream) {
    await git(root, ['push'])
    return
  }
  const remote = (await text(root, ['remote'])).split('\n')[0]
  if (!remote) throw new Error('Nenhum repositório remoto configurado. Use "git remote add origin <url>" no terminal.')
  await git(root, ['push', '-u', remote, 'HEAD'])
}

export const pull = (root: string): Promise<unknown> => git(root, ['pull'])
