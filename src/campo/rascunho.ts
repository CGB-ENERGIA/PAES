import type { EquipeCampo } from "./api";

// Rascunho da blitz em andamento. Em celular com pouca memória o Android fecha o navegador por trás (ao abrir a câmera ou
// trocar de aplicativo) e a página volta do zero. Com o rascunho, ela continua de onde parou.
//
// As respostas ficam no localStorage, que grava na hora: o celular não avisa antes de fechar. As fotos, que não cabem
// lá, ficam num banco do navegador, cada uma guardada assim que é tirada.

export interface EscolhaGuardada {
  situacao: "ok" | "nao_ok" | "faltante" | "na";
  quantidade: number;
  observacao: string;
}

export interface Rascunho {
  salvoEm: number;
  modo: "epi" | "epc" | null;
  data: string;
  prefixo: string;
  // A equipe como estava no cadastro, para o checklist aparecer antes de a lista de equipes chegar.
  equipe: EquipeCampo | null;
  tipoEscolhido: string;
  processoEscolhido: string;
  colaboradores: string[];
  pessoa: string;
  encarregado: string;
  escolhas: Record<number, EscolhaGuardada>;
  // Identificadores das fotos: as da inspeção e a de cada item em Troca.
  fotos: string[];
  fotosTroca: Record<number, string>;
  // Envio que pode ter ficado pela metade: a mesma blitz é reenviada com o mesmo código, para não duplicar.
  envio: { idCliente: string; conteudo: string } | null;
  rolagem: number;
}

const CHAVE = "paes:rascunho";
// Depois disso, uma blitz parada não é mais "de onde você parou".
const VALIDADE_MS = 24 * 60 * 60 * 1000;

export function lerRascunho(): Rascunho | null {
  try {
    const rascunho = JSON.parse(localStorage.getItem(CHAVE) ?? "null") as Rascunho | null;
    if (!rascunho || typeof rascunho !== "object" || !Array.isArray(rascunho.fotos)) return null;
    return Date.now() - rascunho.salvoEm < VALIDADE_MS ? rascunho : null;
  } catch {
    return null;
  }
}

export function guardarRascunho(rascunho: Rascunho) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(rascunho));
  } catch {
    // Sem armazenamento: o app funciona, só não recupera se o celular fechar a página.
  }
}

export function apagarRascunho() {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    // Nada guardado.
  }
}

// ---------- Fotos ----------

const NOME_BANCO = "paes-rascunho";
const NOME_LOJA = "fotos";

async function operar<T>(modo: IDBTransactionMode, operacao: (loja: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const banco = await new Promise<IDBDatabase>((resolver, rejeitar) => {
    const pedido = indexedDB.open(NOME_BANCO, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(NOME_LOJA);
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rejeitar(pedido.error);
  });
  try {
    return await new Promise((resolver, rejeitar) => {
      const transacao = banco.transaction(NOME_LOJA, modo);
      const pedido = operacao(transacao.objectStore(NOME_LOJA));
      // Só vale depois de a transação terminar: antes disso a gravação ainda pode se perder.
      transacao.oncomplete = () => resolver(pedido.result);
      transacao.onabort = () => rejeitar(transacao.error);
      transacao.onerror = () => rejeitar(transacao.error);
    });
  } finally {
    banco.close();
  }
}

export const fotosDoRascunho = {
  async guardar(id: string, blob: Blob): Promise<void> {
    try {
      await operar("readwrite", (loja) => loja.put(blob, id));
    } catch {
      // Sem espaço ou sem o banco: a foto continua valendo enquanto a página estiver aberta.
    }
  },
  async ler(id: string): Promise<Blob | null> {
    try {
      return (await operar<Blob | undefined>("readonly", (loja) => loja.get(id))) ?? null;
    } catch {
      return null;
    }
  },
  async apagar(id: string): Promise<void> {
    await operar("readwrite", (loja) => loja.delete(id)).catch(() => {});
  },
  // Sobras de uma blitz já enviada ou de um rascunho vencido.
  async manterSo(ids: string[]): Promise<void> {
    try {
      const guardadas = await operar<IDBValidKey[]>("readonly", (loja) => loja.getAllKeys());
      for (const id of guardadas) if (!ids.includes(String(id))) await this.apagar(String(id));
    } catch {
      // Nada a limpar.
    }
  },
};
