# Lume · Etapa 10 · A mesma biblioteca em dois dispositivos

O Lume sincroniza os dados de leitura de quem entra na conta. O original, a capa, as imagens, o texto e os blocos processados ficam no dispositivo. **Guarde uma cópia dos PDFs e EPUBs.** Você precisará do original para abrir o livro em outro navegador.

## Experimente primeiro

1. No computador, entre em **Conta**. Confira seu nome e e-mail. Volte à biblioteca e espere a primeira sincronização terminar.
2. Em **Adicionar livros locais à conta**, marque um título e escolha **Adicionar selecionados**. Também é possível adicionar todos ou manter os livros apenas no navegador. A escolha vale para esse aparelho e essa conta. Reabra a seção quando quiser rever os livros locais.
3. Os próximos arquivos que você importar com a conta ativa entram na biblioteca da conta. Para criar um livro apenas local, importe em modo visitante. A aparência da conta é independente. Para trazer os ajustes anteriores, abra **Preferências da conta** e confirme a cópia dos ajustes locais.
4. Leia um pouco, volte à biblioteca e clique em **Sincronizar agora**. Confira a hora da última sincronização. O Lume também envia alterações em segundo plano enquanto o aplicativo está aberto.
5. No celular, entre com a mesma conta e toque no título com a indicação **Importar arquivo**. Escolha **Importar arquivo deste livro** e selecione o mesmo arquivo. Ele pode ter outro nome. Se os bytes mudaram, o Lume pede confirmação para tratá-lo como outro livro.
6. Abra o livro. O texto deve retornar ao trecho salvo, mesmo que o número de páginas tenha mudado. Se a extração mudou, escolha se quer uma aproximação pelo percentual. Cancele para manter a posição da conta.

### Quando houver duas posições

Se os dois aparelhos avançaram ou voltaram offline, a biblioteca mostra **Duas posições de leitura**. Compare os percentuais e escolha a posição deste aparelho ou da conta. Você pode voltar a um capítulo anterior. Em caso de dúvida, guarde a decisão para depois. Um conflito espera sua escolha, enquanto os demais livros continuam sincronizando.

### Como liberar espaço

| Ação nas opções do livro | Resultado |
| --- | --- |
| Remover arquivo deste dispositivo | Apaga daqui o arquivo, a capa e o conteúdo processado. O título sincronizado permite importar novamente o original. |
| Remover da conta | Após confirmação, oculta o livro nos catálogos sincronizados. As cópias locais recebem uma indicação e continuam acessíveis à mesma conta. |
| Recolocar na conta | Recupera o registro removido e o progresso guardado a partir de uma cópia local. |
| Excluir livro de visitante | Remove esse livro e seu progresso apenas deste navegador. |

Ao sair, o Lume oculta a biblioteca e os ajustes da conta e conserva a fila até a mesma pessoa voltar. Livros de visitante continuam visíveis às outras pessoas que usam o navegador. O armazenamento local é compartilhado pelo perfil do navegador. Para privacidade entre pessoas use perfis separados. Offline, o Lume abre a última biblioteca ativa armazenada no aparelho. Uma sessão expirada exige nova entrada para retomar a conta. Limpar os dados do site pode apagar livros e alterações pendentes.

## Testar no PowerShell

Abra o terminal na pasta do projeto. Use Node e npm do projeto e feche o servidor local antes dos testes de autenticação. Os testes criam dados sintéticos em bancos descartáveis.

```powershell
npm.cmd ci
npm.cmd run db:local
npm.cmd run test:backend
node --test tests/editorial.test.js
npm.cmd run lint
npm.cmd run check:worker
npm.cmd run dev:worker
```

A migration local deve aplicar `0003_sync.sql` ou indicar que está em dia. Se a criação do índice único falhar, pare e consulte a seção de duplicatas abaixo. O último comando abre o ambiente integrado. Visite **http://localhost:8787** para o Google local. Veja o [guia de conta](auth-setup.md) para configurar o cliente local. Para simular dois aparelhos no mesmo computador, use dois perfis independentes do navegador. Duas abas comuns compartilham armazenamento.

