import { jsPDF } from "jspdf";
import { jpegReduzido } from "../campo/foto";

// A folha dos PDFs do PAES: símbolo da CGB, cores da marca e as peças que o checklist do campo e os relatórios do painel
// têm em comum. É feita no próprio aparelho. Medidas em mm, A4.

export type Cor = [number, number, number];
export interface Tom {
  texto: Cor;
  fundo: Cor;
}

// As cores do tema claro de src/app.css: papel é sempre claro.
export const TINTA: Cor = [20, 26, 33];
export const SUAVE: Cor = [75, 86, 99];
export const BORDA: Cor = [195, 204, 214];
export const FAIXA: Cor = [243, 246, 249];
export const VINHO: Cor = [159, 24, 60];
export const TONS = {
  ok: { texto: [29, 107, 53], fundo: [220, 241, 226] },
  atencao: { texto: [138, 90, 0], fundo: [253, 240, 210] },
  falta: { texto: [163, 38, 15], fundo: [249, 223, 217] },
  neutro: { texto: SUAVE, fundo: [232, 236, 240] },
} satisfies Record<string, Tom>;

export const LARGURA = 210;
export const ALTURA = 297;
export const MARGEM = 15;
export const UTIL = LARGURA - 2 * MARGEM;
export const FIM = ALTURA - 18;

// Lado maior das fotos no arquivo, em pixels: nítido no papel e leve para mandar pelo WhatsApp. As da inspeção saem maiores.
const LADO_FOTO_ITEM = 900;
const LADO_FOTO_INSPECAO = 1400;

export type LerFoto = () => Promise<Blob | null>;

export interface Detalhe {
  texto: string;
  cor?: Cor;
}

// Item de um grupo: a descrição, as linhas abaixo dela e, se houver, a foto.
export interface ItemDaFolha {
  descricao: string;
  detalhes: Detalhe[];
  foto?: LerFoto;
}

// Tabela dividida em grupos (por equipe ou por material).
export interface LinhaDaTabela {
  nome: string;
  // Linha menor, sob o nome.
  origem: string;
  situacao: { rotulo: string; tom: Tom };
  quando: Detalhe;
  // Linha menor, sob o "quando".
  complemento?: string;
  valor?: string;
}

export interface GrupoDaTabela {
  nome: string;
  // Curto, à direita do nome.
  resumo: string;
  linhas: LinhaDaTabela[];
}

export interface ColunasDaTabela {
  nome: string;
  situacao: string;
  quando: string;
  valor?: string;
}

// Lista compacta: uma linha por registro, sem grupos.
export interface ColunaDaLista {
  titulo: string;
  // Em mm. A soma das colunas é a largura útil da folha.
  largura: number;
  direita?: boolean;
}

// `leve` tira o negrito que a cor traz.
export type CelulaDaLista = string | { texto: string; cor: Cor; leve?: boolean };

interface FotoPronta {
  bytes: Uint8Array;
  largura: number;
  altura: number;
}

async function prepararFoto(ler: LerFoto | undefined, ladoMaximo: number): Promise<FotoPronta | null> {
  let url = "";
  const imagem = new Image();
  try {
    const blob = await ler?.();
    if (!blob) return null;
    url = URL.createObjectURL(blob);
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
    if (url) URL.revokeObjectURL(url);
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
    // Fotos grandes que deixam metade da folha vazia ao lado valem menos.
    const ocupada = Math.max(...lugares.map((lugar) => lugar.x + lugar.largura)) / largura;
    const area = lugares.reduce((soma, lugar) => soma + lugar.largura * lugar.altura, 0) * ocupada;
    if (area > melhor.area) melhor = { lugares, area, altura: y - vao };
  }
  return melhor;
}

