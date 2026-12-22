<script lang="ts">
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { formatarData } from "../format";
  import type { ImportacaoBaixas } from "../tipos";

  interface Props {
    // Chamado depois de gravar, para a tela recarregar as pendências.
    aoAplicar: () => void | Promise<void>;
  }

  let { aoAplicar }: Props = $props();

  let entrada: HTMLInputElement | undefined = $state();
  let janela: HTMLDialogElement | undefined = $state();
  let arquivo = $state<File | null>(null);
  let previa = $state<ImportacaoBaixas | null>(null);
  let lendo = $state(false);
  let aplicando = $state(false);

  const motivos = $derived.by(() => {
    const total = new Map<string, number>();
    for (const linha of previa?.ignoradas ?? []) total.set(linha.motivo, (total.get(linha.motivo) ?? 0) + 1);
    return [...total].sort((a, b) => b[1] - a[1]);
  });

  const mensagem = (falha: unknown) => (falha instanceof Error ? falha.message : "Não foi possível importar a planilha.");

  // Primeiro só a prévia: nada é gravado até confirmar.
  async function escolher(evento: Event) {
    const campo = evento.currentTarget as HTMLInputElement;
    const escolhido = campo.files?.[0];
    campo.value = "";
    if (!escolhido) return;
    lendo = true;
    try {
      previa = await api.importarBaixas(escolhido, false);
      arquivo = escolhido;
      janela?.showModal();
    } catch (falha) {
      mostrarAviso("erro", mensagem(falha));
    } finally {
      lendo = false;
    }
  }

  async function aplicar() {
    if (!arquivo || aplicando) return;
    aplicando = true;
    try {
      const resultado = await api.importarBaixas(arquivo, true);
      mostrarAviso("ok", `${resultado.resolver.length} pendência(s) resolvida(s) pela planilha.`, 7000);
      janela?.close();
      await aoAplicar();
    } catch (falha) {
      mostrarAviso("erro", mensagem(falha));
    } finally {
      aplicando = false;
    }
  }
</script>

<button class="botao-secundario" type="button" onclick={() => entrada?.click()} disabled={lendo}>
  {lendo ? "Lendo..." : "Importar baixas"}
</button>
<input type="file" accept=".xlsx,.xls" hidden bind:this={entrada} onchange={escolher} />

<dialog
  class="janela-baixas"
  bind:this={janela}
  aria-labelledby="titulo-baixas"
  onclose={() => {
    previa = null;
    arquivo = null;
  }}
>
  {#if previa}
    <h3 id="titulo-baixas">Importar baixas</h3>
    <p>
      {previa.linhas} linha(s) na planilha. <strong>{previa.resolver.length} pendência(s) em aberto</strong> serão
      resolvidas; {previa.ignoradas.length} linha(s) ficam de fora.
    </p>

    {#if previa.resolver.length === 0}
      <p class="texto-suave">Nenhuma pendência em aberto casa com esta planilha. Veja os motivos abaixo.</p>
    {:else}
      <div class="tabela-wrap">
        <table class="tabela tabela-responsiva">
          <thead>
            <tr>
              <th>Equipe</th>
              <th>Material</th>
              <th>Situação</th>
              <th class="numerico">Qtd.</th>
              <th>Blitz</th>
              <th>Baixa</th>
            </tr>
          </thead>
          <tbody>
            {#each previa.resolver as item, indice (indice)}
              <tr>
                <td class="titulo-cartao">
                  <strong class="codigo">{item.prefixo}</strong>
                  {#if item.colaborador}<span class="texto-suave">{item.colaborador}</span>{/if}
                </td>
                <td data-rotulo="Material">{item.material}</td>
                <td data-rotulo="Situação">{item.status === "faltante" ? "Faltante" : "Troca"}</td>
                <td data-rotulo="Qtd." class="numerico">{item.quantidade}</td>
                <td data-rotulo="Blitz">{formatarData(item.dataBlitz)}</td>
                <td data-rotulo="Baixa">{formatarData(item.dataBaixa)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

    {#if previa.ignoradas.length > 0}
      <!-- O resumo dos motivos fica sempre à vista; a lista linha a linha abre ao clicar -->
      <p class="titulo-motivos">Por que as linhas ficaram de fora:</p>
      <ul>
        {#each motivos as [motivo, total] (motivo)}
          <li><strong>{total}</strong> {total === 1 ? "linha" : "linhas"}: {motivo}</li>
        {/each}
      </ul>
      <details>
        <summary>Ver as {previa.ignoradas.length} linhas, uma a uma</summary>
        <div class="tabela-wrap">
          <table class="tabela tabela-responsiva">
            <thead>
              <tr>
                <th>Linha</th>
                <th>Equipe ou colaborador</th>
                <th>Material</th>
                <th>Baixa</th>
                <th>Motivo</th>
              </tr>
            </thead>
            <tbody>
              {#each previa.ignoradas as item (item.linha)}
                <tr>
                  <td data-rotulo="Linha">{item.linha}</td>
                  <td class="titulo-cartao">{item.alvo}</td>
                  <td data-rotulo="Material">{item.material}</td>
                  <td data-rotulo="Baixa">{item.dia ? formatarData(item.dia) : "—"}</td>
                  <td data-rotulo="Motivo">{item.motivo}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    {/if}

    <div class="acoes-baixas">
      <button class="botao-secundario" type="button" onclick={() => janela?.close()} disabled={aplicando}>Fechar</button>
      {#if previa.resolver.length > 0}
        <button class="botao" type="button" onclick={aplicar} disabled={aplicando}>
          {aplicando ? "Resolvendo..." : `Resolver ${previa.resolver.length} pendência(s)`}
        </button>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .janela-baixas {
    width: min(1000px, calc(100vw - 24px));
    max-height: 86vh;
    padding: 20px;
    overflow: auto;
    background: var(--superficie);
    color: var(--tinta);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .janela-baixas::backdrop {
    background: rgb(0 0 0 / 0.55);
  }

  .janela-baixas h3 {
    margin: 0 0 8px;
  }

  .titulo-motivos {
    margin-bottom: 4px;
    font-weight: 600;
  }

  /* Sem display: flex, para a setinha que mostra que dá para abrir continuar visível */
  summary {
    padding: 10px 0;
    cursor: pointer;
    font-weight: 600;
    color: var(--primaria-texto);
  }

  .acoes-baixas {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 16px;
  }
</style>
