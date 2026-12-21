# GAOCG App

Aplicação web interna da Gerência Administrativa Orçamentária dos Contratos de Gestão (GAOCG), da Secretaria de Saúde de Pernambuco. Acompanha o ciclo de pagamento dos Contratos de Gestão das unidades de saúde geridas por OSS (Hospitais, UPAs, UPAEs, Carreta da Mulher), do pedido orçamentário ao pagamento, integrado ao SEI e ao E-fisco por uma extensão de navegador.

## O que o sistema faz

| Tela | Para que serve |
|---|---|
| **Dashboard** | Indicadores de SOFs, Notas de Empenho, Recibos e contratos, com atalhos para as telas já filtradas |
| **SOF** | Solicitação Orçamentária e Financeira: criação rápida ou completa, fontes e cronograma por mês, andamento, geração do documento e envio ao SEI |
| **SOF > Lote** | Preparar várias SOFs, corrigir na própria lista e enviar ao SEI na hora ou em data e hora programadas |
| **Notas de Empenho** | Uma NE por número (original + reforços), valor atual descontado o que foi liquidado, alerta de saldo baixo e busca de reforços no SEI |
| **Recibos** | Processo de pagamento por unidade e objeto, parcela dividida, leitura da Nota de Liquidação e da Ordem Bancária |
| **Unidades** | Cadastro mestre: OSS, contrato de gestão, termos aditivos, dados orçamentários |
| **Metas de Processos** | Quantos processos se esperam por mês para cada unidade e objeto |
| **Fluxograma GAOCG** | Modelagem dos processos da gerência (exportada do Bizagi) |
| **Listas Personalizadas** | Opções de OSS, Objeto, Andamento e Status, mantidas pela própria equipe |
| **Log de Auditoria** | Histórico de alterações |
| **Sugestões** | Canal de sugestões dos usuários, com fotos |
| **Usuários** | Gestão de contas (perfis de gestão) |

Também há relatórios configuráveis, aviso de edição simultânea e modo claro/escuro.

### Perfis

- **Analista:** trabalha em qualquer processo; no log, vê as próprias ações.
- **Gerente:** além disso, administra usuários, listas e modelos.
- **Administrador do aplicativo:** além disso, responde sugestões e administra o acesso de sistemas externos.

As permissões são conferidas no servidor, não só na tela.

## Arquitetura

```
 Navegador
 ┌──────────────────────┐        ┌───────────────────────────────┐
 │ App web (este repo)  │◄──────►│ Extensão GAOCG Conecta        │──► SEI e E-fisco
 │ HTML/CSS/JS sem build│        │ (Manifest V3, neste repo)     │    (sessão do próprio usuário)
 └──────────┬───────────┘        └───────────────────────────────┘
            │ HTTPS (JSON)
 ┌──────────▼───────────┐        ┌───────────────────────────────┐
 │ API: Supabase Edge   │◄──────►│ Serviço de arquivos           │──► Google Drive, OCR, e-mail
 │ Function (Deno/TS)   │        │ (Google Apps Script)          │
 └──────────┬───────────┘        └───────────────────────────────┘
            │
 ┌──────────▼───────────┐
 │ PostgreSQL (Supabase)│
 └──────────────────────┘
```

- **Frontend:** JavaScript puro, um módulo por tela, sem framework e sem etapa de build.
- **Backend:** uma única função (`api`) no Supabase. Toda chamada é `POST` com `{ action, token, ... }` e a resposta é `{ ok, data }` ou `{ ok: false, error }`.
- **Banco:** PostgreSQL no Supabase. O navegador não acessa o banco diretamente.
- **Arquivos:** os PDFs ficam no Google Drive; o serviço em Apps Script salva, lê por OCR e envia e-mails.
- **SEI e E-fisco:** não há integração oficial por API. A extensão usa as telas desses sistemas com o login da própria pessoa. A assinatura de documentos continua manual.

Até novembro de 2026 o backend era Google Apps Script com Google Sheets. Comentários que citam arquivos `.gs` se referem a essa versão; as regras foram portadas para os arquivos `.ts` de mesmo assunto.

## Repositórios

| Onde | Conteúdo |
|---|---|
| Este repositório (público) | App web, extensão e documentação |
| Backend (privado) | Função `api`, migrações do banco, serviço de arquivos e testes. O acesso é pedido a quem mantém o projeto |

O código do servidor e qualquer segredo ficam **fora** deste repositório.

## Estrutura

```
index.html            Página única do app
css/                  style.css (base) e tema-novo.css (tema e modo escuro)
js/                   Módulos do app (ver abaixo)
manifest.json, sw.js  Instalação como app (sem modo offline)
privacidade.html      Política de privacidade (usada também pela loja do Chrome)
Extension/            Extensão GAOCG Conecta (README próprio)
fluxograma-gaocg/     Diagramas exibidos na tela Fluxograma
docs/                 Documentação complementar e histórica
PROGRESS.md           Diário de decisões e mudanças, em ordem cronológica
```

