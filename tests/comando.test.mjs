// O comando "pearl" do terminal. O PATH é testado em uma chave à parte do registro, nunca no PATH de verdade.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { after, test } from 'node:test'

const script = resolve(import.meta.dirname, '../build/bin/caminho.ps1')
const key = `Software\\PearlCodeTeste-${process.pid}`
const ps = (code) =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], { encoding: 'utf8' }).trim()
const set = (value, kind = 'ExpandString') =>
  ps(`$r=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}'); ${value === null ? "if ($r.GetValueNames() -contains 'Path') { $r.DeleteValue('Path') }" : `$r.SetValue('Path','${value}','${kind}')`}; $r.Close()`)
const get = () =>
  ps(`$r=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); if ($r.GetValueNames() -contains 'Path') { "$($r.GetValueKind('Path'))|$($r.GetValue('Path','','DoNotExpandEnvironmentNames'))" } else { '-' }; $r.Close()`)
const run = (action, folder) =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, `-${action}`, folder, '-Chave', key])

after(() => ps(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${key}', $false)`))

test('o instalador põe a pasta no PATH uma vez só e tira sem mexer no resto', { skip: process.platform !== 'win32' }, () => {
  const bin = 'C:\\Jogos\\Pearl Code\\resources\\bin'
  set(`%USERPROFILE%\\bin;C:\\A;${bin}\\;C:\\B`)
  run('Adicionar', bin)
  assert.equal(get(), `ExpandString|%USERPROFILE%\\bin;C:\\A;C:\\B;${bin}`)
  run('Adicionar', bin)
  assert.equal(get(), `ExpandString|%USERPROFILE%\\bin;C:\\A;C:\\B;${bin}`)
  run('Remover', bin.toUpperCase())
  assert.equal(get(), 'ExpandString|%USERPROFILE%\\bin;C:\\A;C:\\B')
  run('Remover', bin)
  assert.equal(get(), 'ExpandString|%USERPROFILE%\\bin;C:\\A;C:\\B')
  set('C:\\A', 'String')
  run('Adicionar', bin)
  assert.equal(get(), `String|C:\\A;${bin}`)
  set(null)
  run('Adicionar', bin)
  assert.equal(get(), `ExpandString|${bin}`)
  run('Remover', bin)
  assert.equal(get(), '-')
})

test('o comando acha o Pearl Code e não prende o terminal', () => {
  const cmd = readFileSync(resolve(import.meta.dirname, '../build/bin/pearl.cmd'), 'utf8')
  assert.match(cmd, /\r\n/)
  assert.match(cmd, /start "" "%~dp0\.\.\\\.\.\\Pearl Code\.exe" %\*/)
  const sh = readFileSync(resolve(import.meta.dirname, '../build/bin/pearl'), 'utf8')
  assert.doesNotMatch(sh, /\r/)
  assert.match(sh, /"\$dir\/\.\.\/\.\.\/Pearl Code\.exe" "\$@"/)
  const build = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')).build
  assert.ok(build.extraResources.some((r) => r.from === 'build/bin' && r.to === 'bin'))
  assert.equal(build.nsis.include, 'build/instalador.nsh')
})
