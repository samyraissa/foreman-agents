<h1 align="center">foreman-agents</h1>

<h3 align="center">Acompanhe seus agentes de código trabalhando em um escritório em pixel art, ao vivo</h3>

<p align="center"><a href="README.md">English</a> • <b>Português (Brasil)</b></p>

<div align="center">

[![Versão](https://img.shields.io/github/v/release/samyraissa/foreman-agents?style=flat&label=vers%C3%A3o)](https://github.com/samyraissa/foreman-agents/releases)
[![Lançada em](https://img.shields.io/github/release-date/samyraissa/foreman-agents?style=flat&label=lan%C3%A7ada%20em)](CHANGELOG.md)
[![CI](https://github.com/samyraissa/foreman-agents/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/samyraissa/foreman-agents/actions/workflows/ci.yml)
[![Issues abertas](https://img.shields.io/github/issues/samyraissa/foreman-agents?style=flat&label=issues%20abertas)](https://github.com/samyraissa/foreman-agents/issues)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue?style=flat)](LICENSE)

</div>

<p align="center">
  <img src="docs/media/demo-iso.gif" alt="Escritório isométrico do foreman-agents: agentes trabalham nas mesas, três esperam na sala de espera com balões e um caminha até a sala de concluídos" width="960">
</p>

O foreman-agents abre uma página no seu navegador em que cada sessão do Claude Code é um andar do escritório e cada subagente é um personagem em uma mesa. Em um relance você vê:

- **quem está trabalhando**, e em quê;
- **quem espera por você**, com um balão e, se quiser, notificação ou som;
- **quem terminou ou falhou.**

O painel roda só no seu computador, com interface em português, inglês e turco.

## Por onde começar

| Eu quero… | Vá para | Precisa de |
|---|---|---|
| Só ver como é | [Experimente em um minuto](#experimente-em-um-minuto) | Node.js |
| Ver minhas sessões do Claude Code | [Instale](#instale) | Node.js, `jq`, Git e Claude Code |
| Pôr vários agentes no mesmo objetivo | [Monte uma equipe](#monte-uma-equipe) | Node.js e ao menos um agente instalado |
| Pedir uma segunda opinião dentro da conversa | [Use como servidor MCP](#use-como-servidor-mcp) | Node.js e os agentes que vai chamar |
| Resolver um problema | [Algo não funciona?](#algo-não-funciona) | |

## Experimente em um minuto

Veja uma demonstração com sessões fictícias, sem instalar o projeto. Você só precisa do [Node.js](https://nodejs.org/) 22.18 ou mais recente.

```sh
npx -y https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz simulate --scenario pixel --port 4787
```

Abra <http://127.0.0.1:4787/>. Para parar, pressione `Ctrl+C` no terminal. Para ver em português, use o botão ⚙.

<details>
<summary><b>Outras cenas para testar</b></summary>

<br>

Troque `pixel` no comando por um destes nomes:

| Cena | O que acontece |
|---|---|
| `pixel` | Um passeio pelo escritório |
| `hybrid` | Andares cheios de agentes |
| `done` | A sala de concluídos lotada |
| `fire` | A sala de servidores pega fogo e os bombeiros aparecem |
| `ask` | O agente principal faz uma pergunta e você responde pela página |
| `team` | Uma equipe de agentes trabalhando junta |

</details>

## Instale

### 1. Instale as ferramentas

Você precisa do [Claude Code](https://docs.anthropic.com/en/docs/claude-code) e das ferramentas abaixo. Clique no seu sistema:

<details>
<summary><b>Windows</b></summary>

```powershell
winget install OpenJS.NodeJS.LTS
winget install jqlang.jq
winget install Git.Git
```

</details>

<details>
<summary><b>macOS</b></summary>

```sh
brew install node jq
```

</details>

<details>
<summary><b>Linux</b></summary>

<br>

Os testes automáticos passam, mas ainda não houve uso no dia a dia. Instale Node.js 22.18 ou mais recente, `jq`, `git` e `curl` com o gerenciador de pacotes da sua distribuição.

</details>

Depois, abra um terminal novo.

### 2. Instale o plugin

```sh
claude plugin marketplace add samyraissa/foreman-agents
claude plugin install foreman-agents@foreman-agents
```

### 3. Abra o escritório

1. Reinicie o Claude Code.
2. Dentro dele, digite `/foreman-agents start`.
3. Abra o endereço que aparecer, normalmente <http://127.0.0.1:4790/>.

Dê uma tarefa ao Claude Code e o andar dele aparece. Para fechar o escritório, digite `/foreman-agents stop`.

<details>
<summary><b>Prefere que o próprio agente instale?</b></summary>

<br>

Cole isto no Claude Code:

```text
Instale o foreman-agents seguindo https://raw.githubusercontent.com/samyraissa/foreman-agents/main/INSTALL.md
```

</details>

<details>
<summary><b>Atualizar ou desinstalar</b></summary>

<br>

Para atualizar, rode o comando e reinicie o Claude Code:

```sh
claude plugin update foreman-agents@foreman-agents
```

Para desinstalar, digite antes `/foreman-agents stop` e depois rode:

```sh
claude plugin uninstall foreman-agents@foreman-agents
```

Para instalar a partir de um clone ou apagar todos os arquivos restantes, siga o [INSTALL.md](INSTALL.md) (em inglês).

</details>

## Use no dia a dia

- **Trocar de andar:** escolha uma sessão na barra lateral esquerda.
- **Ver o que um agente está fazendo:** clique nele para abrir os detalhes e um terminal somente leitura.
- **Descobrir quem precisa de você:** olhe a sala de espera. Sino ou sirene significa que você precisa agir.
- **Mudar visualização, idioma, som ou notificações:** use o botão ⚙.

<details>
<summary><b>Veja as três visualizações</b></summary>

<br>

| Escritório em pixel art | Híbrida | Kanban |
|:---:|:---:|:---:|
| <img src="docs/media/office-iso.png" alt="Escritório em estilo isométrico"> | <img src="docs/media/hybrid.png" alt="Visualização híbrida: cartões de etapa em volta do agente principal"> | <img src="docs/media/kanban.png" alt="Visualização Kanban: uma faixa por sessão"> |

</details>

<details>
<summary><b>O que significam o fogo e a maca?</b></summary>

<br>

| Chama no monitor | Incêndio nos servidores | Maca |
|:---:|:---:|:---:|
| <img src="docs/media/desk-flames.gif" alt="Subagentes com uma chama no monitor"> | <img src="docs/media/server-fire.gif" alt="Bombeiros apagam o incêndio na sala de servidores"> | <img src="docs/media/medics.gif" alt="Socorristas levam um subagente que falhou"> |
| O agente trabalha há mais de 10 minutos | Cinco agentes passaram de 30 minutos cada | O agente falhou |

O gato, os entregadores e todo o resto estão em [What you see](docs/features.md) (em inglês).

</details>

## Monte uma equipe

No modo equipe, vários agentes recebem um único objetivo: Codex, OpenCode, Claude Code, Google Antigravity e Hermes. Eles dividem o trabalho, trocam mensagens e revisam o resultado. Você precisa de ao menos um deles instalado e com login feito. Se você não escolher, a equipe usa Codex e OpenCode.

**1. Instale o comando `foreman-agents` e inicie o painel:**

```sh
npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz
foreman-agents serve
```

Se o painel do plugin já estiver aberto (`/foreman-agents start`), pule o `serve`: as equipes aparecem nele.

**2. Em outro terminal, dê um objetivo à equipe:**

```sh
foreman-agents team run --project /caminho/do/projeto --agents claude,codex --goal "Adicione validação de entrada e peça a revisão de outro integrante"
```

**3. Abra o link que aparecer** para acompanhar o plano, as tarefas e as mensagens.

> [!IMPORTANT]
> Os integrantes trabalham sem pedir sua aprovação antes. O Codex edita arquivos e roda comandos dentro do projeto, então faça commit do seu trabalho antes de começar. Cada agente usa a sua própria conta no provedor dele, e esse uso pode ter custo.

> [!TIP]
> `foreman-agents doctor` mostra quais agentes e ferramentas auxiliares foram encontrados e como instalar os que faltam.

Permissões, escolha de modelos, memória compartilhada, economia de tokens e a configuração do Hermes e do Antigravity estão em [Team mode](docs/team-mode.md) (em inglês).

## Use como servidor MCP

Assim, o agente com quem você conversa ganha uma equipe para pedir uma segunda opinião ou delegar trabalho. Na pasta do seu projeto, instale o comando e registre o servidor:

```sh
npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz
claude mcp add --transport stdio --scope local foreman_team -- foreman-agents team mcp --lead claude --agents claude,codex
```

Reinicie o Claude Code e peça, por exemplo: *"use o foreman_team para ter uma segunda opinião sobre esta mudança"*. Em `--agents`, coloque os agentes que você tem.

<details>
<summary><b>Configurar em outro cliente MCP</b></summary>

<br>

```json
{
  "mcpServers": {
    "foreman_team": {
      "command": "foreman-agents",
      "args": ["team", "mcp", "--lead", "codex", "--agents", "codex,claude", "--project", "/caminho/absoluto/do/projeto"]
    }
  }
}
```

</details>

Para atualizar, rode de novo a linha do `npm install -g`. Veja mais em [Team mode](docs/team-mode.md#use-an-interactive-session-as-the-lead) (em inglês).

## Algo não funciona?

Clique no problema:

<details>
<summary><b>O escritório está vazio</b></summary>

<br>

Reinicie o Claude Code: as sessões que já estavam abertas não aparecem. Depois, confira se `jq --version` funciona; no Windows, rode no Git Bash.

</details>

<details>
<summary><b><code>/foreman-agents</code> não é encontrado</b></summary>

<br>

Reinicie o Claude Code ou rode `/reload-plugins`. Se outra skill tiver o mesmo nome, use `/foreman-agents:foreman-agents`.

</details>

<details>
<summary><b>A página não abre</b></summary>

<br>

Digite `/foreman-agents status` e depois `/foreman-agents start`.

</details>

<details>
<summary><b>A porta está ocupada</b></summary>

<br>

Coloque `port=4800` em `~/.claude/foreman-agents.conf` e inicie de novo.

</details>

<details>
<summary><b>O terminal não reconhece o comando <code>foreman-agents</code></b></summary>

<br>

Rode a linha do `npm install -g` de [Monte uma equipe](#monte-uma-equipe) e abra um terminal novo.

</details>

<details>
<summary><b>Cada evento aparece duas vezes</b></summary>

<br>

O plugin e uma instalação por clone ou npm estão ligados ao Claude Code ao mesmo tempo. Fique com um só: veja o [INSTALL.md](INSTALL.md) (em inglês).

</details>

Ainda com problema? [Abra uma issue](https://github.com/samyraissa/foreman-agents/issues). Ideias também são bem-vindas.

## Privacidade

- O painel atende só em `127.0.0.1`: outros computadores não conseguem acessá-lo, e ele não carrega nada da internet.
- Os hooks guardam trechos curtos dos prompts e caminhos de arquivos em `~/.claude/foreman-agents`, no seu computador.
- No modo equipe, cada agente envia o objetivo e o contexto do projeto ao provedor do modelo dele, como já faz quando você o usa diretamente.

Detalhes em [Privacy](docs/reference.md#privacy) (em inglês).

## Documentação

Por enquanto, em inglês:

- [INSTALL.md](INSTALL.md): todos os passos para instalar, conferir e desinstalar
- [What you see](docs/features.md): o escritório, as visualizações e o significado de cada animação
- [Team mode](docs/team-mode.md): equipes, permissões, modelos e memória compartilhada
- [Reference](docs/reference.md): comandos, configurações, funcionamento e desenvolvimento
- [CHANGELOG.md](CHANGELOG.md): o que mudou em cada versão

## Créditos e licenças

O foreman-agents é baseado no [foreman-vision](https://github.com/ilkemerol/foreman-vision-pub), de İlkem Erol (licença MIT). Ele acrescenta o modo equipe e a interface em português, é mantido separadamente e pode ser instalado ao lado do original. O código próprio usa a [licença MIT](LICENSE).

Os personagens e móveis vêm do [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents), de Pablo De Lucca, e as animações, do [LottieFiles](https://lottiefiles.com). A lista completa de autores e licenças de terceiros está em [Credits and licenses](README.md#credits-and-licenses).

Os nomes e logotipos de produtos são marcas de seus titulares. O foreman-agents não tem vínculo com eles nem com a Anthropic, nem é endossado por eles.
