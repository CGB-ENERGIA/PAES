// Gera a imagem (PNG) e o vídeo animado (MP4) da multa para compartilhar no WhatsApp.
// Tudo é desenhado num canvas 1080×1350 (retrato, o formato que o WhatsApp mostra maior).

import { moeda, numero } from "./format";

export interface DadosMulta {
  faltantes: number;
  trocas: number;
  resolvidos: number;
  valorMulta: number;
}

const LARGURA = 1080;
const ALTURA = 1350;
const MARGEM = 64;

// Paleta fixa (tema escuro do app): a imagem fica igual para quem recebe, seja qual for o tema de quem gerou.
const COR = {
  fundo: "#0c1218",
  brilho: "rgba(186, 34, 85, 0.2)",
  cartao: "#151d26",
  cartaoClaro: "#1b2530",
  borda: "#26313d",
  tinta: "#eef2f6",
  suave: "#93a0ae",
  vidro: "#0a0f14",
  contornoVidro: "#7d8a98",
  falta: "#d4412c",
  faltaTexto: "#f07a66",
  troca: "#f2b233",
  trocaTexto: "#f5c865",
  ok: "#3fae5a",
  okTexto: "#7fd996",
};

const FONTE = {
  titulo: '"Barlow Condensed", "Barlow", system-ui, sans-serif',
  texto: '"Barlow", system-ui, sans-serif',
  codigo: '"JetBrains Mono", ui-monospace, Consolas, monospace',
};

// A animação sobe por 2,2 s e segura o quadro final até completar 5 s.
const DURACAO_ANIMACAO = 2200;
const DURACAO_TOTAL = 5000;

const suavizar = (t: number) => 1 - Math.pow(1 - t, 3);
const inteiro = (valor: number) => numero.format(Math.round(valor));

function retanguloArredondado(ctx: CanvasRenderingContext2D, x: number, y: number, l: number, a: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + l, y, x + l, y + a, r);
  ctx.arcTo(x + l, y + a, x, y + a, r);
  ctx.arcTo(x, y + a, x, y, r);
  ctx.arcTo(x, y, x + l, y, r);
  ctx.closePath();
}

// Cartão com fundo e borda finos, a base de cada bloco da arte.
function cartao(ctx: CanvasRenderingContext2D, x: number, y: number, l: number, a: number, cor = COR.cartao) {
  retanguloArredondado(ctx, x, y, l, a, 28);
  ctx.fillStyle = cor;
  ctx.fill();
  ctx.strokeStyle = COR.borda;
  ctx.lineWidth = 2;
  ctx.stroke();
}

// Rótulo em caixa alta com espaçamento entre letras (quando o navegador permite).
function rotulo(ctx: CanvasRenderingContext2D, texto: string, x: number, y: number, alinhamento: CanvasTextAlign = "left") {
  ctx.font = `600 28px ${FONTE.titulo}`;
  ctx.fillStyle = COR.suave;
  ctx.textAlign = alinhamento;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
  ctx.fillText(texto.toUpperCase(), x, y);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

// ---- Termômetro ----
const TERMO = { cx: 214, topo: 662, base: 988, cyBulbo: 1048 };

// Tubo com topo arredondado e bulbo, desenhados como um só contorno.
function formaTermometro(ctx: CanvasRenderingContext2D, meiaLargura: number, raioBulbo: number) {
  const { cx, topo, base, cyBulbo } = TERMO;
  ctx.beginPath();
  ctx.moveTo(cx - meiaLargura, base);
  ctx.lineTo(cx - meiaLargura, topo);
  ctx.arc(cx, topo, meiaLargura, Math.PI, 0);
  ctx.lineTo(cx + meiaLargura, base);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cyBulbo, raioBulbo, 0, Math.PI * 2);
  ctx.fill();
}

interface Faixa {
  cor: string;
  corTexto: string;
  valor: number;
}

