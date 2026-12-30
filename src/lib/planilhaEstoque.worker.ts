import { lerPlanilhaEstoque, type LeituraEstoque } from "./planilhaEstoque";

// A leitura roda fora da tela: um arquivo de baixas com o histórico inteiro passa de 90 mil linhas.
export type RespostaDaLeitura = { leitura: LeituraEstoque } | { falhou: true };

self.onmessage = (evento: MessageEvent<ArrayBuffer>) => {
  let resposta: RespostaDaLeitura;
  try {
    resposta = { leitura: lerPlanilhaEstoque(new Uint8Array(evento.data)) };
  } catch (falha) {
    console.error(falha);
    resposta = { falhou: true };
  }
  self.postMessage(resposta);
};
