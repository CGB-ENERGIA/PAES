import { FOTO_TAMANHO_MAXIMO } from "../lib/compartilhado";

// Antes de guardar ou enviar, a foto vira um JPEG menor: o lado maior fica em até 1600 px e a qualidade cai até o arquivo
// caber no limite do servidor.
const LADO_MAXIMO = 1600;
const QUALIDADES = [0.8, 0.65, 0.5, 0.35];

function paraJpeg(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise((resolver) => canvas.toBlob(resolver, "image/jpeg", qualidade));
}

// Redesenha a imagem (uma foto ou o quadro atual da câmera) já no tamanho final.
export async function jpegReduzido(origem: CanvasImageSource, largura: number, altura: number, ladoMaximo = LADO_MAXIMO): Promise<Blob> {
  const escala = Math.min(1, ladoMaximo / Math.max(largura, altura));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(largura * escala));
  canvas.height = Math.max(1, Math.round(altura * escala));
  try {
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Não foi possível preparar a foto.");
    contexto.drawImage(origem, 0, 0, canvas.width, canvas.height);
    for (const qualidade of QUALIDADES) {
      const blob = await paraJpeg(canvas, qualidade);
      if (blob && blob.size <= FOTO_TAMANHO_MAXIMO) return blob;
    }
    throw new Error("A foto ficou grande demais. Tire outra.");
  } finally {
    // Devolve a memória do desenho na hora, sem esperar o navegador.
    canvas.width = 0;
    canvas.height = 0;
  }
}

// Foto vinda da câmera do celular. Uma de 50 megapixels ocupa uns 200 MB aberta por inteiro, então ela não é decodificada
// antes: o navegador a abre só ao desenhar, e pode fazer isso já perto do tamanho final. A rotação gravada pela câmera é
// aplicada por ele.
export async function reduzirFoto(arquivo: File): Promise<Blob> {
  if (!arquivo.type.startsWith("image/")) throw new Error("O arquivo escolhido não é uma imagem.");
  const url = URL.createObjectURL(arquivo);
  const imagem = new Image();
  try {
    await new Promise<void>((resolver, rejeitar) => {
      imagem.onload = () => resolver();
      imagem.onerror = () => rejeitar(new Error("Não foi possível ler esta foto. Tire outra."));
      imagem.src = url;
    });
    return await jpegReduzido(imagem, imagem.naturalWidth, imagem.naturalHeight);
  } finally {
    imagem.src = "";
    URL.revokeObjectURL(url);
  }
}
