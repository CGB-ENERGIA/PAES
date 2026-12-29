import { jsPDF } from "jspdf";
import { quantidadePendente } from "../lib/compartilhado";
import { formatarData } from "../lib/format";
import { contarSituacoes, gruposPendentes, itensPendentes, type Relatorio, type SituacaoNoRelatorio } from "./conclusao";
import { jpegReduzido } from "./foto";

// PDF do checklist, com o símbolo da CGB e as cores da marca. É feito no celular: funciona sem conexão. Medidas em mm, A4.

type Cor = [number, number, number];

// As cores do tema claro de src/app.css: papel é sempre claro.
const TINTA: Cor = [20, 26, 33];
const SUAVE: Cor = [75, 86, 99];
const BORDA: Cor = [195, 204, 214];
const FAIXA: Cor = [243, 246, 249];
const VINHO: Cor = [159, 24, 60];
const SITUACOES: Record<SituacaoNoRelatorio, { rotulo: string; texto: Cor; fundo: Cor }> = {
  ok: { rotulo: "OK", texto: [29, 107, 53], fundo: [220, 241, 226] },
  nao_ok: { rotulo: "TROCA", texto: [138, 90, 0], fundo: [253, 240, 210] },
  faltante: { rotulo: "FALTANTE", texto: [163, 38, 15], fundo: [249, 223, 217] },
  na: { rotulo: "N/A", texto: SUAVE, fundo: [232, 236, 240] },
};

const LARGURA = 210;
const ALTURA = 297;
const MARGEM = 15;
const UTIL = LARGURA - 2 * MARGEM;
const FIM = ALTURA - 18;

// Lado maior das fotos no arquivo, em pixels: nítido no papel e leve para mandar pelo WhatsApp. As da inspeção saem maiores.
const LADO_FOTO_ITEM = 900;
const LADO_FOTO_INSPECAO = 1400;

interface FotoPronta {
  bytes: Uint8Array;
  largura: number;
  altura: number;
}

async function prepararFoto(blob: Blob, ladoMaximo: number): Promise<FotoPronta | null> {
  const url = URL.createObjectURL(blob);
  const imagem = new Image();
  try {
    await new Promise<void>((resolver, rejeitar) => {
      imagem.onload = () => resolver();
      imagem.onerror = () => rejeitar(new Error("foto ilegível"));
      imagem.src = url;
    });
    const { naturalWidth: largura, naturalHeight: altura } = imagem;
    const reduzida = await jpegReduzido(imagem, largura, altura, ladoMaximo);
    return { bytes: new Uint8Array(await reduzida.arrayBuffer()), largura, altura };
  } catch {
    // Uma foto que não abre não impede o resto do documento.
    return null;
  } finally {
    imagem.src = "";
    URL.revokeObjectURL(url);
  }
}

interface FotoNoLugar {
  foto: FotoPronta;
  x: number;
  y: number;
  largura: number;
  altura: number;
}

interface DistribuicaoFotos {
  lugares: FotoNoLugar[];
  area: number;
  altura: number;
}

// Distribui as fotos em linhas, na ordem, sem cortar, e escolhe a divisão em que elas ficam maiores no espaço dado.
function distribuirFotos(fotos: FotoPronta[], largura: number, altura: number, vao: number): DistribuicaoFotos {
  let melhor: DistribuicaoFotos = { lugares: [], area: 0, altura: 0 };
  // Cada bit diz se há quebra de linha depois da foto.
  for (let quebras = 0; quebras < 2 ** (fotos.length - 1); quebras++) {
    const linhas: FotoPronta[][] = [[]];
    fotos.forEach((foto, posicao) => {
      linhas[linhas.length - 1].push(foto);
      if (posicao < fotos.length - 1 && quebras & (1 << posicao)) linhas.push([]);
    });
    // Em cada linha as fotos têm a mesma altura e ocupam a largura toda; se passar da altura, todas encolhem juntas.
    const alturas = linhas.map(
      (linha) => (largura - vao * (linha.length - 1)) / linha.reduce((soma, foto) => soma + foto.largura / foto.altura, 0),
    );
    const espaco = altura - vao * (linhas.length - 1);
    const escala = Math.min(1, espaco / alturas.reduce((soma, h) => soma + h, 0));
    const lugares: FotoNoLugar[] = [];
    let y = 0;
    linhas.forEach((linha, indice) => {
      const h = alturas[indice] * escala;
      let x = 0;
      for (const foto of linha) {
        const w = (h * foto.largura) / foto.altura;
        lugares.push({ foto, x, y, largura: w, altura: h });
        x += w + vao;
      }
      y += h + vao;
    });
    const area = lugares.reduce((soma, lugar) => soma + lugar.largura * lugar.altura, 0);
    if (area > melhor.area) melhor = { lugares, area, altura: y - vao };
  }
  return melhor;
}

