# GAOCG Conecta (extensão do navegador)

Extensão Manifest V3 (Chrome e Edge 116+) que liga o app GAOCG ao SEI e ao E-fisco. Não há servidor intermediário entre ela e esses sistemas: usa as telas deles com o login que a própria pessoa já fez no navegador. Ela não digita senhas e não assina documentos.

## Funções

| Função | O que faz |
|---|---|
| Fila de SOFs | Cria em segundo plano o processo (se for novo), o documento, o texto e inclui no bloco de assinatura escolhido |
| Envio programado | Envia um grupo de SOFs do lote em data e hora marcadas, avisando antes se faltar o login no SEI |
| Envio para processo aberto | Preenche "Incluir Documento" no processo que está aberto, para a pessoa revisar e confirmar |
| Blocos de assinatura | Lista os blocos abertos da unidade logada no SEI |
| Do SEI para o app | Lê SOF, Nota de Empenho, Liquidação e Ordem Bancária do processo e anexa no app |
| Anexar documentos | Leva para o processo do SEI os documentos da base do app |
| Reforços | Procura no SEI reforços de NE que ainda não estão no app |
| Ordens Bancárias | Avisa quando sai OB paga no E-fisco que não está no app |
| Atribuir Processo | Atribui o processo a um usuário da unidade pela tela do SEI |
| Painel lateral | Abre o app ao lado do SEI; o número do processo no app leva direto ao SEI |

## Arquivos

| Arquivo | Papel |
|---|---|
| `manifest.json` | Permissões, endereços permitidos e versão |
| `background.js` | Service worker: recebe os pedidos do app e coordena o resto |
| `content-sei.js` | Roda nas páginas do SEI (cartões e preenchimento) |
| `content-app.js`, `aviso-obs.js`, `obs-comum.js` | Integração com a página do app e avisos |
| `fila-background.js`, `fila-sof.js` | Fila de criação de SOFs |
| `programacoes-background.js` | Envio programado |
| `offscreen.html`, `offscreen-sei.js`, `sei-segundo-plano.js` | Consultas ao SEI sem abrir aba |
| `offscreen-efisco.js`, `pdf-ob.js`, `obs-efisco.*` | Ordens Bancárias do E-fisco |
| `painel.*`, `popup.*` | Painel lateral e configurações |

## Cuidados do desenho

- **Processo errado:** só age no processo cujo número exibido é exatamente o da SOF.
- **Duplicidade:** se o SEI não confirma uma gravação, o item fica como "Confira no SEI" e não é recriado sozinho.
- **Confirmação da pessoa:** nada lido do SEI é criado no app sem conferência, exceto os anexos automáticos de NE, LE e OB.
- **Unidade do SEI:** a extensão não troca a unidade; o processo novo nasce na unidade aberta.

## Instalação

Pela Chrome Web Store, em publicação restrita (não aparece na busca; o link é fornecido por quem mantém o projeto), ou, para desenvolvimento, sem compactação: ver [`INSTALAR.md`](INSTALAR.md). Os dois IDs (loja e desenvolvimento) são reconhecidos pelo app em `js/sei-bridge.js`.

## Permissões

`storage`, `tabs`, `scripting`, `alarms`, `notifications`, `offscreen`, `sidePanel` e `power` (evita a suspensão do computador perto de um envio programado). Acesso apenas a `sei.pe.gov.br` e `efisco.sefaz.pe.gov.br`; só os endereços do app listados em `externally_connectable` podem falar com a extensão.

## Ao mudar algo

| Mudança | Onde ajustar |
|---|---|
| Domínio do app | `manifest.json` (`externally_connectable`, `content_scripts`) e `background.js` |
| Domínio do SEI ou E-fisco | `manifest.json` (`host_permissions`, `content_scripts`) |
| Nome de tipo de documento no SEI | `content-sei.js` (`MAPA_TIPO_DOCUMENTO`) |
| Nova versão | `version` no `manifest.json`; na loja, o pacote vai sem o campo `key` e sem arquivos `.md` |

Depois de alterar, clique em **Recarregar** em `chrome://extensions` e atualize (F5) as abas do SEI e do app.

## Licenciamento

Código próprio. Não incorpora código do SEI Pro (AGPL-3.0).
