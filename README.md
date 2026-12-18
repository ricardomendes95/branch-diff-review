# Branch Diff Review

A experiência do **Files Changed** do GitHub, dentro do VS Code. Escolhe uma
branch base (ambiente) e revisa tudo que você mudou antes de abrir a PR.

## Como rodar (sem build)

1. Ponha esta pasta no VS Code (`File > Open Folder`).
2. Aperte **F5**. Abre uma segunda janela (Extension Development Host) com a extensão ativa.
3. Nessa janela, abra um projeto seu com Git e vá no painel **Source Control** → view **"Changes Review"**.
4. Clique no ícone **⎇ (comparar)** no topo da view para escolher a base (ex: `origin/develop`, `origin/stage`).

Para instalar de vez no seu VS Code: copie a pasta para
`~/.vscode/extensions/branch-diff-review/` e reinicie. (Ou empacote com `vsce package` se quiser um `.vsix`.)

## O que faz

- **Árvore estilo GitHub** — arquivos agrupados por pasta, com pastas de filho único colapsadas (`src/components`).
- **Base = merge-base** — usa o `...` de três pontos da PR, incluindo alterações **não commitadas**. Só o que *você* mexeu.
- **Diff nativo** — clique no arquivo abre o diff editor do VS Code (base ↔ atual). Ciente de renames (usa o caminho antigo na base).
- **Checklist de revisão** — checkbox nativo por arquivo, **persistente** entre sessões. Se o arquivo mudar depois de revisado, volta a "não revisado".
- **Progresso** — no cabeçalho da view: `12 arquivos · +340 −88 · 5/12 revisados`. Ao chegar em 100%: `✔ pronta para PR`. Badge com o número de pendentes.
- **Flags automáticas** — sinaliza `console.log`, `debugger`, `TODO`, `FIXME` nas linhas **adicionadas** (⚠N no arquivo + detalhe no tooltip). Configurável.
- **Notas locais** — anote lembretes por arquivo (`⚠ remover console.log`). Ficam só no seu VS Code, como filhos do arquivo na árvore. Clique remove.
- **Filtros** — somente TS/TSX, ocultar revisados, e ignore-globs configuráveis (`package-lock`, snapshots, `dist/`…).
- **Abrir PR** — monta a URL de compare do GitHub (`base...branch?expand=1`) a partir do remote `origin`.

## Atalhos (com a view em foco)

| Atalho | Ação |
|---|---|
| `Alt + N` / `Alt + P` | próximo / anterior arquivo (revela + abre diff) |
| `Ctrl + Shift + R` | marcar/desmarcar revisado |
| `Ctrl + Shift + D` | abrir diff do selecionado |

## Configuração (`settings.json`)

```jsonc
"branchDiffReview.defaultBase": "origin/develop",
"branchDiffReview.ignore": ["package-lock.json", "**/*.snap", "dist/**"],
"branchDiffReview.flagPatterns": ["console.log", "debugger", "TODO", "FIXME"]
```

## Limitações conhecidas

- Arquivo **deletado** abre a versão base (read-only) em vez de um diff lado-a-lado com vazio.
- A "assinatura" que reseta o revisado usa contagem de linhas (`+add/−del`); uma edição que não muda a contagem de linhas não reseta sozinha (dê refresh).
- Paths com caracteres muito exóticos podem escapar do parser do diff.
