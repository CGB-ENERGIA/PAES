import { api } from "./api";
import { mostrarAviso } from "./avisos.svelte";
import type { DadosEstoque } from "./estoque";

// O estoque carregado, dividido entre as páginas Estoque e Compras.
class Estoque {
  dados = $state.raw<DadosEstoque | null>(null);
  erro = $state<string | null>(null);

  async carregar() {
    try {
      this.dados = await api.estoque();
      this.erro = null;
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : "Não foi possível carregar o estoque.";
      // Com a lista já na tela, a falha vira só um aviso.
      if (this.dados) mostrarAviso("erro", mensagem);
      else this.erro = mensagem;
    }
  }

  limpar() {
    this.dados = null;
    this.erro = null;
  }
}

export const estoque = new Estoque();
