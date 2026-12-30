---
name: Etiqueta de equipamento
description: Sistema visual do Blitz Estática. Cada equipe é uma etiqueta de inspeção; o estado vive na cor da etiqueta.
colors:
  fundo: "#e8ecf0"
  superficie: "#f8fafc"
  superficie-elevada: "#ffffff"
  tinta: "#141a21"
  tinta-suave: "#4b5663"
  borda: "#c3ccd6"
  borda-forte: "#8f9bab"
  primaria: "#9f183c"
  primaria-suave: "#f6e2e9"
  ok: "#3fae5a"
  ok-suave: "#dcf1e2"
  atencao: "#f2b233"
  atencao-suave: "#fdf0d2"
  falta: "#c8301e"
  falta-suave: "#f9dfd9"
typography:
  titulo:
    fontFamily: Barlow Condensed
    fontWeight: 700
  texto:
    fontFamily: Barlow
    fontWeight: 400
  codigo:
    fontFamily: JetBrains Mono
    fontWeight: 500
rounded:
  padrao: 6px
  etiqueta: 4px
  chip: 3px
---

## Overview

Ferramenta de campo para inspeção de segurança. O sistema é uma etiqueta de inspeção: aço claro como chão, tinta de estêncil para títulos, etiquetas de status para cada item. Não há gradiente, vidro nem sombra colorida.

Duas superfícies usam o mesmo sistema. O **sistema administrativo** (`/`, com login) cobre dashboard, histórico de blitzes, controle de pendências, materiais e equipes; ele consulta e gerencia, não registra blitz. O **app de campo** (`/campo/`, sem login) é o único lugar onde a blitz é registrada, pelo encarregado ou supervisor, com fila offline e PWA próprio.

## Marca

O símbolo é o **ícone oficial da CGB** (`public/icons/cgb.png`, cópia exata do arquivo da empresa, 396×596). Ele **não pode ser alterado**: sem mudar proporção, cores, recorte, contorno, sombra ou efeito. Na tela, use a classe `.simbolo` e mude só a altura. Os ícones de instalação (`cgb-192`, `cgb-512`, `cgb-maskable-512`, `cgb-apple-180`) precisam ser quadrados: são o mesmo símbolo, na mesma proporção, com margem em volta.

## Colors

- **Fundo aço**: chão da aplicação e furos das etiquetas.
- **Tinta**: cabeçalho e textos principais; fundo da barra de envio.
- **Vinho da marca (`primaria`)**: tirado do símbolo oficial. Ação primária, seleção, foco e barras de participação. `primaria` preenche, com texto branco; `primaria-texto` é usada em links, ícones e contornos.
- **Verde, âmbar e vermelho**: sinalização ISO 3864. Verde = conforme, âmbar = não conforme (atenção), vermelho = faltante. Vermelho nunca aparece como decoração.

## Temas

Dois temas com os mesmos nomes de token em `src/app.css`:

- **Claro**: aço claro como chão, tinta quase preta.
- **Escuro**: grafite profundo como chão (`#0d1116`), superfícies em `#131a21` e `#1a222c`, texto `#e8edf3`. O preenchimento passa a `#ba2255`, a cor mais clara do símbolo, e `primaria-texto` clareia para `#f28aa8` para manter contraste sobre o fundo. Os estados mantêm o significado da sinalização: verde, âmbar e vermelho.

O tema é escolhido pelo botão no cabeçalho e salvo no navegador. Sem escolha, segue a preferência do sistema. O cabeçalho usa tokens próprios (`--topo-*`) para que o tema escuro não fique "invertido".

## Movimento

- Troca de aba: o painel desliza na direção da aba nova e um realce desliza sob a aba ativa.
- Dados: contadores e barras crescem; linhas entram em cascata.
- Avisos: confirmações e erros chegam pelo canto inferior direito.
- Carregamento: esqueletos com brilho suave em vez de texto de espera.
- Preferência de movimento reduzido: todas as animações são desligadas.

## Typography

Barlow Condensed para títulos, rótulos e chips (caixa alta com tracking leve). Barlow para texto corrido e campos. JetBrains Mono para prefixos, números de item, datas e valores monetários. Todas as fontes são servidas pelo próprio projeto (`@fontsource`).

## Layout

