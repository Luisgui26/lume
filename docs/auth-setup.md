# Lume · Como entrar com o Google

O leitor funciona como visitante. A opção **Conta** fica na biblioteca. No primeiro acesso o Google confirma sua identidade. A conta sincroniza os metadados e o progresso dos livros associados, os ajustes e os perfis. Os arquivos continuam locais. Consulte o [guia de sincronização](sync-setup.md) antes de atualizar o banco.

Para testar o login você precisa de um projeto Google e de um cliente OAuth do tipo **Aplicativo da Web**. O ambiente de testes usa o D1 simulado do computador. A produção usa o Worker **lume** e o D1 **lume-db**. O R2 pode ficar desligado.

## 1. Confira o projeto no computador

Abra a pasta do Lume no VS Code. Selecione **Terminal → Novo Terminal** e use PowerShell. Execute uma linha por vez na pasta que contém `package.json`. Feche o servidor local antes dos testes, pois um teste usa a porta 8787.

```powershell
npm.cmd ci
npm.cmd run db:local
npm.cmd run test:backend
npm.cmd run lint
npm.cmd run check:worker
```

Espere a aplicação das migrations até `0003_sync.sql` ou a mensagem de que o banco local já está atualizado. Os testes usam contas fictícias. A última linha simula a publicação. Confira `DB (lume-db)` e `ASSETS`. O aviso de múltiplos ambientes aparece porque a simulação usa a configuração principal. Se a migration falhar, confira o erro e mantenha a pasta `.wrangler` para preservar os dados.

## 2. Prepare a tela do Google

