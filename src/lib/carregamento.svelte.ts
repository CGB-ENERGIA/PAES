// Quantas chamadas à API estão em andamento. A barra no topo da página aparece enquanto houver alguma, para a pessoa
// saber que os dados estão a caminho (carregar um mês, atualizar uma lista, salvar).

import { untrack } from "svelte";

export const rede = $state({ pendentes: 0 });

// As chamadas começam de dentro de efeitos das telas. Sem o untrack, o `+=` (que lê e escreve) faria o efeito da tela
// depender do contador e rodar de novo a cada chamada, sem parar.
export function iniciarChamada(): void {
  untrack(() => {
    rede.pendentes += 1;
  });
}

export function terminarChamada(): void {
  untrack(() => {
    rede.pendentes = Math.max(0, rede.pendentes - 1);
  });
}