### Teste de navegador reproduzível

Para executar o teste de duas bibliotecas com identidade simulada e D1 local no Windows, use outro terminal após o build. Instale o Playwright Core em uma pasta temporária para usar o Edge já instalado.

```powershell
npm.cmd run build
npm.cmd install --prefix "$env:TEMP/lume-browser" playwright-core --no-audit --no-fund
$env:NODE_PATH="$env:TEMP/lume-browser/node_modules"
node tests/epub.mjs
$env:DEVICES="1"
node tests/epub.mjs
Remove-Item Env:DEVICES
```

O segundo teste inicia um servidor de arquivos em 127.0.0.1 e intercepta as chamadas no Playwright para usar a mesma função de sincronização do Worker com D1 descartável. A suíte de autenticação testa a rota separadamente com sessões Better Auth e provedor simulado. Se houver erro de navegador, confira se o Edge está instalado e se o comando de build terminou. Os testes com bancos simulados não exigem credenciais de produção.

## Publicação autorizada

A etapa 09 já usa o Worker `lume`, o binding `DB` e o banco `lume-db`. A etapa 10 usa os mesmos segredos. O deploy automático de `main` continua separado da atualização do banco.

1. Depois dos testes locais, confira o nome da conta e o banco. Use `npx.cmd wrangler login` se a sessão estiver ausente.

```powershell
npx.cmd wrangler whoami
npx.cmd wrangler d1 info lume-db
npx.cmd wrangler d1 migrations list lume-db --remote
```

2. Confira o ID de produção na raiz de `wrangler.jsonc`. Para um banco atualizado até a etapa 09, espere apenas `0003_sync.sql` pendente. Se aparecerem outras migrations, revise o histórico. Antes da mudança, confira se existe um ponto de recuperação no D1. A consulta a seguir mostra apenas quantos grupos repetidos precisam de revisão.

```powershell
npx.cmd wrangler d1 execute lume-db --remote --command "SELECT count(*) AS duplicatas FROM (SELECT 1 FROM books WHERE file_hash IS NOT NULL GROUP BY user_id,file_hash HAVING count(*)>1)"
```

3. **Se houver duplicatas, pare.** Conserve os IDs e os dois históricos. Em uma cópia isolada, compare os arquivos, as versões e as referências de cada registro com o proprietário. Prepare uma migration específica depois de decidir qual vínculo manter. O índice único é a primeira instrução e bloqueia a atualização em caso de duplicidade. Revise também registros antigos criados fora do Lume com hashes inválidos ou progresso sem versão antes da ativação.
4. Com autorização explícita para alterar produção, aplique a migration e confira novamente.

```powershell
npm.cmd run db:remote
npx.cmd wrangler d1 migrations list lume-db --remote
```

5. Espere a confirmação de que o banco está atualizado. Se ocorrer falha, preserve o banco e verifique a lista e o erro antes de tentar novamente. Confirme que o empacotamento mostra `DB` e `ASSETS`. Quando a publicação for autorizada, faça a revisão habitual no GitHub e integre em `main`. Workers Builds executa `npm run build` e `npx wrangler deploy`.
6. No painel **Workers & Pages → lume → Deployments**, confira a nova versão. Abra o endereço habitual nos dois dispositivos e atualize a PWA. Teste o checklist. Se a API estiver indisponível, confira as migrations e a sessão pelo painel. A rota de saúde verifica apenas o Worker.

### Resultados locais da etapa 10

O D1 local do projeto aplicou a migration 0003 sobre as duas anteriores. Os testes iniciaram também com bancos vazios, operações simultâneas, duas contas e dados sintéticos. Em dois contextos isolados de navegador, a leitura foi retomada no índice 275 com outra largura. Depois de ler offline e recarregar no índice 2501, o leitor apresentou o conflito com a volta ao início feita pelo outro dispositivo. Foram conferidos associação seletiva, importação incompatível, troca de conta, sincronização de tema, perfil e remoção com cópia local. O teste offline de atualização do leitor preservou o índice 838 do PDF anterior. A autenticação dos testes é simulada. Custos reais, instalação física e o fluxo Google com dois dispositivos reais exigem validação após uma publicação autorizada.

