# Lume — estado atual

## Etapa 10 · Sincronização entre dispositivos

A árvore de trabalho inclui cliente, painel, API, migração 0003 e testes de sincronização.
Há alterações locais ainda sem commit. Aplicação remota das migrações e funcionamento
entre dispositivos em produção ainda precisam de confirmação.

## Funcionalidades e decisões

- A biblioteca usa fundo creme, tons pastel e ilustrações SVG locais na marca e na tela vazia. O destaque da leitura recente e o contador do acervo seguem essa paleta. Os temas do leitor continuam independentes.

- A biblioteca oferece Atualizar texto do PDF para recuperar T e V com Unicode nulo em Times New Roman usando o arquivo local. Aceita somente substitui??es de caracteres nulos que preservam os ?ndices.
- O leitor de EPUB exibe versaletes Adobe (U+F761 a U+F77A) como A-Z sem alterar o texto salvo.
- Biblioteca local com importação de PDF e EPUB, processamento editorial, leitura paginada, temas, ajustes, progresso e suporte offline.
- Transferência de dados de leitura e login Google via Better Auth.
- A conta sincroniza catálogo, progresso, preferências e perfis. O hash SHA-256 identifica o mesmo arquivo dentro da conta.
- O servidor verifica a revisão de base por chave e processa lotes em transações. O cliente salva cada página antes de avançar o cursor. Marcas de exclusão evitam que dispositivos atrasados restaurem livros removidos.

## Persistência

- IndexedDB `lume` v1 contém `books` e `titles`. Originais, capas e conteúdo processado ficam no navegador. localStorage mantém progresso, última leitura e ajustes.
- D1 agrupa identidade e autenticação em `users`, `session`, `account`, `verification` e `rateLimit`. Dados de leitura ficam em `books`, `reading_progress`, `preferences` e `reading_profiles`. A tabela `sync_heads` controla revisões. Consulte [migrações](../migrations/) para o esquema exato.

## Limitações e próximos passos

- Para abrir um título remoto em outro navegador, importe o mesmo original. Guarde cópias dos arquivos.
- Validar login, convergência, conflitos e remoções em dois dispositivos seguindo o [guia de sincronização](sync-setup.md). Conferir [backend](backend-setup.md) e [autenticação](auth-setup.md) para o ambiente alvo.
- Antes da abertura pública, revisar privacidade, retenção de exclusões, exportação e eliminação de dados. Verificar consumo de D1 e CPU antes de ampliar o público.
