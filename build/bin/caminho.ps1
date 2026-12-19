# Põe ou tira a pasta do comando "pearl" do PATH da pessoa. Quem chama é o instalador.
# Lê o PATH sem expandir os %NOMES%, para devolver as outras pastas exatamente como estavam.
param([string]$Adicionar, [string]$Remover, [string]$Chave = 'Environment')

$pasta = if ($Adicionar) { $Adicionar } else { $Remover }
if (-not $pasta) { exit 1 }
$registro = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($Chave)
try {
  $existe = $registro.GetValueNames() -contains 'Path'
  $atual = [string]$registro.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  $tipo = if ($existe) { $registro.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
  $iguais = { param($a) $a.Trim().TrimEnd('\') -eq $pasta.TrimEnd('\') }
  $partes = @($atual -split ';' | Where-Object { $_ -and -not (& $iguais $_) })
  if ($Adicionar) { $partes += $pasta }
  $novo = $partes -join ';'
  if ($novo -ceq $atual) { exit 0 }
  if ($novo) { $registro.SetValue('Path', $novo, $tipo) } elseif ($existe) { $registro.DeleteValue('Path') }
} finally {
  $registro.Close()
}
