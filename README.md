## beleleuweb

Navegador desktop para Windows feito com Electron. Interface minimalista,
abas reais (WebContentsView), busca no DuckDuckGo por padrão, favoritos,
histórico, downloads, abas privadas, suspensão automática de abas inativas
e três modos de desempenho.

### Requisitos

- Node.js 20 ou superior
- Windows 10/11 (x64)

### Executar

```powershell
cd C:\Users\Usuario\Documents\CLAUDE\beleleuweb\beleleuweb
npm start
```

As dependências já estão instaladas em `node_modules`. Caso precise reinstalar:

```powershell
npm install
```

### Gerar instalador para Windows

```powershell
npm run dist          # NSIS (.exe) + portátil
npm run dist:portable # apenas portátil
npm run pack          # pasta não empacotada em dist/win-unpacked
```

Os artefatos ficam em `dist/`. O build usa `assets/icone_TEM_QUE_SER_ESSE.ico`
como ícone do executável.

### Funcionalidades

**Abas**

- Nova aba pelo botão `+` ao lado da última aba, ou `Ctrl+T`
- Reabrir aba fechada com `Ctrl+Shift+T`
- Reordenar abas por arrastar e soltar
- Menu de contexto por aba (duplicar, copiar endereço, suspender, fechar outras)
- Abas privadas (`Ctrl+Shift+N`) isoladas em partição própria, sem histórico
- Suspensão automática de abas inativas para reduzir memória (configurável)

**Navegação**

- Barra de endereço com detecção de URL e fallback para busca
- Indicador de conexão HTTPS
- Voltar, avançar, recarregar/parar, página inicial
- Atalhos: `Ctrl+L`, `Ctrl+R`, `Alt+←`, `Alt+→`, `F11`

**Conteúdo**

- Favoritos persistentes com reordenação
- Histórico com busca, agrupamento por dia e remoção individual
- Downloads reais com barra de progresso, pausar/retomar/cancelar e abrir pasta
- Painel de memória com métricas reais por aba (via `app.getAppMetrics()`)

**Privacidade**

- Cabeçalho `Do Not Track` opcional
- Diálogo de permissão para câmera, microfone, geolocalização e notificações
- Limpeza de cache, cookies e histórico pela interface
- Limpeza automática ao sair (opcional)

**Aparência**

- Tema claro, escuro ou automático (segue o sistema)
- Quatro papéis de parede para a página inicial: papel, tinta, crepúsculo, areia
- Três modos:
  - **Normal** — transições curtas e sombras suaves
  - **Ultra Lite** — sem animações, desfoques ou transparência
  - **Liquid Glass** — superfícies translúcidas com `backdrop-filter`

**Página inicial**

- Campo central de busca que detecta endereço ou termo
- Atalhos configuráveis
- Relógio opcional
- Easter egg discreto: clique três vezes no nome "beleleuweb"

### Arquitetura

```
src/
  main/
    main.js       janela, abas (WebContentsView), IPC, downloads, sessões
    settings.js   defaults e normalização das preferências
    address.js    resolução de endereço e mecanismos de busca
    store.js      persistência JSON com escrita debounced
  preload/
    preload.js    ponte contextBridge (window.beleleuweb)
  renderer/
    index.html    estrutura da interface
    style.css     sistema visual e os três modos
    renderer.js   estado, painéis, atalhos e medição da barra
    home.html     página inicial
```

A interface HTML ocupa apenas a altura da barra superior; o conteúdo de cada
aba é renderizado nativamente por um `WebContentsView` posicionado logo
abaixo. A altura real da barra é medida no renderer (`ResizeObserver`) e
enviada ao processo principal, mantendo o alinhamento em qualquer zoom ou
redimensionamento.

Painéis e modais que se estendem além da barra chamam `hideViews(true)` para
que o `WebContentsView` não cubra a interface; ao fechar, a visão é restaurada.

### Dados do usuário

Persistidos em `%APPDATA%\beleleuweb\`:

- `settings.json`, `history.json`, `favorites.json`, `downloads.json`, `session.json`

### Limitações conhecidas

- Sem extensões e sem sincronização entre dispositivos
- Sem bloqueio de anúncios nativo
- A página inicial é local e não faz requisições de rede
- `npm run dist` pode exigir rede na primeira execução para baixar o NSIS