- Cabeçalho escuro: símbolo, sigla e nome à esquerda, abas com ícones num trilho central, tema e conta à direita. Instalar app e Sair ficam no menu da conta.
- Conteúdo com largura máxima de 1680px e painéis de 18px de respiro (12px no celular).
- Mobile: abas em barra fixa no rodapé, com rótulos curtos; cabeçalho em uma linha com a marca, o tema e a conta; tabelas viram cartões, com a descrição ou o título primeiro e o nome de cada coluna ao lado do valor; faixa de identificação da equipe presa no checklist da blitz.
- Barra de envio (blitz): fixa na parte de baixo. Trilho de progresso colado à borda superior, à esquerda a contagem e o que falta ("2/7 · 5 itens faltam" ou "Pronto para registrar"), à direita a ação principal na cor da marca. No celular, fica acima da barra de abas.
- Avisos: no canto inferior direito no computador; no celular, descem do topo, logo abaixo do cabeçalho, para não cobrir a barra de envio nem a de abas.
- Alvos de toque: pelo menos 44px no celular, inclusive botões de ação, a conta e o alternador de tema.

## Elevation & Depth

Planos com borda de 1px. Uma sombra fina apenas nos painéis principais e uma sombra para cima na barra de envio fixa.

## Shapes

Cantos de 4px nas etiquetas, 6px nos painéis e campos. Ilhó da etiqueta é uma fenda de 12×5px no canto superior esquerdo, nunca um círculo (para não parecer botão de rádio).

## Components

- **Etiqueta** (`.etiqueta`): cartão com fenda de ilhó.
- **Chip** (`.chip`): status e grupo (EPI/EPC), em caixa alta.
- **Segmento de situação**: três botões OK / Não OK / Faltante por item, sem valor padrão. A selecionada assume a cor do status. Em Não OK ou Faltante, um contador informa quantas unidades (quando o item exige mais de uma).
- **Trilho e preenchimento**: progresso e rankings, animados na entrada.
- **Situação com cor**: vermelho só para Faltante; Não OK em âmbar; OK em verde. Ações (registrar, instalar, salvar) no vinho da marca, nunca em âmbar nem no vermelho-alaranjado de Faltante.
- **Alerta de prioridade** (`.alerta-prioridade` e `SinalPrioridade`): "!" e fundo vermelho claro piscando, 0,7 s para cada lado. É a única coisa que pisca no sistema e só vale para material de prioridade em aberto.
- **Rótulos de situação**: os mesmos nomes dos botões, em qualquer lugar da tela: OK, Faltante, Não OK.
- **Planilha de equipes**: exportar e importar na aba Equipes. Importar cria e atualiza por prefixo e nunca remove; erros de linha viram um aviso só.
- **Conclusão da inspeção** (`TelaEnvio`): tela cheia. A cor do resultado (verde, âmbar ou vermelho) cobre só o topo e desce por trás do título. Avisar no WhatsApp é a única ação em verde; depois de aberta a mensagem, a ação principal passa a ser a próxima inspeção.
- **PDF do checklist**: sempre claro, com o símbolo oficial, um filete vinho sob o cabeçalho e as etiquetas de situação nas cores do tema claro.
- **Seta de área**: ao lado das abas, só para o proprietário. Troca as abas da barra pelas do estoque; no estoque fica à esquerda e volta.
- **Nível de estoque** (`NivelEstoque`): barra com o traço do mínimo sempre no mesmo lugar, para comparar um material com outro. Vermelho = sem estoque, âmbar = abaixo do mínimo, verde = no mínimo ou acima, cinza = fora da compra. Sempre com o número ao lado.
- **Linha "Não comprar"**: fundo `falta-suave` na linha inteira e o rótulo em `falta-texto`, em qualquer filtro da página Estoque.
- **Faixa de situações do estoque**: a largura de cada parte é a fatia dela no total, e cada parte é um filtro.
- **Ícone de tema**: `IconeTema` é o único ícone de tema, usado no cabeçalho e no login.

## Do's and Don'ts

- Faça: status sempre com cor e texto (nunca só cor).
- Faça: números e códigos sempre em mono, alinhados à direita nas tabelas.
- Não faça: rótulo acima de título (eyebrow), borda lateral colorida, gradiente de texto, badge genérico sem significado de status.