function desenharTermometro(ctx: CanvasRenderingContext2D, faixas: Faixa[], total: number, progresso: number) {
  const { cx, topo, base, cyBulbo } = TERMO;
  const alturaUtil = base - topo;

  // Vidro: contorno e interior, sem linhas internas entre tubo e bulbo.
  ctx.fillStyle = COR.contornoVidro;
  formaTermometro(ctx, 40, 66);
  ctx.fillStyle = COR.vidro;
  formaTermometro(ctx, 35, 61);

  // Escala de referência.
  ctx.strokeStyle = COR.contornoVidro;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  for (const marca of [0.25, 0.5, 0.75]) {
    const y = base - alturaUtil * marca;
    ctx.beginPath();
    ctx.moveTo(cx + 50, y);
    ctx.lineTo(cx + 64, y);
    ctx.stroke();
  }

  // Líquido: as faixas sobem juntas, da base para o topo, até o nível atual.
  const alturaNivel = alturaUtil * progresso;
  const primeira = faixas.find((faixa) => faixa.valor > 0);
  if (primeira) {
    ctx.fillStyle = primeira.cor;
    ctx.beginPath();
    ctx.arc(cx, cyBulbo, 49, 0, Math.PI * 2);
    ctx.fill();
  }

  let y = base;
  let ultimoRotulo = Infinity;
  const rotulos: { y: number; texto: string; cor: string }[] = [];
  faixas.forEach((faixa) => {
    if (faixa.valor <= 0 || total <= 0) return;
    const altura = alturaNivel * (faixa.valor / total);
    ctx.fillStyle = faixa.cor;
    // A primeira faixa desce até dentro do bulbo para emendar com ele.
    const extra = faixa === primeira ? 30 : 0;
    ctx.fillRect(cx - 24, y - altura, 48, altura + extra);
    const yRotulo = Math.min(y - altura / 2, ultimoRotulo - 48);
    ultimoRotulo = yRotulo;
    rotulos.push({ y: yRotulo, texto: `${Math.round((faixa.valor / total) * 100 * progresso)}%`, cor: faixa.corTexto });
    y -= altura;
  });

  // Brilho do vidro.
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  retanguloArredondado(ctx, cx - 17, topo + 4, 8, alturaUtil - 24, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 20, cyBulbo - 20, 10, 0, Math.PI * 2);
  ctx.fill();

  // Percentuais ao lado de cada cor.
  ctx.font = `500 38px ${FONTE.codigo}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const item of rotulos) {
    ctx.fillStyle = item.cor;
    ctx.fillText(item.texto, cx + 78, item.y);
  }
  ctx.textBaseline = "alphabetic";
}

// ---- Quadro completo ----
export function desenharQuadro(ctx: CanvasRenderingContext2D, dados: DadosMulta, tempo: number) {
  const progresso = suavizar(Math.min(1, Math.max(0, tempo)));
  const itensAbertos = dados.faltantes + dados.trocas;
  const representados = itensAbertos + dados.resolvidos;
  const totalAberto = itensAbertos * dados.valorMulta;
  const larguraUtil = LARGURA - MARGEM * 2;

  // Fundo escuro com um brilho da cor da marca no canto superior.
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  const brilho = ctx.createRadialGradient(LARGURA - 120, 40, 0, LARGURA - 120, 40, 760);
  brilho.addColorStop(0, COR.brilho);
  brilho.addColorStop(1, "rgba(186, 34, 85, 0)");
  ctx.fillStyle = brilho;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  ctx.textBaseline = "alphabetic";

  // Cabeçalho: marca à esquerda, data num selo à direita.
  ctx.textAlign = "left";
  ctx.fillStyle = COR.tinta;
  ctx.font = `700 76px ${FONTE.titulo}`;
  // O símbolo oficial, na proporção original.
  const alturaSimbolo = 108;
  const larguraSimbolo = simbolo ? (alturaSimbolo * simbolo.naturalWidth) / simbolo.naturalHeight : 0;
  if (simbolo) ctx.drawImage(simbolo, MARGEM, 72, larguraSimbolo, alturaSimbolo);
  const xMarca = MARGEM + (simbolo ? larguraSimbolo + 26 : 0);
  ctx.fillText("PAES", xMarca, 132);
  ctx.fillStyle = COR.suave;
  ctx.font = `500 24px ${FONTE.texto}`;
  ctx.fillText("Programa de Acompanhamento de Equipamento de Segurança", xMarca, 172);

  const data = new Date().toLocaleDateString("pt-BR");
  ctx.font = `500 26px ${FONTE.texto}`;
  const larguraData = ctx.measureText(data).width + 44;
  retanguloArredondado(ctx, LARGURA - MARGEM - larguraData, 82, larguraData, 52, 26);
  ctx.fillStyle = COR.cartaoClaro;
  ctx.fill();
  ctx.strokeStyle = COR.borda;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = COR.tinta;
  ctx.textAlign = "center";
  ctx.fillText(data, LARGURA - MARGEM - larguraData / 2, 117);

  // Destaque: multa em aberto.
  cartao(ctx, MARGEM, 220, larguraUtil, 256);
  ctx.fillStyle = COR.falta;
  ctx.beginPath();
  ctx.arc(MARGEM + 46, 279, 8, 0, Math.PI * 2);
  ctx.fill();
  rotulo(ctx, "Multa em aberto", MARGEM + 66, 289);
  ctx.textAlign = "left";
  ctx.fillStyle = COR.tinta;
  ctx.font = `500 96px ${FONTE.codigo}`;
  ctx.fillText(moeda.format(Math.round(totalAberto * progresso)), MARGEM + 36, 392);
  ctx.fillStyle = COR.suave;
  ctx.font = `400 30px ${FONTE.texto}`;
  ctx.fillText(
    `${inteiro(itensAbertos)} itens pendentes × ${moeda.format(dados.valorMulta)} por item`,
    MARGEM + 40,
    446,
  );

  // Situação das pendências (não é o total inspecionado: só os itens que tiveram Faltante ou Troca).
  // Termômetro à esquerda, uma linha por situação à direita.
  const topoSituacao = 502;
  cartao(ctx, MARGEM, topoSituacao, larguraUtil, 630);
  rotulo(ctx, "Situação das pendências", MARGEM + 40, topoSituacao + 64);
  ctx.font = `500 28px ${FONTE.texto}`;
  ctx.fillStyle = COR.suave;
  ctx.textAlign = "right";
  ctx.fillText(`${inteiro(representados * progresso)} pendências registradas`, LARGURA - MARGEM - 40, topoSituacao + 64);
  ctx.fillStyle = COR.borda;
  ctx.fillRect(MARGEM + 40, topoSituacao + 92, larguraUtil - 80, 2);

  const faixas: Faixa[] = [
    { cor: COR.falta, corTexto: COR.faltaTexto, valor: dados.faltantes },
    { cor: COR.troca, corTexto: COR.trocaTexto, valor: dados.trocas },
    { cor: COR.ok, corTexto: COR.okTexto, valor: dados.resolvidos },
  ];
  desenharTermometro(ctx, faixas, representados, progresso);

  const linhas = [
    { nome: "Resolvidos", cor: COR.ok, quantidade: dados.resolvidos },
    { nome: "Faltantes", cor: COR.falta, quantidade: dados.faltantes },
    { nome: "Com troca", cor: COR.troca, quantidade: dados.trocas },
  ];
  const xLinha = 470;
  const larguraLinha = LARGURA - MARGEM - 40 - xLinha;
  linhas.forEach((linha, indice) => {
    const y = topoSituacao + 128 + indice * 162;
    retanguloArredondado(ctx, xLinha, y, larguraLinha, 140, 20);
    ctx.fillStyle = COR.cartaoClaro;
    ctx.fill();
    // Faixa de cor à esquerda da linha.
    retanguloArredondado(ctx, xLinha, y, 10, 140, 5);
    ctx.fillStyle = linha.cor;
    ctx.fill();

    ctx.textAlign = "left";
    ctx.fillStyle = COR.tinta;
    ctx.font = `600 34px ${FONTE.texto}`;
    ctx.fillText(linha.nome, xLinha + 36, y + 54);
    ctx.textAlign = "right";
    ctx.fillStyle = COR.suave;
    ctx.font = `500 26px ${FONTE.texto}`;
    ctx.fillText(`${inteiro(linha.quantidade * progresso)} itens`, xLinha + larguraLinha - 28, y + 54);
    ctx.textAlign = "left";
    ctx.fillStyle = COR.tinta;
    ctx.font = `500 46px ${FONTE.codigo}`;
    ctx.fillText(moeda.format(Math.round(linha.quantidade * dados.valorMulta * progresso)), xLinha + 36, y + 112);
  });

  // Regra da multa, com um ícone de aviso.
  const topoRegra = 1158;
  cartao(ctx, MARGEM, topoRegra, larguraUtil, 112, "rgba(242, 178, 51, 0.08)");
  ctx.strokeStyle = COR.troca;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(MARGEM + 58, topoRegra + 56, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COR.troca;
  ctx.font = `700 30px ${FONTE.texto}`;
  ctx.textAlign = "center";
  ctx.fillText("!", MARGEM + 58, topoRegra + 67);
  // A regra fica numa linha só: a fonte diminui até o texto caber no cartão.
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = COR.tinta;
  const regra = `A multa é de ${moeda.format(dados.valorMulta)} para cada item faltante ou pendente de troca.`;
  const larguraRegra = larguraUtil - 140;
  let tamanho = 28;
  do {
    ctx.font = `400 ${tamanho}px ${FONTE.texto}`;
  } while (ctx.measureText(regra).width > larguraRegra && --tamanho > 18);
  ctx.fillText(regra, MARGEM + 104, topoRegra + 57);
  ctx.textBaseline = "alphabetic";

  // Rodapé.
  ctx.textAlign = "center";
  ctx.fillStyle = COR.suave;
  ctx.font = `500 22px ${FONTE.texto}`;
  ctx.fillText("PAES · Controle de pendências", LARGURA / 2, ALTURA - 34);
}

let simbolo: HTMLImageElement | null = null;

// Sem o arquivo (sem conexão, por exemplo) a arte sai só com o nome do sistema.
async function carregarSimbolo() {
  if (simbolo) return;
  const imagem = new Image();
  imagem.src = "/icons/cgb.png";
  await imagem.decode().then(
    () => (simbolo = imagem),
    () => null,
  );
}

// Garante que as fontes do app estejam carregadas antes de desenhar.
async function carregarFontes() {
  if (!("fonts" in document)) return;
  await Promise.all(
    [
      `700 76px ${FONTE.titulo}`,
      `600 28px ${FONTE.titulo}`,
      `400 30px ${FONTE.texto}`,
      `500 26px ${FONTE.texto}`,
      `600 34px ${FONTE.texto}`,
      `500 46px ${FONTE.codigo}`,
    ].map((fonte) => document.fonts.load(fonte).catch(() => [])),
  );
}

// Data e hora locais no nome (ex.: multa-paes-2026-11-30-1530.gif), para cada arquivo gerado ser fácil de achar.
function nomeArquivo(extensao: string) {
  const agora = new Date();
  const dois = (valor: number) => String(valor).padStart(2, "0");
  const data = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
  return `multa-paes-${data}-${dois(agora.getHours())}${dois(agora.getMinutes())}.${extensao}`;
}

export async function gerarImagem(dados: DadosMulta): Promise<File> {
  await Promise.all([carregarFontes(), carregarSimbolo()]);
  const canvas = document.createElement("canvas");
  canvas.width = LARGURA;
  canvas.height = ALTURA;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("O navegador não conseguiu criar a imagem.");
  desenharQuadro(ctx, dados, 1);
  const blob = await new Promise<Blob | null>((resolver) => canvas.toBlob(resolver, "image/png"));
  if (!blob) throw new Error("Não foi possível gerar a imagem.");
  return new File([blob], nomeArquivo("png"), { type: "image/png" });
}

// Vídeo: MP4 é o formato que o WhatsApp aceita em todos os celulares; WebM fica como reserva
// para o navegador que não grava MP4.
function formatoDeVideo(): { mimeType: string; extensao: string } | null {
  if (typeof MediaRecorder === "undefined") return null;
  const opcoes = [
    { mimeType: "video/mp4;codecs=avc1", extensao: "mp4" },
    { mimeType: "video/mp4", extensao: "mp4" },
    { mimeType: "video/webm;codecs=vp9", extensao: "webm" },
    { mimeType: "video/webm", extensao: "webm" },
  ];
  return opcoes.find((opcao) => MediaRecorder.isTypeSupported(opcao.mimeType)) ?? null;
}

export function videoDisponivel(): boolean {
  return formatoDeVideo() !== null && typeof HTMLCanvasElement.prototype.captureStream === "function";
}

// O vídeo abre com o resultado completo (é o quadro que vira a miniatura no WhatsApp), depois o
// termômetro sobe e os números contam, e o quadro final fica parado até o fim.
const ABERTURA_VIDEO = 800;

export async function gerarVideo(dados: DadosMulta): Promise<File> {
  const formato = formatoDeVideo();
  if (!formato) throw new Error("Este navegador não grava vídeo. Use a imagem.");
  await Promise.all([carregarFontes(), carregarSimbolo()]);
  const canvas = document.createElement("canvas");
  canvas.width = LARGURA;
  canvas.height = ALTURA;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("O navegador não conseguiu criar o vídeo.");
  desenharQuadro(ctx, dados, 1);

  const fluxo = canvas.captureStream(30);
  const gravador = new MediaRecorder(fluxo, { mimeType: formato.mimeType, videoBitsPerSecond: 6_000_000 });
  const partes: Blob[] = [];
  gravador.ondataavailable = (evento) => {
    if (evento.data.size > 0) partes.push(evento.data);
  };
  const terminou = new Promise<void>((resolver) => {
    gravador.onstop = () => resolver();
  });

  // A gravação é em tempo real: cada quadro é desenhado conforme o tempo passa.
  gravador.start();
  const inicio = performance.now();
  await new Promise<void>((resolver) => {
    const quadro = (agora: number) => {
      const decorrido = agora - inicio;
      const tempo = decorrido < ABERTURA_VIDEO ? 1 : (decorrido - ABERTURA_VIDEO) / DURACAO_ANIMACAO;
      desenharQuadro(ctx, dados, tempo);
      if (decorrido >= ABERTURA_VIDEO + DURACAO_TOTAL) {
        resolver();
        return;
      }
      requestAnimationFrame(quadro);
    };
    requestAnimationFrame(quadro);
  });
  gravador.stop();
  await terminou;
  fluxo.getTracks().forEach((faixa) => faixa.stop());

  const tipo = formato.mimeType.split(";")[0];
  return new File([new Blob(partes, { type: tipo })], nomeArquivo(formato.extensao), { type: tipo });
}

function baixar(arquivo: File) {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Sempre salva o arquivo em Downloads. No celular (tela de toque) também abre a folha de compartilhamento,
// onde aparece o WhatsApp; no computador fica só o download.
export async function salvarArquivo(arquivo: File): Promise<void> {
  baixar(arquivo);
  const celular = matchMedia("(pointer: coarse)").matches;
  if (!celular || !navigator.canShare?.({ files: [arquivo] })) return;
  try {
    await navigator.share({ files: [arquivo], title: "Multa PAES" });
  } catch {
    // Compartilhamento cancelado ou recusado: o arquivo já está salvo em Downloads.
  }
}