### Checklist em dois dispositivos

- [ ] A importação antiga permanece local até uma escolha explícita. Selecionar um título preserva os demais como visitantes.
- [ ] A mesma conta vê os títulos e percentuais. O segundo dispositivo pede o arquivo e rejeita uma edição diferente.
- [ ] Importar o mesmo original recupera a posição com outra largura, tema e fonte.
- [ ] A leitura avança offline, sobrevive ao fechamento e envia a última posição após reconectar.
- [ ] Leituras concorrentes permitem escolher inclusive a posição mais antiga. Alterações em campos diferentes de aparência, texto e layout coexistem.
- [ ] Perfis criados, atualizados e excluídos aparecem no outro dispositivo após sincronizar.
- [ ] Remover só o arquivo conserva os metadados. Remover da conta preserva a outra cópia offline.
- [ ] Sair e entrar com outra conta oculta a fila e os títulos da anterior. O retorno à conta correta recupera as pendências.
- [ ] Conferir o fluxo real de Google em Chrome, Safari, iPhone e PWA instalada. A instalação e o navegador podem usar armazenamentos diferentes.

## Como funciona por dentro

A leitura depende de IndexedDB `lume` v1 e LocalStorage. A base mantém os IDs antigos em `books` e `titles`. O catálogo leve recebe dono, SHA-256 do arquivo, hash do texto e versão ao associar um item. O navegador processa um arquivo por vez com Web Crypto. O cálculo recebe os bytes originais completos de um livro por vez. Importações grandes ainda consomem memória. A associação é incremental por livro e pode ser retomada com os itens restantes. Cada cópia local tem um único dono ou é de visitante.

A fila usa LocalStorage para salvar a nova posição e a operação no mesmo registro de metadados imediatamente. A chave `lume:active-account` seleciona o catálogo local. `lume:sync:<conta>:` separa as filas, revisões e cursores. A fila junta edições repetidas por campo e mantém uma operação em trânsito até a confirmação. Guarde espaço no navegador. O limite de armazenamento varia por aparelho e escala com a quantidade de metadados e perfis. Os livros ficam no IndexedDB. Uma futura versão pode mover os metadados para outra store caso o volume cresça.

### Contrato da API

`POST /api/sync` reúne envio e consulta. Exige sessão válida do Better Auth, mesma origem, JSON e `X-Lume-Account` igual à identidade da sessão. O cabeçalho serve para detectar uma troca de conta entre abas. O servidor deriva o proprietário exclusivamente da sessão. Uma chamada vazia de alterações com cursor zero pode ser feita no console do navegador conectado para testar a leitura.

```js
const me = await (await fetch('/api/me')).json()
const result = await fetch('/api/sync', {
  method:'POST',
  headers:{'Content-Type':'application/json','X-Lume-Account':me.id},
  body:JSON.stringify({cursor:0,changes:[]})
})
console.log(result.status)
```

O resultado esperado é 200. O Worker retorna `answers` para os campos enviados, `rows` para mudanças após o cursor, `cursor` e `more`. O visitante recebe 401, a origem incorreta 403 e a troca de conta 409. A fila pausa até uma sessão válida. Chamadas privadas usam `no-store`. O Service Worker exclui `/api`. Os limites são 48 KiB por corpo, 10 alterações por lote e 40 itens por página de resposta. Um lote rejeitado por formato retorna 400. O Worker usa parâmetros vinculados e campos permitidos explícitos.

