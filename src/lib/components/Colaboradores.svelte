<script lang="ts">
  import type { Colaborador } from "../tipos";
  import { api } from "../api";
  import { formatarData, normalizarTexto, numero } from "../format";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";

  interface Props {
    colaboradores: Colaborador[];
    carregar: () => Promise<void>;
  }

  let { colaboradores, carregar }: Props = $props();

  const LOTE_DE_NOMES = 60;

  let busca = $state("");
  let mostrados = $state(LOTE_DE_NOMES);
  let importando = $state(false);
  let ocupado = $state<number | null>(null);
  let entradaArquivo: HTMLInputElement | undefined = $state();

  const palavras = $derived(normalizarTexto(busca).split(/\s+/).filter(Boolean));
  const combina = (colaborador: Colaborador) => {
    const nome = normalizarTexto(colaborador.nome);
    return palavras.every((palavra) => nome.includes(palavra));
  };
  const pendentes = $derived(colaboradores.filter((c) => c.status === "pendente"));
  const aprovados = $derived(colaboradores.filter((c) => c.status === "aprovado" && combina(c)));

  // O pedido foi feito pelo celular; o dia é o de Brasília (o banco guarda em UTC).
  const diaDoPedido = (momento: string) =>
    formatarData(new Date(momento).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));

  async function executar(id: number, acao: () => Promise<void>, feito: string, erroPadrao: string) {
    ocupado = id;
    try {
      await acao();
      mostrarAviso("ok", feito);
      await carregar();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : erroPadrao);
    } finally {
      ocupado = null;
    }
  }

  const aprovar = (c: Colaborador) =>
    executar(c.id, () => api.aprovarColaborador(c.id), `${c.nome} aprovado. Agora aparece como sugestão no campo.`, "Não foi possível aprovar.");

  function recusar(c: Colaborador) {
    if (!confirm(`Recusar o pedido de cadastro de ${c.nome}? O nome será apagado.`)) return;
    void executar(c.id, () => api.recusarColaborador(c.id), `Pedido de ${c.nome} recusado.`, "Não foi possível recusar.");
  }

  // Importa uma base de nomes (coluna "Nome"). Os nomes entram já aprovados, porque a importação é feita por você.
  async function importarArquivo(evento: Event) {
    const campo = evento.currentTarget as HTMLInputElement;
    const arquivo = campo.files?.[0];
    campo.value = "";
    if (!arquivo) return;
    if (!confirm(`Importar os colaboradores de "${arquivo.name}"? A planilha precisa ter a coluna Nome, e os nomes entram aprovados.`)) return;

    importando = true;
    try {
      const resultado = await api.importarColaboradores(arquivo);
      const importados = `${numero.format(resultado.importados)} ${resultado.importados === 1 ? "nome importado" : "nomes importados"}`;
      const ignorados = resultado.ignorados > 0 ? `, ${numero.format(resultado.ignorados)} ${resultado.ignorados === 1 ? "linha ignorada" : "linhas ignoradas"}` : "";
      mostrarAviso("ok", `${importados}${ignorados}.`);
      await carregar();
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível importar.");
    } finally {
      importando = false;
    }
  }
</script>

<section class="cartao" aria-labelledby="titulo-pedidos">
  <div class="topo">
    <div>
      <h3 id="titulo-pedidos">Pedidos do campo</h3>
      <p>
        {pendentes.length === 0
          ? "Nenhum nome esperando aprovação."
          : "Nomes digitados no app de campo que ainda não estão no cadastro. Aprovados, viram sugestão para todos."}
      </p>
    </div>
  </div>
  {#if pendentes.length > 0}
    <ul class="pedidos">
      {#each pendentes as colaborador (colaborador.id)}
        <li>
          <span><strong>{colaborador.nome}</strong> <span class="suave">pedido em {diaDoPedido(colaborador.criado_em)}</span></span>
          {#if podeEditar()}
            <span class="acoes">
              <button class="botao-secundario" type="button" disabled={ocupado !== null} onclick={() => recusar(colaborador)}>Recusar</button>
              <button class="botao" type="button" disabled={ocupado !== null} onclick={() => aprovar(colaborador)}>Aprovar</button>
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="cartao" aria-labelledby="titulo-aprovados">
  <div class="topo">
    <div>
      <h3 id="titulo-aprovados">Aprovados <span class="conta">{numero.format(aprovados.length)}</span></h3>
      <p>Aparecem como sugestão quando alguém digita um nome no app de campo.</p>
    </div>
    {#if podeEditar()}
      <input bind:this={entradaArquivo} type="file" accept=".xlsx" hidden onchange={importarArquivo} />
      <button class="botao-secundario" type="button" onclick={() => entradaArquivo?.click()} disabled={importando}>
        {importando ? "Importando..." : "Importar nomes"}
      </button>
    {/if}
  </div>
  <div class="busca">
    <input type="search" bind:value={busca} oninput={() => (mostrados = LOTE_DE_NOMES)} placeholder="Buscar nome" aria-label="Buscar colaborador" />
  </div>
  {#if aprovados.length === 0}
    <p class="vazio">{palavras.length > 0 ? `Ninguém com "${busca.trim()}" no cadastro.` : "Nenhum nome aprovado ainda."}</p>
  {:else}
    <ul class="nomes">
      {#each aprovados.slice(0, mostrados) as colaborador (colaborador.id)}
        <li>{colaborador.nome}</li>
      {/each}
    </ul>
    {#if aprovados.length > mostrados}
      <button type="button" class="mais" onclick={() => (mostrados += LOTE_DE_NOMES * 4)}>
        Mostrar mais ({numero.format(aprovados.length - mostrados)} restantes)
      </button>
    {/if}
  {/if}
</section>

<style>
  .cartao {
    min-width: 0;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .topo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 20px;
    padding: 16px 20px;
  }

  h3 {
    font-size: 1.3rem;
  }

  .topo p {
    margin-top: 4px;
    color: var(--tinta-suave);
  }

  .topo button,
  .acoes button {
    min-height: 44px;
  }

  .conta {
    font-size: 0.8em;
    font-variant-numeric: tabular-nums;
    opacity: 0.75;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .pedidos li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    padding: 10px 20px;
    border-top: 1px solid var(--borda);
  }

  .pedidos strong {
    margin-right: 8px;
    font-weight: 600;
  }

  .acoes {
    display: flex;
    gap: 8px;
  }

  .busca {
    padding: 0 20px 14px;
  }

  .busca input {
    width: min(420px, 100%);
    height: 44px;
  }

  .nomes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 0 24px;
    padding: 6px 20px 14px;
    border-top: 1px solid var(--borda);
  }

  .nomes li {
    padding: 8px 0;
    overflow-wrap: anywhere;
  }

  .vazio {
    padding: 20px;
    border-top: 1px solid var(--borda);
    color: var(--tinta-suave);
  }

  .mais {
    width: 100%;
    min-height: 48px;
    background: none;
    border: 0;
    border-top: 1px solid var(--borda);
    color: var(--primaria-texto);
    font-weight: 600;
  }

  .mais:hover {
    background: var(--primaria-suave);
  }

  @media (max-width: 640px) {
    .topo,
    .pedidos li {
      padding-inline: 16px;
    }

    .busca,
    .nomes {
      padding-inline: 16px;
    }
  }
</style>
