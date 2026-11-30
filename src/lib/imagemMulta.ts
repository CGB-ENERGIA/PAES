// Gera a imagem (PNG) e a animação (vídeo) da multa para compartilhar no WhatsApp.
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

// Paleta fixa (tema escuro do app): a imagem fica igual para quem recebe, seja qual for o tema de quem gerou.
const COR = {
  fundo: "#0f151c",
  fundoTopo: "#17202a",
  cartao: "#17202a",
  borda: "#2a3440",
  tinta: "#e8edf3",
  suave: "#9aa6b4",
  vidro: "#0b1016",
  falta: "#d4412c",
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

// Quebra o texto em linhas que cabem na largura.
function quebrarTexto(ctx: CanvasRenderingContext2D, texto: string, largura: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto.split(" ")) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (ctx.measureText(tentativa).width > largura && atual) {
      linhas.push(atual);
      atual = palavra;
    } else {
      atual = tentativa;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

// ---- Termômetro ----
const TERMO = { cx: 190, topo: 560, base: 1010, cyBulbo: 1078 };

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

  // Vidro: contorno claro e interior escuro, sem linhas internas entre tubo e bulbo.
  ctx.fillStyle = COR.suave;
  formaTermometro(ctx, 46, 74);
  ctx.fillStyle = COR.vidro;
  formaTermometro(ctx, 40, 68);

  // Escala de referência.
  ctx.strokeStyle = COR.suave;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 4;
  for (const marca of [0.25, 0.5, 0.75]) {
    const y = base - alturaUtil * marca;
    ctx.beginPath();
    ctx.moveTo(cx + 56, y);
    ctx.lineTo(cx + 74, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Líquido: as faixas sobem juntas, da base para o topo, até o nível atual.
  const alturaNivel = alturaUtil * progresso;
  const primeira = faixas.find((faixa) => faixa.valor > 0);
  if (primeira) {
    ctx.fillStyle = primeira.cor;
    ctx.beginPath();
    ctx.arc(cx, cyBulbo, 54, 0, Math.PI * 2);
    ctx.fill();
  }

  let y = base;
  let ultimoRotulo = Infinity;
  const rotulos: { y: number; texto: string; cor: string }[] = [];
  faixas.forEach((faixa, indice) => {
    if (faixa.valor <= 0 || total <= 0) return;
    const altura = alturaNivel * (faixa.valor / total);
    ctx.fillStyle = faixa.cor;
    // A primeira faixa desce até dentro do bulbo para emendar com ele.
    const extra = indice === faixas.indexOf(primeira!) ? 34 : 0;
    ctx.fillRect(cx - 28, y - altura, 56, altura + extra);
    const yRotulo = Math.min(y - altura / 2, ultimoRotulo - 50);
    ultimoRotulo = yRotulo;
    rotulos.push({ y: yRotulo, texto: `${Math.round((faixa.valor / total) * 100 * progresso)}%`, cor: faixa.corTexto });
    y -= altura;
  });

  // Brilho do vidro.
  ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
  retanguloArredondado(ctx, cx - 20, topo + 6, 9, alturaUtil - 30, 4.5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx - 22, cyBulbo - 24, 11, 0, Math.PI * 2);
  ctx.fill();

  // Percentuais ao lado de cada cor.
  ctx.font = `500 42px ${FONTE.codigo}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const rotulo of rotulos) {
    ctx.fillStyle = rotulo.cor;
    ctx.fillText(rotulo.texto, cx + 88, rotulo.y);
  }
}

// ---- Quadro completo ----
export function desenharQuadro(ctx: CanvasRenderingContext2D, dados: DadosMulta, tempo: number) {
  const progresso = suavizar(Math.min(1, Math.max(0, tempo)));
  const itensAbertos = dados.faltantes + dados.trocas;
  const representados = itensAbertos + dados.resolvidos;
  const totalAberto = itensAbertos * dados.valorMulta;

  // Fundo com leve degradê.
  const degrade = ctx.createLinearGradient(0, 0, 0, ALTURA);
  degrade.addColorStop(0, COR.fundoTopo);
  degrade.addColorStop(1, COR.fundo);
  ctx.fillStyle = degrade;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  // Cabeçalho: marca e data.
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = COR.tinta;
  ctx.font = `700 80px ${FONTE.titulo}`;
  ctx.fillText("PAES", 80, 140);
  ctx.fillStyle = COR.suave;
  ctx.font = `500 26px ${FONTE.texto}`;
  ctx.fillText("Programa de Acompanhamento de Equipamento de Segurança", 80, 184);
  ctx.textAlign = "right";
  ctx.font = `500 30px ${FONTE.texto}`;
  ctx.fillText(new Date().toLocaleDateString("pt-BR"), LARGURA - 80, 140);

  // Faixa colorida sob o cabeçalho, nas três cores do termômetro.
  const larguraFaixa = (LARGURA - 160) / 3;
  [COR.falta, COR.troca, COR.ok].forEach((cor, indice) => {
    ctx.fillStyle = cor;
    ctx.fillRect(80 + indice * larguraFaixa, 214, larguraFaixa, 6);
  });

  // Total em aberto.
  ctx.textAlign = "left";
  ctx.fillStyle = COR.suave;
  ctx.font = `600 38px ${FONTE.titulo}`;
  ctx.fillText("MULTA EM ABERTO", 80, 300);
  ctx.fillStyle = COR.tinta;
  ctx.font = `500 104px ${FONTE.codigo}`;
  ctx.fillText(moeda.format(Math.round(totalAberto * progresso)), 80, 405);
  ctx.fillStyle = COR.suave;
  ctx.font = `400 34px ${FONTE.texto}`;
  ctx.fillText(`${inteiro(itensAbertos)} itens × ${moeda.format(dados.valorMulta)}`, 80, 460);

  // Termômetro.
  const faixas: Faixa[] = [
    { cor: COR.falta, corTexto: COR.falta, valor: dados.faltantes },
    { cor: COR.troca, corTexto: COR.trocaTexto, valor: dados.trocas },
    { cor: COR.ok, corTexto: COR.okTexto, valor: dados.resolvidos },
  ];
  desenharTermometro(ctx, faixas, representados, progresso);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COR.suave;
  ctx.font = `500 32px ${FONTE.texto}`;
  ctx.fillText(`${inteiro(representados * progresso)} itens`, TERMO.cx, 1196);

  // Legenda: uma linha por situação, com valor e quantidade.
  const linhas = [
    { nome: "Resolvidos", cor: COR.ok, quantidade: dados.resolvidos },
    { nome: "Faltantes", cor: COR.falta, quantidade: dados.faltantes },
    { nome: "Com troca", cor: COR.troca, quantidade: dados.trocas },
  ];
  ctx.textAlign = "left";
  linhas.forEach((linha, indice) => {
    const y = 600 + indice * 190;
    ctx.fillStyle = linha.cor;
    retanguloArredondado(ctx, 500, y - 32, 34, 34, 8);
    ctx.fill();
    ctx.fillStyle = COR.tinta;
    ctx.font = `500 44px ${FONTE.texto}`;
    ctx.fillText(linha.nome, 554, y);
    ctx.font = `500 56px ${FONTE.codigo}`;
    ctx.fillText(moeda.format(Math.round(linha.quantidade * dados.valorMulta * progresso)), 500, y + 72);
    ctx.fillStyle = COR.suave;
    ctx.font = `400 30px ${FONTE.texto}`;
    ctx.fillText(`${inteiro(linha.quantidade * progresso)} itens`, 500, y + 118);
  });

  // Explicação da regra.
  ctx.fillStyle = COR.cartao;
  retanguloArredondado(ctx, 80, 1226, LARGURA - 160, 96, 18);
  ctx.fill();
  ctx.strokeStyle = COR.borda;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = COR.tinta;
  ctx.font = `400 30px ${FONTE.texto}`;
  const regra = `A multa é de ${moeda.format(dados.valorMulta)} para cada item faltante ou pendente de troca.`;
  quebrarTexto(ctx, regra, LARGURA - 220)
    .slice(0, 2)
    .forEach((texto, indice) => ctx.fillText(texto, 110, 1264 + indice * 38));
}

// Garante que as fontes do app estejam carregadas antes de desenhar.
async function carregarFontes() {
  if (!("fonts" in document)) return;
  await Promise.all(
    [
      `700 80px ${FONTE.titulo}`,
      `600 38px ${FONTE.titulo}`,
      `400 30px ${FONTE.texto}`,
      `500 44px ${FONTE.texto}`,
      `500 56px ${FONTE.codigo}`,
    ].map((fonte) => document.fonts.load(fonte).catch(() => [])),
  );
}

function criarCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = LARGURA;
  canvas.height = ALTURA;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("O navegador não conseguiu criar a imagem.");
  return { canvas, ctx };
}

const nomeArquivo = (extensao: string) => `multa-paes-${new Date().toISOString().slice(0, 10)}.${extensao}`;

export async function gerarImagem(dados: DadosMulta): Promise<File> {
  await carregarFontes();
  const { canvas, ctx } = criarCanvas();
  desenharQuadro(ctx, dados, 1);
  const blob = await new Promise<Blob | null>((resolver) => canvas.toBlob(resolver, "image/png"));
  if (!blob) throw new Error("Não foi possível gerar a imagem.");
  return new File([blob], nomeArquivo("png"), { type: "image/png" });
}

// MP4 é o formato que o WhatsApp aceita em todos os celulares; WebM fica como reserva no navegador que não grava MP4.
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

// Grava a animação em tempo real: o termômetro sobe, os números contam e o quadro final fica parado.
export async function gerarVideo(dados: DadosMulta): Promise<File> {
  const formato = formatoDeVideo();
  if (!formato) throw new Error("Este navegador não grava vídeo. Use a imagem.");
  await carregarFontes();
  const { canvas, ctx } = criarCanvas();
  desenharQuadro(ctx, dados, 0);

  const fluxo = canvas.captureStream(30);
  const gravador = new MediaRecorder(fluxo, { mimeType: formato.mimeType, videoBitsPerSecond: 6_000_000 });
  const partes: Blob[] = [];
  gravador.ondataavailable = (evento) => {
    if (evento.data.size > 0) partes.push(evento.data);
  };
  const terminou = new Promise<void>((resolver) => {
    gravador.onstop = () => resolver();
  });

  gravador.start();
  const inicio = performance.now();
  await new Promise<void>((resolver) => {
    const quadro = (agora: number) => {
      const decorrido = agora - inicio;
      desenharQuadro(ctx, dados, decorrido / DURACAO_ANIMACAO);
      if (decorrido >= DURACAO_TOTAL) {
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
export const ehCelular = () => matchMedia("(pointer: coarse)").matches;

export async function salvarArquivo(arquivo: File): Promise<void> {
  baixar(arquivo);
  if (!ehCelular() || !navigator.canShare?.({ files: [arquivo] })) return;
  try {
    await navigator.share({ files: [arquivo], title: "Multa PAES" });
  } catch {
    // Compartilhamento cancelado ou recusado: o arquivo já está salvo em Downloads.
  }
}