Cada operação tem UUID, chave, revisão de base e valor. O servidor usa uma transação D1 por lote e atribui uma revisão crescente quando a base coincide. Uma repetição devolve o estado atual. O cliente avança o cursor só depois de salvar a página. Cada chave conserva apenas sua revisão atual, incluindo exclusões. Dispositivos atrasados podem pular versões intermediárias e convergir para a última.

| Chave | Dados no D1 e regra |
| --- | --- |
| `b:<SHA-256>` | `books` guarda ID remoto, título, autor, bytes, formato, versão e datas. Unicidade por conta e hash. O nome de arquivo no banco é genérico. A remoção grava `removed_at` e uma marca de exclusão. Reativação explícita sobre essa revisão. |
| `p:<SHA-256>` | `reading_progress` guarda índice UTF-16, imagem opcional, percentual, versão, tamanho e hash do texto canônico. A referência textual independe de páginas. Extração incompatível pede confirmação para estimar pelo percentual. |
| `s:<grupo.campo>` | `preferences` usa atualização por campo. Dimensões, página renderizada, orientação, gestos e painéis ficam no aparelho. |
| `r:<nome>` | `reading_profiles` mantém cada perfil por nome e proprietário. Apagar conserva uma marca no índice. |

A migration [0003_sync.sql](../migrations/0003_sync.sql) acrescenta índice único parcial por usuário e hash, data de remoção e `sync_heads` com revisão, proprietário, chave, operação e data. Registros sem hash continuam no banco até identificação explícita. Um arquivo remoto futuro poderá usar as chaves privadas já previstas em `books` e a autorização do Worker.

Para progresso concorrente o cliente preserva as duas posições quando o hash textual, versão ou imagem diverge, ou quando a distância ultrapassa 100 unidades UTF-16 ou um ponto percentual. Nos demais casos prevalece a revisão aceita pelo servidor. Alterações concorrentes no mesmo título, campo ou perfil seguem a primeira gravação aceita. Alterações de campos diferentes se combinam. Uma exclusão pendente de um livro conhecido pode ser reaplicada após renomeação concorrente. O relógio serve para exibição e ordenação local. A volta voluntária a um trecho anterior usa a mesma comparação de revisões. Uma leitura aberta continua no trecho atual até a próxima abertura.

A fila agrupa mudanças após 4,5 segundos de pausa. Para o progresso, espera ainda que se completem 45 segundos desde a última troca para agrupar viradas de página. Fechar a leitura pela seta permite uma tentativa imediata. Tenta novamente com atrasos de 5 segundos até 5 minutos, ao abrir, recuperar a conexão, voltar à janela ou escolher sincronização manual. O envio requer o aplicativo aberto. A interface inicial funciona durante falhas de rede. O cache local é uma conveniência para uso offline, com os riscos de acesso por quem compartilha o navegador. Limpar o armazenamento, estourar a quota ou editar a mesma posição em várias abas pode afetar alterações locais. Para uso em dispositivos compartilhados, saia antes de entregar o aparelho.

### Consumo estimado e privacidade

Exemplo com 100 leitores ativos e 10 trocas por dia para cada um, incluindo tentativas manuais. São aproximadamente 1.000 requisições de troca por dia mais as consultas de sessão. Cada leitura sem mudanças pede uma sessão e uma página indexada. Uma gravação por lote de até 10 campos prepara até 22 instruções de sincronização, mais sessão. Um leitor que faz cinco envios de posição por dia gera, para os 100 leitores, 500 alterações e cerca de mil mutações principais no índice e no progresso, além de índices secundários, sessões e revisões. O custo real depende de linhas examinadas e índices. Consulte D1 e CPU no painel antes de ampliar o público.

A conta passa a guardar títulos, autoria, formatos, tamanhos, hashes, datas, progresso, aparência e perfis, inclusive registros removidos para impedir que reapareçam. Um hash pode identificar uma obra conhecida. Revise o aviso de privacidade, a retenção das exclusões e os direitos de exportação e eliminação antes da abertura pública. A API aceita somente esses metadados. Arquivos, conteúdo textual e capas ficam no navegador.