// Parte de um nome de arquivo: sem acento, espaço nem símbolo.
export const parteDoNome = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export class Folha {
  readonly doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  // Onde a próxima peça começa.
  y = MARGEM;
  private fotos = 0;

  private constructor() {}

  // Abre com o cabeçalho. O símbolo é o arquivo oficial, sem alteração: a largura segue a proporção dele.
  static async abrir(titulo: string, direita: string): Promise<Folha> {
    const folha = new Folha();
    const { doc } = folha;
    const simbolo = new Uint8Array(await (await fetch("/icons/cgb.png")).arrayBuffer());
    const medidas = doc.getImageProperties(simbolo);
    const altura = 21;
    const largura = (altura * medidas.width) / medidas.height;
    doc.addImage(simbolo, "PNG", MARGEM, folha.y, largura, altura, "cgb", "FAST");
    const x = MARGEM + largura + 6;
    folha.fonte(20, TINTA, "bold");
    doc.text(titulo, x, folha.y + 9);
    folha.fonte(9, SUAVE);
    doc.text("PAES, Programa de Acompanhamento de Equipamento de Segurança", x, folha.y + 15);
    folha.fonte(13, TINTA, "bold");
    doc.text(direita, LARGURA - MARGEM, folha.y + 8.4, { align: "right" });
    folha.y += altura + 4;
    folha.linha(VINHO, 0.9);
    folha.y += 7;
    return folha;
  }

  fonte(tamanho: number, cor: Cor = TINTA, peso: "normal" | "bold" = "normal") {
    this.doc.setFont("helvetica", peso);
    this.doc.setFontSize(tamanho);
    this.doc.setTextColor(...cor);
  }

  // O texto em linhas que cabem na largura, com a fonte em uso.
  quebrar(texto: string, largura: number): string[] {
    return this.doc.splitTextToSize(texto, largura) as string[];
  }

  preencher(x: number, topo: number, largura: number, altura: number, cor: Cor) {
    this.doc.setFillColor(...cor);
    this.doc.rect(x, topo, largura, altura, "F");
  }

  linha(cor: Cor = BORDA, espessura = 0.2, y = this.y) {
    this.doc.setDrawColor(...cor);
    this.doc.setLineWidth(espessura);
    this.doc.line(MARGEM, y, LARGURA - MARGEM, y);
  }

  novaPagina() {
    this.doc.addPage();
    this.y = MARGEM;
  }

  etiqueta(rotulo: string, tom: Tom, x: number, topo: number, largura = 22) {
    this.doc.setFillColor(...tom.fundo);
    this.doc.roundedRect(x, topo, largura, 5.2, 0.8, 0.8, "F");
    this.fonte(7.5, tom.texto, "bold");
    this.doc.text(rotulo, x + largura / 2, topo + 3.6, { align: "center" });
  }

  // `precisa` é a altura do que vem logo abaixo: o título não fica sozinho no pé da página.
  titulo(texto: string, precisa: number) {
    if (this.y + 12 + precisa > FIM) this.novaPagina();
    this.y += 9;
    this.fonte(12.5, TINTA, "bold");
    this.doc.text(texto, MARGEM, this.y);
    this.y += 3;
  }

  // Dados em uma ou duas colunas.
  campos(...pares: [rotulo: string, valor: string][]) {
    const coluna = UTIL / pares.length;
    const alturas = pares.map(([rotulo, valor], posicao) => {
      const x = MARGEM + posicao * coluna;
      this.fonte(8, SUAVE);
      this.doc.text(rotulo, x, this.y);
      this.fonte(10.5, TINTA, "bold");
      const linhas = this.quebrar(valor || "Não informado", coluna - (posicao < pares.length - 1 ? 6 : 0));
      this.doc.text(linhas, x, this.y + 4.8);
      return 4.8 + linhas.length * 4.6 + 2.4;
    });
    this.y += Math.max(...alturas);
  }

  // Os números do documento, numa linha só.
  placar(partes: { total: string; rotulo: string; tom: Tom }[]) {
    const largura = UTIL / partes.length;
    partes.forEach(({ total, rotulo, tom }, posicao) => {
      const x = MARGEM + posicao * largura;
      this.preencher(x, this.y, largura - (posicao === partes.length - 1 ? 0 : 1.5), 13, tom.fundo);
      this.fonte(16, tom.texto, "bold");
      this.doc.text(total, x + 5, this.y + 8.7);
      const recuo = this.doc.getTextWidth(total);
      this.fonte(9, tom.texto, "bold");
      this.doc.text(rotulo, x + 5 + recuo + 2.5, this.y + 8.5);
    });
    this.y += 13;
  }

  faixa(texto: string, tom: Tom) {
    this.preencher(MARGEM, this.y, UTIL, 7.5, tom.fundo);
    this.fonte(11, tom.texto, "bold");
    this.doc.text(texto, MARGEM + 3, this.y + 5.2);
    this.y += 7.5;
  }

  // Um grupo de itens sob uma faixa com o nome. Em duas colunas quando há fotos, que ficam à esquerda do texto.
  async grupo(nome: string, tom: Tom, itens: ItemDaFolha[], colunas: 1 | 2) {
    if (itens.length === 0) return;
    this.y += 2;
    const vao = 6;
    const largura = (UTIL - vao * (colunas - 1)) / colunas;
    for (let inicio = 0; inicio < itens.length; inicio += colunas) {
      const celulas = [];
      for (const item of itens.slice(inicio, inicio + colunas)) {
        const foto = await prepararFoto(item.foto, LADO_FOTO_ITEM);
        // Inteira, sem cortar nem esticar.
        const escala = foto ? Math.min(40 / foto.largura, 48 / foto.altura) : 0;
        const recuo = foto ? foto.largura * escala + 4 : 0;
        this.fonte(10.5, TINTA, "bold");
        const descricao = this.quebrar(item.descricao, largura - recuo);
        const detalhes = item.detalhes.flatMap(({ texto, cor }) => {
          this.fonte(9, cor ?? SUAVE, cor ? "bold" : "normal");
          return this.quebrar(texto, largura - recuo).map((linha) => ({ linha, cor }));
        });
        const alturaTexto = 1 + descricao.length * 4.6 + detalhes.length * 4.2;
        celulas.push({ foto, escala, recuo, descricao, detalhes, altura: Math.max(alturaTexto, foto ? foto.altura * escala : 0) });
      }
      const altura = Math.max(...celulas.map((celula) => celula.altura)) + 5;
      // O nome do grupo nunca fica sozinho no pé da página, e se repete quando o grupo passa para a seguinte.
      const primeira = inicio === 0;
      const cabe = this.y + altura + (primeira ? 7.5 : 0) <= FIM;
      if (!cabe) this.novaPagina();
      if (primeira) this.faixa(`${nome} (${itens.length})`, tom);
      else if (!cabe) this.faixa(`${nome} (continuação)`, tom);
      else this.linha();
      const topo = this.y + 2.5;
      celulas.forEach(({ foto, escala, recuo, descricao, detalhes }, coluna) => {
        const x = MARGEM + coluna * (largura + vao);
        if (foto) this.imagem(foto, x, topo, foto.largura * escala, foto.altura * escala);
        this.fonte(10.5, TINTA, "bold");
        this.doc.text(descricao, x + recuo, topo + 3.6);
        let abaixo = topo + 3.6 + descricao.length * 4.6;
        for (const { linha, cor } of detalhes) {
          this.fonte(9, cor ?? SUAVE, cor ? "bold" : "normal");
          this.doc.text(linha, x + recuo, abaixo);
          abaixo += 4.2;
        }
      });
      this.y = topo + altura - 2.5;
    }
  }

  // Tabela sob uma faixa com o nome. A faixa e o grupo se repetem no alto da página quando continuam na seguinte.
  tabela(nome: string, tom: Tom, colunas: ColunasDaTabela, grupos: GrupoDaTabela[]) {
    const total = grupos.reduce((soma, grupo) => soma + grupo.linhas.length, 0);
    if (total === 0) return;
    const { doc } = this;
    const recuo = MARGEM + 3;
    const direita = MARGEM + UTIL - 3;
    const xSituacao = MARGEM + 92;
    const xQuando = MARGEM + 124;
    const larguraNome = xSituacao - MARGEM - 7;
    // O valor fica na linha de cima: o complemento, na de baixo, tem a largura toda.
    const larguraQuando = direita + 1 - xQuando;
    const alturaGrupo = 6.8;

    const cabecalho = (continua: boolean) => {
      this.faixa(continua ? `${nome} (continuação)` : `${nome} (${total})`, tom);
      this.fonte(8, SUAVE);
      doc.text(colunas.nome, recuo, this.y + 4.6);
      doc.text(colunas.situacao, xSituacao, this.y + 4.6);
      doc.text(colunas.quando, xQuando, this.y + 4.6);
      if (colunas.valor) doc.text(colunas.valor, direita, this.y + 4.6, { align: "right" });
      this.y += 6.5;
    };

    this.y += 6;
    if (this.y + 40 > FIM) this.novaPagina();
    cabecalho(false);
    for (const grupo of grupos) {
      this.fonte(10, TINTA, "bold");
      const titulo = this.quebrar(grupo.nome, UTIL - 60);
      const alturaDoTitulo = alturaGrupo + (titulo.length - 1) * 4.4;
      const abrirGrupo = (continua: boolean) => {
        this.preencher(MARGEM, this.y, UTIL, alturaDoTitulo, FAIXA);
        this.fonte(10, TINTA, "bold");
        doc.text(titulo, recuo, this.y + 4.8);
        this.fonte(8.5, SUAVE);
        doc.text(continua ? "continuação" : grupo.resumo, direita, this.y + 4.7, { align: "right" });
        this.y += alturaDoTitulo;
      };
      grupo.linhas.forEach((item, posicao) => {
        this.fonte(9.5);
        const linhasNome = this.quebrar(item.nome, larguraNome);
        this.fonte(8);
        const origem = this.quebrar(item.origem, larguraNome);
        const complemento = item.complemento ? this.quebrar(item.complemento, larguraQuando) : [];
        const altura = Math.max(linhasNome.length * 4.2 + origem.length * 3.6, 4.2 + complemento.length * 3.6) + 4;
        if (this.y + altura + (posicao === 0 ? alturaDoTitulo : 0) > FIM) {
          this.novaPagina();
          cabecalho(true);
          abrirGrupo(posicao > 0);
        } else if (posicao === 0) abrirGrupo(false);
        else this.linha();
        const topo = this.y + 4.8;
        this.fonte(9.5);
        doc.text(linhasNome, recuo, topo);
        this.fonte(8, SUAVE);
        doc.text(origem, recuo, topo + linhasNome.length * 4.2 - 0.2);
        this.etiqueta(item.situacao.rotulo, item.situacao.tom, xSituacao, this.y + 1.4, 27);
        this.fonte(9.5, item.quando.cor ?? TINTA, item.quando.cor ? "bold" : "normal");
        doc.text(item.quando.texto, xQuando, topo);
        this.fonte(8, SUAVE);
        if (complemento.length > 0) doc.text(complemento, xQuando, topo + 4);
        if (item.valor) {
          this.fonte(9.5);
          doc.text(item.valor, direita, topo, { align: "right" });
        }
        this.y += altura;
      });
    }
    this.linha();
  }

  // Lista sob uma faixa com o nome, que se repete no alto da página quando continua na seguinte.
  lista(nome: string, tom: Tom, colunas: ColunaDaLista[], linhas: CelulaDaLista[][], conta = String(linhas.length)) {
    if (linhas.length === 0) return;
    const { doc } = this;
    const inicios = colunas.map((_, i) => MARGEM + colunas.slice(0, i).reduce((soma, coluna) => soma + coluna.largura, 0));
    const escrever = (texto: string | string[], i: number, y: number) =>
      colunas[i].direita
        ? doc.text(texto, inicios[i] + colunas[i].largura - 3, y, { align: "right" })
        : doc.text(texto, inicios[i] + 3, y);
    const cabecalho = (continua: boolean) => {
      this.faixa(continua ? `${nome} (continuação)` : `${nome} (${conta})`, tom);
      this.fonte(8, SUAVE);
      colunas.forEach((coluna, i) => escrever(coluna.titulo, i, this.y + 4.6));
      this.y += 6.5;
    };
    this.y += 6;
    if (this.y + 34 > FIM) this.novaPagina();
    cabecalho(false);
    linhas.forEach((linha, posicao) => {
      const celulas = linha.map((celula, i) => {
        const { texto, cor, leve } = typeof celula === "string" ? { texto: celula, cor: undefined, leve: false } : celula;
        const forte = !leve && (cor !== undefined || i === 0);
        this.fonte(9, cor ?? TINTA, forte ? "bold" : "normal");
        return { linhas: this.quebrar(texto, colunas[i].largura - 5), cor: cor ?? TINTA, forte };
      });
      const altura = Math.max(...celulas.map((celula) => celula.linhas.length)) * 4 + 2.6;
      if (this.y + altura > FIM) {
        this.novaPagina();
        cabecalho(true);
      }
      if (posicao % 2 === 0) this.preencher(MARGEM, this.y, UTIL, altura, FAIXA);
      celulas.forEach((celula, i) => {
        this.fonte(9, celula.cor, celula.forte ? "bold" : "normal");
        escrever(celula.linhas, i, this.y + 4.5);
      });
      this.y += altura;
    });
    this.linha();
  }

  // Uma parte do total, em barra, com o nome à esquerda e a conta à direita.
  barra(rotulo: string, parte: number, total: number, cor: Cor) {
    const xBarra = MARGEM + 46;
    const largura = UTIL - 46 - 44;
    const fracao = total > 0 ? Math.min(1, parte / total) : 0;
    if (this.y + 7.4 > FIM) this.novaPagina();
    this.fonte(10, TINTA, "bold");
    this.doc.text(rotulo, MARGEM, this.y + 4.4);
    this.preencher(xBarra, this.y + 1.2, largura, 4, TONS.neutro.fundo);
    if (fracao > 0) this.preencher(xBarra, this.y + 1.2, largura * fracao, 4, cor);
    this.fonte(9.5);
    this.doc.text(`${parte} de ${total}  (${Math.round(fracao * 100)}%)`, MARGEM + UTIL, this.y + 4.4, { align: "right" });
    this.y += 7.4;
  }

  // Uma frase solta, em tom discreto ou em destaque.
  frase(texto: string, cor?: Cor) {
    this.fonte(9.5, cor ?? SUAVE, cor ? "bold" : "normal");
    const linhas = this.quebrar(texto, UTIL);
    if (this.y + linhas.length * 4.6 + 2 > FIM) this.novaPagina();
    this.fonte(9.5, cor ?? SUAVE, cor ? "bold" : "normal");
    this.doc.text(linhas, MARGEM, this.y + 3);
    this.y += linhas.length * 4.6 + 1.4;
  }

  private imagem(foto: FotoPronta, x: number, y: number, largura: number, altura: number) {
    this.doc.addImage(foto.bytes, "JPEG", x, y, largura, altura, `foto-${this.fotos++}`, "NONE");
  }

  // Fotos da inspeção, no maior tamanho que couber.
  async fotosDaInspecao(leituras: LerFoto[]) {
    const fotos: FotoPronta[] = [];
    for (const ler of leituras) {
      const foto = await prepararFoto(ler, LADO_FOTO_INSPECAO);
      if (foto) fotos.push(foto);
    }
    if (fotos.length === 0) return;
    const vao = 4;
    const doTitulo = 13;
    const naPagina = distribuirFotos(fotos, UTIL, Math.max(FIM - this.y - doTitulo, 1), vao);
    const emOutra = distribuirFotos(fotos, UTIL, FIM - MARGEM - doTitulo, vao);
    // Fica na mesma página se as fotos saem com pelo menos 40% da área que teriam numa página só delas.
    const escolhida = naPagina.area >= emOutra.area * 0.4 ? naPagina : emOutra;
    if (escolhida === emOutra) this.novaPagina();
    this.titulo("Fotos da inspeção", 0);
    this.y += 1;
    for (const { foto, x, y, largura, altura } of escolhida.lugares) this.imagem(foto, MARGEM + x, this.y + y, largura, altura);
    this.y += escolhida.altura;
  }

  // Rodapé, já sabendo quantas páginas são, e o arquivo pronto.
  fechar(rodape: string, arquivo: string, autor?: string): File {
    const paginas = this.doc.getNumberOfPages();
    for (let pagina = 1; pagina <= paginas; pagina++) {
      this.doc.setPage(pagina);
      this.linha(BORDA, 0.2, ALTURA - 13);
      this.fonte(8, SUAVE);
      this.doc.text(rodape, MARGEM, ALTURA - 8.5);
      this.doc.text(`Página ${pagina} de ${paginas}`, LARGURA - MARGEM, ALTURA - 8.5, { align: "right" });
    }
    this.doc.setProperties({ title: rodape, creator: "PAES", ...(autor ? { author: autor } : {}) });
    return new File([this.doc.output("blob")], arquivo, { type: "application/pdf" });
  }
}