### Módulos em `js/`

| Arquivo | Responsabilidade |
|---|---|
| `app.js` | Inicialização, navegação entre telas, componentes comuns |
| `api.js`, `auth.js`, `cache-abas.js` | Chamadas à API, sessão e cache por tela |
| `sof.js`, `sof-rapida.js`, `lote-sof.js` | SOF completa, criação rápida e lote |
| `sei-bridge.js`, `fila-sei.js`, `reforcos-sei.js` | Ponte com a extensão, fila de envio ao SEI, busca de reforços |
| `notas-empenho.js`, `recibos.js` | Notas de Empenho e Recibos |
| `unidades.js`, `metas-processos.js`, `listas.js`, `usuarios.js` | Cadastros |
| `dashboard.js`, `relatorios.js` | Indicadores e relatórios |
| `log-auditoria.js`, `edicao-simultanea.js`, `sugestoes.js` | Auditoria, edição simultânea, sugestões |
| `fluxograma.js`, `tema.js` | Fluxograma e aparência |

## Regras de negócio que ajudam a ler o código

- Uma **SOF** tem uma ou mais **fontes** (SUS, Tesouro, Operação de Crédito), cada uma com cronograma mensal. O valor gravado `Outra` é exibido como **OP Crédito**. No documento do SEI vão os códigos 500 (Tesouro), 600 (SUS) e 754 (OP Crédito).
- **Rateio** é um objeto de despesa da fonte Tesouro, não uma fonte.
- A **Nota de Empenho** pertence a uma fonte da SOF; reforços somam no número original.
- A **parcela mensal** da unidade vem do valor do contrato mais os termos aditivos.
- O **lote** fica guardado no servidor e não conta em totais nem relatórios até ser enviado.
- Exclusões de processos são lógicas e registradas no log.

## Desenvolvimento

Não há dependências nem build no frontend: basta servir a pasta com um servidor estático, por exemplo:

```bash
python -m http.server 8000
```

> **Atenção:** `js/api.js` aponta para a API de **produção**. Rodando localmente sem trocar `API_URL`, tudo o que for gravado vai para os dados reais. Use um ambiente de testes próprio antes de desenvolver. Ao mudar a URL ou o domínio do app, ajuste também a extensão (`manifest.json` e `background.js`).

Convenções:

- Nomes, comentários e telas em português.
- Funções internas terminam com `_`.
- Texto vindo de usuários ou documentos passa por `UI.escaparHtml` antes de ir para a tela.
- Nenhuma senha, chave ou dado pessoal no repositório, nem em exemplos.

## Publicação

| Endereço | Repositório de origem | Uso |
|---|---|---|
| **https://gaocg.netlify.app** | `AndersonG2021/APP-GAOCG` | **Oficial**, o que os usuários acessam |
| GitHub Pages | `AndersonG2021/APP-GAOCG` | Alternativo, mesmo conteúdo |
| GitHub Pages | `dgmcg-ses-pe/gaocg-sistema` | Cópia institucional, atualizada depois de autorização |

> **Atenção:** todo `push` na branch `main` de `AndersonG2021/APP-GAOCG` vai direto para o endereço oficial. Não há ambiente de testes separado: desenvolva em outra branch e só leve para a `main` o que estiver conferido. Todos os endereços usam a mesma API e os mesmos dados.

O backend é publicado à parte, pelo repositório privado.

## Extensão do navegador

Ver [`Extension/gaocg-sei-bridge/README.md`](Extension/gaocg-sei-bridge/README.md) e o guia [`INSTALAR.md`](Extension/gaocg-sei-bridge/INSTALAR.md).

## Consulta por sistemas externos

Há endpoints somente de leitura para ferramentas como Power BI e Excel, com chave própria emitida pelo Administrador. Ver [`docs/API_CONSULTA_EXTERNA.md`](docs/API_CONSULTA_EXTERNA.md).

## Documentação

| Documento | Situação |
|---|---|
| Este README e os da extensão | Estado atual |
| `docs/API_CONSULTA_EXTERNA.md` | Contrato da consulta externa |
| `PROGRESS.md` | Histórico. Entradas antigas descrevem a arquitetura anterior |
| Demais arquivos de `docs/` e `RELATORIO_LENTIDAO_SOF.md` | Históricos, desatualizados |

## Limitações conhecidas

- A extensão depende das telas do SEI e do E-fisco: uma mudança neles pode exigir ajuste.
- Os envios ao SEI, inclusive os programados, só acontecem com o computador da pessoa ligado, o navegador aberto e o SEI logado.
- A leitura de PDFs por OCR pode falhar em documentos digitalizados; o app pede conferência.
- Trocar a NE de um Recibo depois de anexar a Nota de Liquidação ou a Ordem Bancária não refaz a validação: remova e anexe de novo.
