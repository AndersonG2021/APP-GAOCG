# Instalar o GAOCG Conecta

## Pela Chrome Web Store (recomendado)

A publicação é restrita: a extensão **não aparece na busca** da loja e só é instalada por quem tem o link. Peça o link a quem mantém o projeto, abra-o no Chrome e clique em **Usar no Chrome**. As atualizações chegam sozinhas.

## Sem a loja (desenvolvimento)

1. Copie a pasta `gaocg-sei-bridge` para um lugar fixo do computador.
2. Abra `chrome://extensions` (ou `edge://extensions`).
3. Ative o **Modo do desenvolvedor** e deixe-o ligado.
4. Clique em **Carregar sem compactação** e escolha a pasta (a que tem o `manifest.json`).

Use só uma das duas instalações: com as duas ativas, desative uma.

## Testar

1. Faça login no SEI.
2. Abra o app GAOCG, também logado.
3. Em uma SOF, use **Enviar agora ao SEI** e acompanhe o quadro "Fila do SEI".

## Se o app não encontrar a extensão

Confira se ela está ativada, clique em **Recarregar** em `chrome://extensions` e atualize (F5) o app e o SEI.