export function nomeDoArquivo(relatorio: Relatorio): string {
  const limpo = (texto: string) =>
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  const pessoa = relatorio.escopo === "epi" ? `-${limpo(relatorio.nomes[0] ?? "")}` : "";
  return `Checklist-${relatorio.escopo.toUpperCase()}-${limpo(relatorio.prefixo)}${pessoa}-${relatorio.data}.pdf`;
}

export async function gerarPdf(relatorio: Relatorio, lerFoto: (id: string) => Promise<Blob | null>): Promise<File> {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const tipo = relatorio.escopo.toUpperCase();
  const contagem = contarSituacoes(relatorio.itens);
  const pendentes = itensPendentes(relatorio.itens);
  let y = MARGEM;

  const fonte = (tamanho: number, cor: Cor = TINTA, peso: "normal" | "bold" = "normal") => {
    doc.setFont("helvetica", peso);
    doc.setFontSize(tamanho);
    doc.setTextColor(...cor);
  };
  const preencher = (x: number, topo: number, largura: number, altura: number, cor: Cor) => {
    doc.setFillColor(...cor);
    doc.rect(x, topo, largura, altura, "F");
  };
  const linha = (topo: number, cor: Cor = BORDA, espessura = 0.2) => {
    doc.setDrawColor(...cor);
    doc.setLineWidth(espessura);
    doc.line(MARGEM, topo, LARGURA - MARGEM, topo);
  };
  const novaPagina = () => {
    doc.addPage();
    y = MARGEM;
  };
  const reservar = (altura: number) => {
    if (y + altura > FIM) novaPagina();
  };
  const etiqueta = (situacao: SituacaoNoRelatorio, x: number, topo: number, largura = 22) => {
    const { rotulo, texto, fundo } = SITUACOES[situacao];
    doc.setFillColor(...fundo);
    doc.roundedRect(x, topo, largura, 5.2, 0.8, 0.8, "F");
    fonte(7.5, texto, "bold");
    doc.text(rotulo, x + largura / 2, topo + 3.6, { align: "center" });
  };
  const titulo = (texto: string, precisa: number) => {
    reservar(12 + precisa);
    y += 9;
    fonte(12.5, TINTA, "bold");
    doc.text(texto, MARGEM, y);
    y += 3;
  };

  // Cabeçalho. O símbolo é o arquivo oficial, sem alteração: a largura segue a proporção dele.
  const simbolo = new Uint8Array(await (await fetch("/icons/cgb.png")).arrayBuffer());
  const medidas = doc.getImageProperties(simbolo);
  const alturaSimbolo = 21;
  const larguraSimbolo = (alturaSimbolo * medidas.width) / medidas.height;
  doc.addImage(simbolo, "PNG", MARGEM, y, larguraSimbolo, alturaSimbolo, "cgb", "FAST");
  const inicioTexto = MARGEM + larguraSimbolo + 6;
  fonte(20, TINTA, "bold");
  doc.text(`Checklist de ${tipo}`, inicioTexto, y + 9);
  fonte(9, SUAVE);
  doc.text("PAES, Programa de Acompanhamento de Equipamento de Segurança", inicioTexto, y + 15);
  fonte(13, TINTA, "bold");
  doc.text(formatarData(relatorio.data), LARGURA - MARGEM, y + 8.4, { align: "right" });
  y += alturaSimbolo + 4;
  linha(y, VINHO, 0.9);
  y += 7;

  // Dados da inspeção, em duas colunas; mais de um nome ocupa a largura toda.
  const campo = (rotulo: string, valor: string, x: number, topo: number, largura: number): number => {
    fonte(8, SUAVE);
    doc.text(rotulo, x, topo);
    fonte(10.5, TINTA, "bold");
    const linhas = doc.splitTextToSize(valor || "Não informado", largura) as string[];
    doc.text(linhas, x, topo + 4.8);
    return 4.8 + linhas.length * 4.6 + 2.4;
  };
  const coluna = UTIL / 2;
  const registro = new Date(relatorio.concluidoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  y += Math.max(
    campo("Equipe", relatorio.prefixo, MARGEM, y, coluna - 6),
    campo("Tipo de equipe", relatorio.tipo, MARGEM + coluna, y, coluna),
  );
  y += Math.max(
    campo("Processo", relatorio.processo, MARGEM, y, coluna - 6),
    campo("Registrado em", registro, MARGEM + coluna, y, coluna),
  );
  if (relatorio.nomes.length === 1) {
    y += Math.max(
      campo("Inspetor", relatorio.inspetor, MARGEM, y, coluna - 6),
      campo(relatorio.rotuloNomes, relatorio.nomes[0], MARGEM + coluna, y, coluna),
    );
  } else {
    y += campo("Inspetor", relatorio.inspetor, MARGEM, y, UTIL);
    y += campo(relatorio.rotuloNomes, relatorio.nomes.join(", "), MARGEM, y, UTIL);
  }

  // Resultado, numa linha só.
  y += 1;
  const partes = (["ok", "nao_ok", "faltante", "na"] as const).filter((s) => s !== "na" || contagem.na > 0);
  const larguraParte = UTIL / partes.length;
  partes.forEach((situacao, posicao) => {
    const x = MARGEM + posicao * larguraParte;
    preencher(x, y, larguraParte - (posicao === partes.length - 1 ? 0 : 1.5), 13, SITUACOES[situacao].fundo);
    fonte(16, SITUACOES[situacao].texto, "bold");
    const total = String(contagem[situacao]);
    doc.text(total, x + 5, y + 8.7);
    const recuo = doc.getTextWidth(total);
    fonte(9, SITUACOES[situacao].texto, "bold");
    doc.text(SITUACOES[situacao].rotulo, x + 5 + recuo + 2.5, y + 8.5);
  });
  y += 13;

  // Pendências: primeiro o que falta, depois o que é para trocar, com a foto de cada item.
  if (pendentes.length > 0) {
    const criticos = pendentes.filter((item) => item.prioridade).length;
    titulo(`Itens para providenciar (${pendentes.length})`, 34);
    if (criticos > 0) {
      fonte(9.5, SITUACOES.faltante.texto, "bold");
      doc.text(
        `${criticos} ${criticos === 1 ? "item de prioridade" : "itens de prioridade"}: providenciar com urgência.`,
        MARGEM,
        y + 3,
      );
      y += 6;
    }
    for (const { situacao, titulo: nome, itens } of gruposPendentes(relatorio.itens)) {
      const faixa = (texto: string) => {
        preencher(MARGEM, y, UTIL, 7.5, SITUACOES[situacao].fundo);
        fonte(11, SITUACOES[situacao].texto, "bold");
        doc.text(texto, MARGEM + 3, y + 5.2);
        y += 7.5;
      };
      y += 2;
      // As trocas têm foto e vão em duas colunas, com a foto à esquerda do texto.
      const colunas = situacao === "nao_ok" ? 2 : 1;
      const vao = 6;
      const larguraCelula = (UTIL - vao * (colunas - 1)) / colunas;
      for (let inicio = 0; inicio < itens.length; inicio += colunas) {
        const celulas = [];
        for (const item of itens.slice(inicio, inicio + colunas)) {
          const blob = item.foto ? await lerFoto(item.foto) : null;
          const foto = blob ? await prepararFoto(blob, LADO_FOTO_ITEM) : null;
          // Inteira, sem cortar nem esticar.
          const escala = foto ? Math.min(40 / foto.largura, 48 / foto.altura) : 0;
          const recuo = foto ? foto.largura * escala + 4 : 0;
          fonte(10.5, TINTA, "bold");
          const descricao = doc.splitTextToSize(item.descricao, larguraCelula - recuo) as string[];
          fonte(9, SUAVE);
          const detalhes = [
            ...(item.prioridade ? ["Prioridade"] : []),
            ...(item.exigida > 1
              ? [quantidadePendente(situacao === "nao_ok" ? "troca" : "faltante", item.quantidade, item.exigida)]
              : []),
            ...(item.observacao
              ? (doc.splitTextToSize(`Observação: ${item.observacao}`, larguraCelula - recuo) as string[])
              : []),
          ];
          const alturaTexto = 1 + descricao.length * 4.6 + detalhes.length * 4.2;
          celulas.push({ item, foto, escala, recuo, descricao, detalhes, altura: Math.max(alturaTexto, foto ? foto.altura * escala : 0) });
        }
        const altura = Math.max(...celulas.map((celula) => celula.altura)) + 5;
        // O nome do grupo nunca fica sozinho no pé da página, e se repete quando o grupo passa para a seguinte.
        const primeira = inicio === 0;
        const cabe = y + altura + (primeira ? 7.5 : 0) <= FIM;
        if (!cabe) novaPagina();
        if (primeira) faixa(`${nome} (${itens.length})`);
        else if (!cabe) faixa(`${nome} (continuação)`);
        else linha(y);
        const topo = y + 2.5;
        celulas.forEach(({ item, foto, escala, recuo, descricao, detalhes }, coluna) => {
          const x = MARGEM + coluna * (larguraCelula + vao);
          if (foto) doc.addImage(foto.bytes, "JPEG", x, topo, foto.largura * escala, foto.altura * escala, item.foto, "NONE");
          fonte(10.5, TINTA, "bold");
          doc.text(descricao, x + recuo, topo + 3.6);
          let abaixo = topo + 3.6 + descricao.length * 4.6;
          for (const detalhe of detalhes) {
            const destaque = detalhe === "Prioridade";
            fonte(9, destaque ? SITUACOES.faltante.texto : SUAVE, destaque ? "bold" : "normal");
            doc.text(detalhe, x + recuo, abaixo);
            abaixo += 4.2;
          }
        });
        y = topo + altura - 2.5;
      }
    }
  }

  // Checklist completo.
  const X_ITEM = MARGEM + 10;
  const X_EXIGIDA = MARGEM + UTIL - 42;
  const X_SITUACAO = MARGEM + UTIL - 24;
  const cabecalhoTabela = () => {
    preencher(MARGEM, y, UTIL, 7, TINTA);
    fonte(8.5, [255, 255, 255], "bold");
    doc.text("Nº", MARGEM + 2, y + 4.7);
    doc.text("Item", X_ITEM, y + 4.7);
    doc.text("Exigidos", X_EXIGIDA + 6, y + 4.7, { align: "center" });
    doc.text("Situação", X_SITUACAO + 11, y + 4.7, { align: "center" });
    y += 7;
  };
  titulo(`Checklist completo (${relatorio.itens.length} ${relatorio.itens.length === 1 ? "item" : "itens"})`, 24);
  cabecalhoTabela();
  relatorio.itens.forEach((item, posicao) => {
    fonte(9.5);
    const descricao = doc.splitTextToSize(item.descricao, X_EXIGIDA - X_ITEM - 5) as string[];
    const pendente = item.situacao === "nao_ok" || item.situacao === "faltante";
    const comQuantidade = pendente && item.exigida > 1;
    const altura = Math.max(descricao.length * 4.2 + 3.6, comQuantidade ? 11 : 7.8);
    if (y + altura > FIM) {
      novaPagina();
      cabecalhoTabela();
    }
    if (posicao % 2 === 1) preencher(MARGEM, y, UTIL, altura, FAIXA);
    fonte(8.5, SUAVE);
    doc.text(String(posicao + 1).padStart(2, "0"), MARGEM + 2, y + 5.1);
    fonte(9.5);
    doc.text(descricao, X_ITEM, y + 5.1);
    doc.text(String(item.exigida), X_EXIGIDA + 6, y + 5.1, { align: "center" });
    etiqueta(item.situacao, X_SITUACAO, y + 1.3);
    if (comQuantidade) {
      fonte(7.5, SUAVE);
      doc.text(quantidadePendente(item.situacao === "nao_ok" ? "troca" : "faltante", item.quantidade, item.exigida), X_SITUACAO + 11, y + 9.3, { align: "center" });
    }
    y += altura;
  });
  linha(y);

  // Fotos da inspeção, no maior tamanho que couber.
  const fotos: FotoPronta[] = [];
  for (const id of relatorio.fotos) {
    const blob = await lerFoto(id);
    const foto = blob ? await prepararFoto(blob, LADO_FOTO_INSPECAO) : null;
    if (foto) fotos.push(foto);
  }
  if (fotos.length > 0) {
    const vao = 4;
    const doTitulo = 13;
    const naPagina = distribuirFotos(fotos, UTIL, Math.max(FIM - y - doTitulo, 1), vao);
    const emOutra = distribuirFotos(fotos, UTIL, FIM - MARGEM - doTitulo, vao);
    // Fica na mesma página se as fotos saem com pelo menos 40% da área que teriam numa página só delas.
    const escolhida = naPagina.area >= emOutra.area * 0.4 ? naPagina : emOutra;
    if (escolhida === emOutra) novaPagina();
    titulo("Fotos da inspeção", 0);
    y += 1;
    escolhida.lugares.forEach(({ foto, x, y: topo, largura, altura }, posicao) => {
      doc.addImage(foto.bytes, "JPEG", MARGEM + x, y + topo, largura, altura, `inspecao-${posicao}`, "NONE");
    });
    y += escolhida.altura;
  }

  // Rodapé, já sabendo quantas páginas são.
  const paginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= paginas; pagina++) {
    doc.setPage(pagina);
    linha(ALTURA - 13);
    fonte(8, SUAVE);
    doc.text(`Checklist de ${tipo}, ${relatorio.prefixo}, ${formatarData(relatorio.data)}`, MARGEM, ALTURA - 8.5);
    doc.text(`Página ${pagina} de ${paginas}`, LARGURA - MARGEM, ALTURA - 8.5, { align: "right" });
  }

  doc.setProperties({ title: `Checklist de ${tipo}, ${relatorio.prefixo}`, author: relatorio.inspetor, creator: "PAES" });
  return new File([doc.output("blob")], nomeDoArquivo(relatorio), { type: "application/pdf" });
}
