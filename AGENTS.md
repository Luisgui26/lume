# Lume

Consulte primeiro o mapa abaixo e docs/PROJECT_STATE.md para situar a tarefa.
Use esses guias como ponto de partida. Verifique o código quando necessário.

## Mapa do projeto

PWA de leitura em JavaScript, React e Vite. A leitura usa dados locais.
O cliente sincroniza metadados da conta via Cloudflare Worker e D1.

- src/main.jsx e App.jsx em src iniciam a aplicação e coordenam as telas.
- src/Library.jsx e src/catalog.js cuidam da biblioteca e do catálogo.
- src/pdf.js, src/epub.js, src/epubFlow.js e src/editorial.js processam livros.
- src/Reader.jsx e src/pagination.js controlam leitura e paginação.
- src/ReaderSettings.jsx, src/readingSettings.js e src/readingThemes.js definem aparência.
- src/storage.js persiste dados locais. src/readingTransfer.js trata importação e exportação de dados de leitura.
- src/offline.js e src/service-worker.js cuidam do uso offline.
- src/Account.jsx e src/SyncPanel.jsx exibem conta e sincronização.
- src/sync.js e server/sync.js usam o contrato de shared/sync.js.
- server/index.js recebe requisições. server/auth.js usa Better Auth e Google.
- server/storage.js trata armazenamento no servidor. migrations/ define o esquema D1.
- wrangler.jsonc configura o Worker. Consulte docs/backend-setup.md, docs/auth-setup.md e docs/sync-setup.md conforme a tarefa.

## Comandos

- npm run dev inicia o frontend. npm run dev:worker compila e inicia o Worker local.
- npm run build gera dist. npm run preview serve a compilação.
- npm run lint verifica estilo. npm run check:worker valida o pacote em dry-run.
- npm run test:backend compila e testa backend, autenticação e sincronização.
- node --test tests/editorial.test.js executa os testes editoriais.
- npm run db:local aplica migrações locais quando a tarefa exigir.

## Desenvolvimento e segurança

- Preserve autenticação, isolamento por conta, integridade e proteção de dados.
- Mantenha arquivos, capas e conteúdo dos livros no dispositivo. Respeite o contrato de sincronização.
- Preserve a compatibilidade com dados existentes e o funcionamento offline.
- Proteja credenciais e segredos em arquivos locais, logs e respostas.
- Não faça deploy, commit ou push sem autorização.

## Economia de contexto e continuidade

- Inspecione só arquivos relevantes. Evite auditorias completas por solicitação.
- Busque símbolos antes de abrir arquivos grandes e leia só os trechos necessários.
- Evite node_modules, dist, caches, binários e lockfiles salvo necessidade.
- Reaproveite consultas da sessão enquanto válidas. Use fontes locais quando suficientes.
- Use agentes auxiliares ou MCPs apenas com benefício concreto e autorização aplicável.
- Planeje de forma proporcional. Resolva decisões pequenas e reversíveis sem pedir confirmação.
- Faça mudanças pequenas e direcionadas. Reutilize componentes, funções e padrões.
- Evite refatorações alheias à tarefa.
- Execute testes focados e amplie a validação conforme o risco.
- Resuma saídas de sucesso e investigue falhas com consultas específicas.
- Atualize documentação só para mudanças relevantes. Ao concluir cada etapa relevante,
  substitua informações obsoletas em docs/PROJECT_STATE.md pelo estado real.
- Responda apenas com implementação, principais arquivos, testes e resultados,
  problemas ou limitações e ações manuais. Prefira até 300 palavras, sem código completo.
