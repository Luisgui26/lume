# Lume · Como configurar o banco da Cloudflare

**D1 e login já configurados?** Siga o [guia de sincronização](sync-setup.md). Se você concluiu a etapa 08 e precisa configurar o Google, veja o [guia de conta](auth-setup.md).

**Nesta etapa, configure só o D1.** Ele é o banco que vai guardar dados como títulos e posições de leitura quando houver contas. Você pode concluir este guia no plano gratuito sem ativar o R2 nem cadastrar cartão. Se aparecer uma tela pedindo pagamento, pare e confira se entrou no serviço certo.

PDFs, EPUBs, capas e imagens continuam no dispositivo. Criar o banco não envia livros, não cria contas e não ativa a sincronização. O leitor continua funcionando offline depois do primeiro carregamento e da preparação do cache.

## Passo a passo das pendências remotas

Se você só quer testar no computador, pule para [Testar localmente](#testar-localmente). Para preparar o banco da Cloudflare, siga os passos abaixo na ordem. Execute **uma linha por vez** e só avance se ela terminar sem erro.

### 1. Abra o terminal na pasta do Lume

No VS Code, abra **Terminal → Novo Terminal**. No PowerShell do Windows, use os comandos abaixo. Se o projeto estiver em outra pasta, ajuste a primeira linha.

```powershell
cd C:\Dev\teste-ambiente
Get-Item package.json, wrangler.jsonc
```

**Confira** se aparecem os dois arquivos. Se for a primeira vez que usa essa cópia do projeto, instale as dependências com `npm.cmd ci`. O Wrangler, ferramenta que conecta o terminal à Cloudflare, já vem com o projeto.

### 2. Confira a conta

```powershell
npx.cmd wrangler whoami
```

Se já estiver conectado à conta que contém o Worker **lume**, siga para o passo 3. Se aparecer que você não está conectado, execute

```powershell
npx.cmd wrangler login
```

Autorize no navegador, volte ao terminal e repita `npx.cmd wrangler whoami`. Se houver várias contas, compare o ID com o da conta em que aparece **Workers & Pages → lume** no painel. Escolha essa conta se o Wrangler perguntar. Em caso de dúvida, não crie o banco.

### 3. Veja se o banco já existe

```powershell
npx.cmd wrangler d1 list
```

Procure o nome exato **lume-db**.

- **Se encontrou**, não crie outro. Confirme que é o banco deste projeto e vá ao passo 5.
- **Se a lista abriu e não encontrou**, vá ao passo 4.
- **Se a consulta falhou**, confira o acesso à conta. Uma falha na consulta não significa que o banco está ausente.

### 4. Crie o banco uma única vez

Este comando **cria um recurso na Cloudflare** e pede ao Wrangler que salve a ligação com o banco no arquivo `wrangler.jsonc`. Execute somente se a criação estiver autorizada.

```powershell
npx.cmd wrangler d1 create lume-db --binding DB --update-config
```

**Confira** se o terminal confirmou a criação de `lume-db`. Se o banco foi criado mas houve erro ao salvar o arquivo, continue no passo 5 sem repetir a criação.

### 5. Confira a ligação entre o Worker e o banco

```powershell
npx.cmd wrangler d1 info lume-db
```

Abra [wrangler.jsonc](../wrangler.jsonc). Procure `d1_databases` **fora de `env`**, no mesmo nível de `assets`. A ordem das linhas não importa. Confira estes três campos.

| Campo | Valor esperado |
| --- | --- |
| `binding` | `DB`, o nome que o Worker usa para acessar o banco |
| `database_name` | `lume-db` |
| `database_id` | O ID real de `lume-db` mostrado pelo Wrangler, também chamado de UUID |

Se os três estiverem corretos, vá ao passo 6.

**Se só houver uma configuração dentro de `env.local`**, ela é do simulador. Mantenha essa parte como está. Logo acima de `"env"`, adicione o trecho abaixo. Troque o texto entre aspas no campo `database_id` pelo UUID real antes de salvar. Se já existir uma lista na raiz, corrija o item existente em vez de duplicá-la.

```jsonc
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "lume-db",
      "database_id": "COLE AQUI O UUID REAL DO BANCO"
    }
  ],
```

Não use o ID da conta no lugar do ID do banco. Não copie `storage_test` para produção. Essa seção existe só para testes.

### 6. Teste no computador antes de alterar o banco remoto

```powershell
npm.cmd run db:local
npm.cmd run test:backend
npm.cmd run lint
npm.cmd run check:worker
```

O primeiro comando prepara o banco local. Os seguintes testam o backend, verificam o código e simulam a publicação. **Nenhum deles publica o Lume.**

Confira se os testes passaram e se o último comando mostra `ASSETS` e `DB` ligados ao Worker, sem `BOOKS_BUCKET`. O aviso de vários ambientes é esperado. Se aparecer só `ASSETS`, volte ao passo 5.

### 7. Crie as tabelas no banco remoto

Uma *migration* é um arquivo de instruções que prepara ou atualiza as tabelas. Primeiro veja o que está pendente.

```powershell
npx.cmd wrangler d1 migrations list lume-db --remote
```

- Se aparecer **No migrations to apply**, o banco já está atualizado. Vá ao passo 8.
- Em um banco novo, espere encontrar `0001_initial_schema.sql`, `0002_google_auth.sql` e `0003_sync.sql`. Em um banco atualizado até a etapa 08.1, espere as duas últimas. Confira o destino antes de prosseguir.

Com autorização para alterar o banco remoto, execute

```powershell
npm.cmd run db:remote
```

Antes de confirmar, confira se o destino é **lume-db**. Ao terminar, repita o comando de listagem acima. O resultado esperado é **No migrations to apply**.

### 8. Publique pelo fluxo habitual e confira

**O banco está pronto quando não há instruções pendentes.** A publicação é uma decisão separada. Salvar o arquivo no computador não atualiza o site.

1. Revise as mudanças, incluindo o `wrangler.jsonc` com o ID correto. Não inclua tokens, arquivos `.env`, `.dev.vars` ou a pasta `.wrangler`.
2. Quando a publicação for autorizada, envie as alterações revisadas pelo fluxo habitual do GitHub para `Luisgui26/lume`. A entrada na branch `main` pode iniciar o deploy automaticamente.
3. No painel da Cloudflare, abra **Workers & Pages → lume**. Confira se a nova publicação terminou com sucesso e se a seção de bindings mostra `DB` ligado a `lume-db`. Não é necessário criar outro Worker nem mudar o endereço.
4. Abra o endereço habitual do Lume e acrescente `/api/health` ao final do domínio. O navegador deve mostrar

```json
{"status":"ok","service":"lume-api"}
```

5. Volte à biblioteca e abra um livro já salvo. Confira o trecho de leitura e as preferências.

A resposta `ok` confirma que a API responde. Ela não consulta o banco. Para verificar o D1, confira as tabelas no painel **D1 → lume-db**. Procure `users`, `books`, `reading_progress`, `preferences` e `reading_profiles`. É normal estarem vazias.

**Checklist final**

- [ ] conta correta
- [ ] um único `lume-db`
- [ ] `DB` configurado
- [ ] tabelas criadas
- [ ] publicação conferida quando autorizada
- [ ] R2 desligado

## Testar localmente

Sem login na Cloudflare, rode os comandos do passo 6 e depois `npm.cmd run dev:worker`. Abra o endereço exibido, normalmente `http://127.0.0.1:8787`. Teste também `/api/health` e `/api/books`. O primeiro deve retornar 200 e o segundo, 404 em JSON. Encerre com Ctrl+C.

Para trabalhar só na interface, use `npm.cmd run dev`. Para gerar a versão de distribuição, use `npm.cmd run build`. O comando `npm.cmd run preview` serve apenas a interface.

## Referência técnica e planos futuros

### O que já funciona

- O Worker `lume` prioriza `/api` e `/api/*` antes do [roteamento de arquivos estáticos](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/). `GET /api/health` é público. A rota privada `POST /api/sync` usa a sessão do Worker. Veja as rotas de conta no [guia de autenticação](auth-setup.md). Outros métodos nessa rota retornam 405. As respostas da API são JSON com `no-store`. O cache da PWA só atende arquivos do build.
- A raiz de `wrangler.jsonc` define produção. Antes do passo 5, só há `ASSETS` em produção. `env.local` simula D1. `env.storage_test` isola o R2 simulado. Não publique ambientes de teste. O Workers Builds continua na raiz do projeto com `npm run build` e `npx wrangler deploy`. O gatilho pode exibir o nome antigo `teste-ambiente`, cujo ID foi conferido com o GitHub na etapa 08.
- O IndexedDB `lume` versão 1 guarda livros e capas em `books` e `titles`, com blocos em `['editorial', id]`. O LocalStorage mantém `lume:<id>`, `lume:last` e `lume:reader-settings:v1`. O identificador e o escopo da PWA continuam em `/`.
- A [migration inicial](../migrations/0001_initial_schema.sql) já aceita `NULL` em `storage_key`, `cover_key` e `content_key`. Cada campo permanece nulo enquanto a respectiva cópia não existir. Não é necessária outra migration. Para mudanças futuras, adicione um novo arquivo numerado. Não apague o banco local nem edite migrations já aplicadas.

### Como a biblioteca poderá funcionar em vários dispositivos

Sincronizar dados de leitura não transfere arquivos. A presença de um arquivo deve ser verificada em cada dispositivo.

| Situação futura | O que será possível fazer |
| --- | --- |
| Arquivo disponível neste dispositivo | Abrir pelo IndexedDB, inclusive offline. |
| Registro na conta e arquivo ausente aqui | Importar o mesmo PDF ou EPUB para recuperar a posição salva. |
| Cópia na nuvem | Baixar o arquivo após autenticação, quando houver suporte ao R2. |
| Livro concluído ou arquivado | Manter o histórico, o progresso e uma futura avaliação mesmo sem o arquivo local. |

Ao associar um livro, comparar o SHA-256 dos bytes originais com `file_hash` apenas dentro da conta autenticada. O índice por usuário e hash permite o mesmo arquivo em contas distintas. Preservar os IDs locais e confirmar ambiguidades se houver duplicatas. Título, autor e nome do arquivo não identificam uma edição. Não varrer a biblioteca automaticamente.

O progresso guarda o índice UTF-16 do texto e a imagem opcional, por exemplo `{"position":838,"image":4}`, além do percentual e da data em milissegundos Unix. Antes de restaurar, comparar a versão do processador e o hash do texto, como na transferência local. Se o texto mudou, procurar o capítulo, bloco e trecho próximo à posição. Se houver dúvida, pedir confirmação antes de substituir o progresso. A página muda com a fonte e a tela.

Nas futuras rotas privadas, obter o usuário pela sessão e filtrar todas as consultas por proprietário, inclusive exportações e progresso. Usar parâmetros com `prepare().bind()`. A exclusão de usuário fica bloqueada enquanto houver livros. Excluir um livro remove o progresso associado. Arquivar deve preservar o registro. Preferências e perfis acompanham a exclusão da conta.

### Espaço e backup local propostos

Guarde os originais em local seguro. A transferência JSON atual não inclui os livros. Limpar os dados do navegador pode remover a biblioteca.

- Verificar se o navegador oferece `navigator.storage.estimate()` e `persisted()`. Mostrar apenas estimativas. Solicitar `persist()` por ação do usuário, sem prometer proteção total.
- Futuramente, exportar um pacote versionado com manifesto, PDFs, EPUBs, metadados, hashes, progresso, preferências e perfis. Processar um livro por vez e dividir backups grandes em volumes para limitar a memória usada no celular.
- Na restauração, validar versão, caminhos, tamanhos, estrutura e hashes antes de gravar. Detectar duplicatas, resolver conflitos com o usuário e usar transações por livro. Manter os dados anteriores até confirmar a gravação e informar falhas para nova tentativa.

### Limites gratuitos

Na consulta da etapa 08, [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) incluía 100 mil requisições dinâmicas por dia. [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) incluía 5 milhões de linhas lidas e 100 mil escritas por dia, 5 GB por conta e [500 MB por banco](https://developers.cloudflare.com/d1/platform/limits/). Confira o uso no painel. Planeje limites por usuário e agrupe mudanças de progresso em vez de sincronizar a cada página.

## Opcional para o futuro · R2

**Pare aqui na etapa 08.1.** Não é preciso executar nenhum comando desta seção para usar o D1. A [ativação do R2](https://developers.cloudflare.com/r2/get-started/) pode exigir método de pagamento e gerar [cobranças por uso](https://developers.cloudflare.com/r2/pricing/).

1. Só após aprovação dos custos, ative o R2 pelo painel. Liste os buckets com `npx.cmd wrangler r2 bucket list`.
2. Se o bucket do Lume ainda não existir e a criação tiver sido autorizada, use `npx.cmd wrangler r2 bucket create lume-storage --binding BOOKS_BUCKET --update-config`. Se já existir, confira o proprietário e associe o bucket ao Worker pelo nome `BOOKS_BUCKET`. Mantenha o acesso privado, sem r2.dev ou domínio público.
3. Implemente autorização por arquivo, limites de tamanho e armazenamento, consentimento, envio e download. Não exponha credenciais ao frontend. Use as chaves validadas de [server/storage.js](../server/storage.js) sob `users/{userId}/books/{bookId}/` para `original.pdf`, `original.epub`, `cover.webp`, `content.json` e `images/`.
4. Teste falhas e recuperação antes de habilitar a variável do Worker `REMOTE_STORAGE_ENABLED` com o texto `true`. Sem essa opção, o diagnóstico retorna `disabled` sem acessar o bucket. Quando solicitado com a opção ativa, retorna `available` se o bucket responde ou `unavailable` se faltar a ligação ou houver falha. A variável sozinha não envia arquivos.
5. Registre chaves no D1 só após confirmar o envio. Na exclusão definitiva, remova os objetos privados e confirme o resultado antes de apagar os registros. Preserve as chaves em caso de falha para repetir a operação com segurança. Excluir no D1 não apaga arquivos do R2.
