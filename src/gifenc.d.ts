// Tipos do gifenc (o pacote não traz os seus). Só o que o app usa.
declare module "gifenc" {
  export type Paleta = number[][];

  export interface OpcoesQuadro {
    palette?: Paleta;
    delay?: number;
    repeat?: number;
  }

  export interface CodificadorGif {
    writeFrame(indice: Uint8Array, largura: number, altura: number, opcoes?: OpcoesQuadro): void;
    finish(): void;
    bytes(): Uint8Array;
  }

  export function GIFEncoder(): CodificadorGif;
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maximoDeCores: number): Paleta;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, paleta: Paleta): Uint8Array;
}