1. Abra o [Google Cloud Console](https://console.cloud.google.com/), selecione o projeto do Lume ou crie um projeto com o nome **Lume**.
2. Abra **Google Auth Platform → Visão geral → Começar**. Se o projeto já estiver configurado, revise **Branding**. Informe **Lume**, e-mail de suporte e contato do responsável.
3. Em **Público-alvo**, escolha **Externo** para contas pessoais. Mantenha o status **Teste**. Em **Usuários de teste**, adicione o e-mail Google que vai usar e salve. Inclua uma segunda conta para testar a troca.
4. Em **Acesso a dados**, selecione apenas identificação básica, com `openid`, e-mail e perfil. O login usa nome, e-mail verificado e foto. Se o Google bloquear o teste, confira o projeto selecionado, a conta de teste e a política da organização.

## 3. Crie as credenciais da Web

Abra **Google Auth Platform → Clientes → Criar cliente**. Escolha **Aplicativo da Web**. Recomendo dois clientes, **Lume local** e **Lume produção**, um para cada linha. Cole cada endereço no campo indicado. O retorno precisa coincidir exatamente, incluindo protocolo, porta e caminho.

| Cliente | Origem JavaScript autorizada, se solicitada | URI de redirecionamento autorizado |
| --- | --- | --- |
| Lume local | `http://localhost:8787` | `http://localhost:8787/api/auth/callback/google` |
| Lume produção | `https://lume.luisguibarreto8.workers.dev` | `https://lume.luisguibarreto8.workers.dev/api/auth/callback/google` |

Salve e guarde o **ID do cliente** e a **chave secreta do cliente** de cada ambiente em um gerenciador de senhas. Use a origem sem barra final e o retorno sem curinga. Confira as [orientações do Google](https://developers.google.com/identity/protocols/oauth2/web-server) e a [integração do Better Auth](https://www.better-auth.com/docs/authentication/google).

## 4. Guarde as chaves locais

No PowerShell, gere um segredo aleatório de 32 bytes direto para a área de transferência.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" | Set-Clipboard
notepad.exe .dev.vars.local
```

Crie o arquivo na raiz, junto de `wrangler.jsonc`. Cole o valor gerado depois de `BETTER_AUTH_SECRET=` e os dados do cliente **Lume local** nas outras duas linhas. Substitua os três textos de exemplo.

```dotenv
BETTER_AUTH_SECRET=COLE_O_VALOR_ALEATORIO
GOOGLE_CLIENT_ID=COLE_O_ID_LOCAL
GOOGLE_CLIENT_SECRET=COLE_O_SEGREDO_LOCAL
```

Salve como `.dev.vars.local`. Se o Bloco de Notas oferecer um tipo, selecione **Todos os arquivos**. Confirme que o Git ignora o arquivo.

```powershell
git check-ignore .dev.vars.local
```

O terminal deve imprimir o nome do arquivo. Se ficar vazio, confira a extensão e a regra `.dev.vars*` no `.gitignore`. Mantenha esses valores apenas no Worker e no arquivo local. Evite prefixos `VITE_`, prints, mensagens, logs e commits de credenciais. O endereço público `BETTER_AUTH_URL` já está definido por ambiente em `wrangler.jsonc`.

## 5. Teste o login local

```powershell
npm.cmd run dev:worker
```

Abra **http://localhost:8787** no navegador. A barra de endereço deve mostrar exatamente esse domínio e porta. Use o ambiente integrado do Worker para o login. A porta do Vite serve apenas a interface.

1. Abra **Conta → Continuar sem conta**. Confira a biblioteca.
2. Abra **Conta → Continuar com Google**. Escolha o usuário de teste. O navegador deve retornar ao Lume e mostrar **Conta conectada**, nome e e-mail.
3. Atualize a página e abra **Conta**. Confira se o perfil reaparece. Abra `http://localhost:8787/api/me` em outra aba do mesmo navegador. Espere os dados básicos da conta.
4. Clique em **Sair da conta** e atualize a aba da API. Espere HTTP 401. Entre com o segundo usuário e confira a identidade. A biblioteca local continua acessível.
5. Feche a janela da conta, espere a PWA preparar o cache e teste um livro offline. A janela da conta deve informar a falta de conexão. Reconecte antes de sair. Encerre o servidor com Ctrl+C.

## 6. Confira o D1 de produção

As próximas etapas envolvem recursos reais. Use a conta Cloudflare que contém **Workers & Pages → lume**. Se precisar entrar, execute `npx.cmd wrangler login` e autorize no navegador.

```powershell
npx.cmd wrangler whoami
npx.cmd wrangler d1 info lume-db
npx.cmd wrangler d1 migrations list lume-db --remote
```

Compare o ID do banco com o `database_id` da raiz de `wrangler.jsonc`. Para um banco da etapa 08, espere as migrations 0002 e 0003. Se a etapa 09 já foi concluída, siga a [verificação de duplicatas e atualização da etapa 10](sync-setup.md#publicação-autorizada). Se aparecer outra alteração, confira a conta e o histórico.

Quando autorizar a alteração do banco de produção, execute

```powershell
npm.cmd run db:remote
npx.cmd wrangler d1 migrations list lume-db --remote
```

Confirme o nome do banco antes de aceitar. Ao final, espere a mensagem de que todas as migrations foram aplicadas. Se houver erro, consulte a lista novamente e corrija a causa antes de publicar. Use as migrations do projeto, que preservam os registros existentes.

## 7. Cadastre os segredos do Worker

Só prossiga quando autorizar mudanças em produção. O Wrangler pode publicar uma nova versão do Worker atual a cada comando `secret put`. Outra opção é cadastrar os três segredos de uma vez pelo painel **Workers & Pages → lume → Configurações → Variáveis e segredos → Adicionar → Secret**, depois salvar e publicar a configuração.

Se preferir o PowerShell, gere um **novo** segredo para produção. Execute a primeira linha e cole o conteúdo da área de transferência quando o segundo comando pedir o valor. Nas duas perguntas seguintes, cole o ID e a chave do cliente **Lume produção**.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" | Set-Clipboard
npx.cmd wrangler secret put BETTER_AUTH_SECRET --name lume
npx.cmd wrangler secret put GOOGLE_CLIENT_ID --name lume
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET --name lume
npx.cmd wrangler secret list --name lume
```

Espere ver os três nomes na lista. O aviso de vários ambientes corresponde à raiz de produção. Confira também o painel do Worker. Se o terminal pedir para criar outro Worker, cancele e revise a conta. Guarde o segredo do Better Auth com segurança. Sua troca invalida cookies existentes.

## 8. Publique e confira o primeiro acesso

Com autorização para publicar, siga o fluxo habitual do GitHub em `main`. O Workers Builds executa `npm run build` e `npx wrangler deploy`. Confira o resultado em **Workers & Pages → lume → Deployments**. O deploy automático utiliza os segredos do Worker e o vínculo `DB`. As migrations são manuais.

Abra [o Lume publicado](https://lume.luisguibarreto8.workers.dev/). Se aparecer a versão antiga, feche outras janelas do Lume e use a opção de atualização da biblioteca. Repita os testes do passo 5 no domínio publicado. Para conferir a criação da conta, abra **D1 → lume-db → Console** e execute esta consulta de contagem.

```sql
SELECT COUNT(*) AS contas_google FROM account WHERE providerId = 'google';
```

O primeiro acesso deve registrar uma identidade. Sair e entrar de novo com a mesma conta mantém a contagem. A [rota de saúde](https://lume.luisguibarreto8.workers.dev/api/health) verifica apenas a API. A [rota de perfil](https://lume.luisguibarreto8.workers.dev/api/me) verifica a sessão.

## Se algo der errado

| Sintoma | Como resolver |
| --- | --- |
| Google mostra `redirect_uri_mismatch` | Confira o cliente utilizado e copie a URI exata do passo 3. Verifique a barra final, protocolo e porta. |
| Google mostra `access_denied` | Confira os usuários de teste e as restrições da conta. Se cancelou, abra Conta e tente de novo. |
| Conta indisponível ou 503 | Confira os três nomes de segredo, ambiente, domínio e migration. Reinicie o Wrangler depois de alterar o arquivo local. |
| Erro 403 | Use o endereço configurado. Para desenvolvimento use localhost na porta 8787. |
| Erro 429 | Aguarde pelo menos um minuto e tente novamente. |
| A API abre o leitor | Confira se a versão publicada inclui o Worker, abra a URL exata em janela privada e confira a configuração de rotas do projeto. |
| Voltou como visitante | Confira cookies, a origem e o navegador que recebeu o retorno. Tente no mesmo navegador em que iniciou. |
| A saída falhou | Restabeleça a conexão, abra Conta e tente sair novamente. Confirme o 401 em `/api/me`. |

No iPhone, o Safari e o ícone instalado podem ter cookies e bibliotecas independentes. Faça o teste em cada um. O Google abre na janela inteira. Confira em qual aplicativo ocorreu o retorno e reabra Conta no contexto original. A sessão é validada ao abrir Conta, retornar do Google, retomar a janela aberta ou recuperar a conexão. O leitor dispensa essa consulta.

## Checklist antes de liberar

- [ ] Usuários de teste cadastrados, URLs e clientes conferidos.
- [ ] Migration local e remota aplicadas no destino correto.
- [ ] Segredos separados e conferidos pelo nome.
- [ ] Entrada, cancelamento, renovação, saída e troca de conta conferidos.
- [ ] PDF e EPUB antigos, progresso, perfis e leitura offline conferidos.
- [ ] Chrome, Edge, Safari, iPhone e PWA instalada conferidos com Google real.
- [ ] Uso de CPU, D1 e erros revisados no painel.

Para abrir ao público, revise branding, domínio, suporte e links de privacidade e termos. Confira as exigências de verificação do Google para o domínio e os escopos. Só então altere o público de teste para produção no Google Auth Platform.

## Referência para manutenção

Consulte a [instalação do Better Auth](https://better-auth.com/docs/installation), as [sessões](https://better-auth.com/docs/concepts/session-management) e os [segredos do Wrangler](https://developers.cloudflare.com/workers/configuration/secrets/). A etapa 09 usa a biblioteca no Worker e o navegador consome respostas filtradas pelo servidor. A rota genérica de sessão do Better Auth inclui o token e fica fora das rotas públicas.

O Worker inicializa Better Auth 1.7.32 por requisição de conta com `env.DB`. O Vite usa apenas chamadas HTTP de mesma origem. O Worker aceita `POST /api/auth/sign-in/social` e `POST /api/auth/sign-out` vazios da origem exata, `GET /api/auth/callback/google` e `GET /api/me`. O servidor fixa provedor, escopos básicos e destinos. Better Auth controla estado, PKCE, assinatura, CSRF e revogação. O perfil devolve só ID, nome, e-mail e imagem. A sessão dura sete dias com renovação após um dia de uso. O cookie é HttpOnly, SameSite=Lax e Secure em produção. A leitura do perfil consulta a sessão no D1. O cache de cookies está desligado. O limite geral de autenticação é 30 tentativas por minuto por IP e caminho, sujeito a limites menores do Better Auth.

A migration acrescenta verificação de e-mail, foto e datas ISO a `users`, mantendo IDs, datas originais em milissegundos e chaves estrangeiras. `account` identifica o provedor por par único, `session` guarda a sessão, `verification` guarda dados transitórios de validação e `rateLimit` controla tentativas. Os campos de tokens Google e senha aceitam apenas NULL. A associação implícita por e-mail está desativada. Se um cadastro anterior já usar aquele e-mail sem vínculo, investigar a titularidade antes de associar. A validação de esquema ocorre nos testes para evitar introspecção repetida em cada requisição.

Em rotas privadas, obtenha o proprietário com `currentUser` no servidor. Negue acesso sem sessão válida e propague os cabeçalhos de renovação. Use `env.DB.prepare('SELECT id FROM books WHERE user_id = ? AND id = ?').bind(user.id, bookId)`. Mantenha a biblioteca atual em um espaço local independente. Crie espaços específicos por conta, filtre consultas e caches por ID da sessão validada e peça autorização explícita antes de copiar qualquer item local.

O limite do plano Free é de 3 MiB compactados, 10 ms de CPU por requisição e 100 mil requisições dinâmicas por dia. O pacote local ficou em cerca de 332 KiB compactados. O frontend cresceu cerca de 1,3 kB com gzip. No D1 descartável foram preparadas 15 instruções na primeira entrada simulada, 2 na consulta normal de sessão e 7 na saída. Os números variam com renovação, limpeza e tentativas. O tempo de CPU precisa ser medido na Cloudflare com login real. Confira [limites de Workers](https://developers.cloudflare.com/workers/platform/limits/) e [limites D1](https://developers.cloudflare.com/d1/platform/limits/).

## Proposta de aviso de privacidade

Ao continuar com Google, você compartilha com o Lume seu identificador Google, nome, e-mail verificado e foto para criar e reconhecer sua conta. A Cloudflare processa a sessão, os dados da conta e controles de segurança, incluindo uma chave baseada no IP e na rota para limitar tentativas. O navegador usa um cookie de sessão e pode buscar sua foto diretamente no Google ao abrir a conta. Arquivos ficam no navegador. A conta armazena títulos, autores, identificadores SHA-256, posição de leitura dos livros associados, preferências e perfis. Consulte o [guia de sincronização](sync-setup.md) para conferir os dados enviados e as opções de remoção. Quem usa o mesmo perfil de navegador pode acessar esses dados. Sair encerra a sessão do Lume nesse contexto.

Antes da abertura pública, definir o controlador e seu canal de contato, finalidade e base legal de cada tratamento, prazos de retenção e limpeza de sessões, verificações e limites expirados. Revisar registros do provedor, operadores e transferências internacionais. Preparar procedimentos para acesso, correção, exportação, exclusão e incidentes, incluindo cópias de segurança. Documentar tratamento de solicitações e revisar a política à luz da LGPD.
