# Pearl Code

Editor e leitor de código para desktop, feito com Electron, TypeScript, React e Monaco.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm install` | Instala as dependências |
| `npm run ferramentas` | Baixa para `tools/` os programas de Roblox (os outros comandos já chamam este) |
| `npm run dev` | Abre o app com recarga automática da interface |
| `npm test` | Compila e testa o app de verdade, ponta a ponta |
| `npm run dist` | Gera o instalador do Windows em `dist/` |

Para testar a versão empacotada, defina `PEARL_EXE` com o caminho de `dist/win-unpacked/Pearl Code.exe`
e rode `node --test --test-concurrency=1 tests/*.test.mjs`. Com `SHOTS=<pasta>`, os testes salvam imagens das telas.
O teste de C# precisa do .NET SDK 10 e baixa 67 MB; para evitar isso, aponte `PEARL_CSHARP` para uma pasta
com o servidor já extraído (a subpasta `tools/net10.0/win-x64` do pacote).

## Abrir pelo terminal

O instalador põe o comando `pearl` no PATH do usuário, como o `code` do VS Code: `pearl .` abre a pasta atual,
`pearl arquivo.cs:12` abre o arquivo na linha 12. Funciona no PowerShell, no cmd e no Git Bash, e o terminal volta na
hora. Terminais que já estavam abertos durante a instalação precisam ser reabertos; o terminal do próprio Pearl já
tem o comando. Os arquivos ficam em `build/bin/`, e o desinstalador tira a pasta do PATH.

## Onde fica cada coisa

- `src/shared/types.ts`: contrato entre os processos. Toda chamada nova começa aqui.
- `src/main/`: processo principal, com arquivos, busca (ripgrep), Git, terminal (node-pty),
  servidores de linguagem (`lsp.ts`) e janelas.
  - `roblox.ts`: API do Roblox, Rojo e StyLua.
  - `unity.ts`: reconhece projetos Unity, instala o pacote neles e lê o console.
  - `csharp.ts`: instala o servidor de C# da Microsoft quando alguém ativa a linguagem.
- `src/preload/`: a única ponte entre a interface e o sistema.
- `src/renderer/src/`
  - `commands.ts`: todos os comandos, menus e atalhos.
  - `editor.ts`: abas, documentos, divisões, salvar e comparar. Toda mudança nas divisões passa por `setGroups`.
  - `workspace.ts`: pasta aberta, árvore, busca e Git.
  - `lsp.ts`: inteligência de código (definição, referências, erros, renomear) pelo protocolo LSP.
  - `models.ts`: arquivos carregados só para consulta, sem aba.
  - `monaco.ts` e `themes.ts`: linguagens e cores.
  - `uitk/`: UI Toolkit do Unity. `uxml.ts` e `uss.ts` leem os arquivos, `screen.ts` aplica as regras, `paint.ts`
    desenha e `language.ts` dá as sugestões e os avisos. O visualizador é o `components/ScreenView.tsx`.
  - `components/`: a interface. As peças animadas ficam em `motion.tsx`.
  - `styles.css`: o visual. As regras da interface ficam dentro do `@scope`, que protege o Monaco e o terminal
    de nomes iguais aos nossos. Só o que deve mudar dentro deles fica fora.
- `unity/`: o pacote que vai para dentro dos projetos Unity, em C#.
- `i18n/`: tradução dos textos internos do Monaco.

## Revisar mudanças

A margem do editor marca o que mudou desde a última versão aceita: verde para linhas novas, azul para alteradas e uma
seta vermelha onde algo foi apagado. Clicar na marca mostra como era, com botões para desfazer ou aceitar só aquele
trecho. `Alt+F5` e `Shift+Alt+F5` andam entre as mudanças do arquivo.

`Ctrl+Shift+D`, ou o botão "Revisar" na área do Claude, junta todos os arquivos alterados em uma página, com o antes e o
depois lado a lado. **Aceitar** prepara o trecho para o commit (é o mesmo que o `git add -p`) e **Desfazer** devolve o
trecho ao que era; "Voltar atrás" recupera o último desfeito. A lista mostra tudo o que mudou na pasta, não só o que o
Claude fez.

O cálculo dos trechos fica em `src/renderer/src/review/`.

## Adicionar uma linguagem

Inclua o servidor em `src/main/lsp.ts` (como executar) e em `LANGUAGES`, `NAMES` e `LanguageServerId`
(quais arquivos ele atende). O resto do editor passa a usá-lo sozinho.

A interface roda isolada, sem acesso direto ao Node. Não use `git` ou `fs` fora de `src/main/`.

## Roblox e C#

As versões dos programas de terceiros ficam em `ferramentas.json`, com endereço e SHA-256. Um arquivo que não
confere é descartado. Só há versões para Windows 64 bits.

- O instalador leva `luau-lsp`, `rojo` e `stylua`. As licenças estão em `build/licencas-ferramentas.txt`.
- Os tipos e a documentação da API do Roblox não vão no instalador: o app baixa de `luau-lsp.pages.dev`
  e renova a cópia a cada sete dias.
- O servidor de C# executa as regras de compilação do projeto para entendê-lo. Por isso o app só o liga
  nas pastas em que a pessoa confirmou que confia.

## Unity

O comando "Unity: conectar este projeto…" copia a pasta `unity/` para `Packages/com.pearlcode.unity` do projeto.
Os dois lados conversam por arquivos em `Library/PearlCode`, sem porta de rede:

- `app.json`: o Pearl Code grava onde está instalado, para o Unity saber o que abrir.
- `console.jsonl`: o pacote grava o console, uma mensagem por linha.

Ao abrir um script, o pacote chama `Pearl Code.exe <projeto> <arquivo>:<linha>:<coluna>`. Os `.csproj` saem do
gerador do pacote oficial `com.unity.ide.visualstudio`. Ao mudar algo em `unity/`, aumente a versão em
`unity/package.json`; é por ela que o editor oferece a atualização.

O `tests/unity.test.mjs` imita o console. Para testar também o C# com as bibliotecas do Unity, aponte `PEARL_UNITY`
para um projeto que já tenha os `.csproj` gerados pelo pacote; o teste usa uma cópia.

### Área do Unity

Em projetos Unity, a barra lateral ganha o botão com o cubo do Unity (`Ctrl+Shift+U`): versão do projeto, situação da
conexão, abrir o projeto no Unity da versão certa (procurado nas pastas do Unity Hub), novo script, console, os erros
recentes e a lista das telas do UI Toolkit.

### Telas do UI Toolkit

Com um `.uxml` ou `.uss` aberto, `Ctrl+K V` (ou o botão "Ver a tela") mostra a tela ao lado, redesenhada enquanto se
digita. Clicar em um elemento leva à linha dele e lista as regras aplicadas, com o arquivo e a linha de cada uma.

O desenho é do Pearl Code, sem abrir o Unity, então há limites: o que o C# preenche fica vazio, componentes próprios
do projeto aparecem como uma caixa, e fontes, sombras e bordas não saem idênticas. As medidas padrão em `uitk/theme.ts`
e as contas de escala e de espaço entre letras foram conferidas no Unity 6000.6; o `tests/telas.test.mjs` as protege.

## Claude

O botão com a estrela do Claude (`Ctrl+Shift+L`) abre o Claude Code em um terminal na barra lateral, na pasta do
projeto. O Pearl Code só usa o comando `claude` que já estiver instalado, e nunca instala nem baixa nada. Com o Claude em
uso, os atalhos com `Ctrl` e uma letra vão para ele, e só os com `Ctrl+Shift` ficam com o editor. O botão `@` escreve o
caminho do arquivo aberto na conversa. O `tests/barra.test.mjs` usa um `claude.cmd` falso, para não gastar a conta de
ninguém.

## Temas

Além do Pearl escuro e do Pearl claro, há seis temas tirados de quadros de Johannes Vermeer: *Moça com Brinco de
Pérola*, *O Astrônomo*, *Moça com Chapéu Vermelho* e *Mulher de Azul Lendo uma Carta* (escuros), *A Leiteira* e
*Vista de Delft* (claros). Escolha em "Escolher tema…" (`Ctrl+K Ctrl+T` ou o botão de paleta no topo); percorrer a
lista mostra cada tema na hora, e `Esc` volta ao anterior.

Todas as cores ficam em `src/shared/themes.ts`. O `tests/temas.test.mjs` confere o contraste de cada tema, então
um tema novo só passa se continuar legível.

## Símbolo

O símbolo é a *Moça com Brinco de Pérola*, de Johannes Vermeer (c. 1665), obra em domínio público.
O ícone do aplicativo fica em `build/icon.png` e as versões da interface em `src/renderer/src/assets/`.
