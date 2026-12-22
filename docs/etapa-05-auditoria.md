# Lume · Auditoria da Etapa 05

## Veredito e alcance

A versão de referência foi o commit `e8a6e77`. Antes das alterações, o build local produziu os mesmos nomes de JS e CSS referenciados pelo HTML público na raiz do Worker Lume. A validação usou dados sintéticos em servidores locais, sem acesso a livros de usuários. Não houve deploy.

Nos testes de atualização, o conteúdo persistido antes e depois foi idêntico. Essa evidência cobre a atualização no mesmo endereço, perfil e contexto de armazenamento. Instalar pelo Safari pode abrir outro contexto. Guarde o JSON e os PDFs originais fora do navegador.

## Contrato de armazenamento

| Recurso | Comportamento |
| --- | --- |
| IndexedDB `lume`, versão 1 | Sem alteração de esquema ou migração. |
| `books` e `titles` | Chave `id` preservada. Os PDFs, textos, capas e metadados existentes continuam no banco. |
| `lume:<id>` | Mantém `position`, `percent` e `updatedAt`. A posição conta unidades de texto JavaScript, incluindo as quebras entre parágrafos. |
| `lume:last` | Mantém o ID local do último livro aberto. |
| `lume:reader-settings:v1` | Mantém preferências e perfis. Campos novos ausentes recebem os valores compatíveis em memória, sem regravar as preferências na inicialização. |
| Cache Storage | O Service Worker só serve a lista de recursos públicos do build. A ativação exclui apenas versões antigas no padrão `lume-shell-<20 hexadecimais>`. Não acessa IndexedDB nem LocalStorage. |

A atualização não modifica a reconstrução das linhas do PDF nem reprocessa os textos armazenados. O tratamento já existente para capas antigas ausentes continua limitado ao catálogo. A paginação pode mudar com o layout, preservando o índice textual. Abrir um livro registra a leitura conforme o funcionamento anterior.

## Simulação de atualização

1. Gerar o build anterior em diretório separado. Servi-lo por HTTP na raiz de um servidor de loopback. Usar um perfil de teste isolado. Manter protocolo, host, porta e contexto inalterados até o fim de cada atualização.
2. Importar dois PDFs diferentes, abrir ambos e avançar para posições distintas. Criar um perfil pessoal chamado “Livro impresso” para verificar colisão com o novo perfil predefinido. Alterar tema e tamanho. Criar uma chave local e um cache de outra aplicação como controles.
3. Registrar versão, nomes, chaves e registros das tabelas. Comparar arquivos, capas e textos por SHA-256, os demais campos por valor e todas as entradas do LocalStorage como strings.
4. Trocar o diretório servido pelo build novo e recarregar a mesma página. Aguardar o Service Worker assumir o controle. Comparar com o registro anterior antes de abrir qualquer livro.
5. Cortar o acesso ao servidor, recarregar, continuar o livro e verificar o índice. Alterar temas, perfil e rodapés, redimensionar, navegar, retornar à biblioteca e importar um terceiro PDF local. Conferir novamente o cache.
6. Simular a publicação de uma revisão do Service Worker com identificador de cache e título do HTML diferentes. Detectar a atualização durante a leitura. Verificar que a troca aguarda a biblioteca, é bloqueada com outra janela aberta e só recarrega após a ação Atualizar. Repetir a comparação dos dados.
7. Exportar o JSON, abrir outro contexto vazio, adicionar o mesmo PDF com outro nome e importar. Verificar associação com o novo ID, aviso de arquivos ausentes e preservação de posição local mais recente numa segunda importação. Tentar importar um JSON incompleto e conferir a ausência de alterações.

### Resultados

- Edge e WebKit do Playwright no Windows passaram nas duas comparações e na transferência. O índice 1.661, a 46%, foi recuperado na retomada offline. O perfil pessoal homônimo foi mantido.
- Os dois caches continham 204 URLs, duas fontes locais e o worker do PDF.js de 2.248.830 bytes. Nenhum PDF pessoal foi incluído. A importação offline não aumentou a lista. As tentativas de rede observadas durante o corte foram verificações de atualização de `/sw.js`.
- No WebKit foi necessário usar um perfil persistente com caminho curto para permitir a escrita do Cache Storage no Windows. O teste final serviu o Service Worker gerado sem instrumentação.
- Em teste complementar no Edge, a referência 155.240 continuou visível ao mudar a tipografia e as dimensões de um livro longo. Uma amostra de 68 páginas manteve os limites contínuos. A quantidade de páginas é dependente da composição.
- O WebKit de teste reconheceu os limites prefixados de hifenização. O Edge reconheceu o limite de caracteres, sem os limites prefixados. O resultado linguístico depende dos dicionários disponíveis. Hífens do PDF e caracteres discricionários continuam no texto.
- Não foram testados um iPhone físico, a interface da barra de status do iOS, a permanência sob pressão de espaço nem um deploy público da versão nova.

## Instalação e conservação dos dados

Depois da publicação normal, abra o Lume atualizado no mesmo endereço do Safari. Em **Transferir dados de leitura**, exporte o JSON e guarde os PDFs originais. O JSON inclui títulos, referências dos arquivos, progresso, preferências e perfis. Mantenha-o privado.

Use **Compartilhar → Adicionar à Tela de Início** e, se disponível, **Abrir como App da Web**. Consulte as [instruções da Apple](https://support.apple.com/pt-br/guide/iphone/iphea86e5236/ios). Abra pelo ícone com internet e aguarde a preparação dos recursos. Se os livros não aparecerem, adicione os PDFs originais sem iniciar a leitura e importe o JSON. O aplicativo compara o arquivo e o texto processado antes de aplicar cada posição. Quando faltarem PDFs, adicione-os e importe o JSON novamente.

A importação confirmada substitui os ajustes atuais e combina os perfis. Posições locais de data igual ou mais recente prevalecem. Livros indistinguíveis ou com texto divergente podem exigir retomada manual. O JSON não restaura os próprios documentos, capas ou títulos personalizados após uma reimportação. Verifique o acesso em modo avião antes de depender da instalação. Não apague os dados do Safari, não remova o app e não troque de domínio contando com uma transferência automática.

O cache exige espaço livre e conexão na primeira instalação. A falta de espaço pode impedir novas gravações ou uma atualização. Não há cópia remota. Uma exportação periódica junto com os originais é a forma de recuperação disponível nesta versão.
