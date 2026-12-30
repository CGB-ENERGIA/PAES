<script lang="ts">
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { BASES, emEstoque, mesCompleto, mesCurto, NOME_DO_TIPO, nomeDaBase, type DadosEstoque } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { formatarData, numero } from "../format";
  import type { LeituraEstoque } from "../planilhaEstoque";
  import type { RespostaDaLeitura } from "../planilhaEstoque.worker";
  import Gaveta from "./Gaveta.svelte";

  interface Props {
    dados: DadosEstoque;
    // Abre a ficha de um material que tem saldo no GPM e ainda não está na lista.
    acompanhar: (codigo: number) => void;
    fechar: () => void;
  }

  let { dados, acompanhar, fechar }: Props = $props();

  const plural = (n: number, um: string, varios: string) => `${numero.format(n)} ${n === 1 ? um : varios}`;

  let entrada: HTMLInputElement | undefined = $state();
  let nomeArquivo = $state("");
  let leitura = $state.raw<LeituraEstoque | null>(null);
  let escolhidos = $state<Record<string, boolean>>({});
  let etapa = $state<"parado" | "lendo" | "gravando">("parado");
  let erro = $state<string | null>(null);
  let arrastando = $state(false);

  const existentes = $derived(new Map(dados.meses.map((mes) => [mes.mes, mes])));
  // Um arquivo com menos baixas do que já existe apagaria parte do mês.
  const perde = (mes: { mes: string; linhas: number }) => mes.linhas < (existentes.get(mes.mes)?.linhas ?? 0);
  // Um mês novo com menos da metade das baixas de um mês comum deve ter vindo pela metade, e puxaria a média para baixo.
  const comum = $derived([...dados.meses].map((mes) => mes.linhas).sort((x, y) => x - y)[Math.floor(dados.meses.length / 2)] ?? 0);
  const fraco = (mes: { mes: string; linhas: number }) => !existentes.has(mes.mes) && mes.linhas < comum / 2;
  const mesesEscolhidos = $derived((leitura?.consumo ?? []).filter((mes) => escolhidos[mes.mes]));

  const saldo = $derived.by(() => {
    const novo = leitura?.saldo;
    if (!novo) return null;
    const soma = (valores: (number | undefined)[]) => valores.reduce<number>((total, valor) => total + (valor ?? 0), 0);
    const tinha = new Set(dados.itens.flatMap((item) => BASES.filter((base) => (item.saldos[base] ?? 0) > 0)));
    const tem = new Set(novo.itens.flatMap((item) => BASES.filter((base) => item.saldos[base] !== undefined)));
    const naLista = new Map(novo.itens.map((item) => [item.codigo, item]));
    return {
      materiais: novo.itens.length,
      referencia: novo.referencia,
      antes: soma(dados.itens.map(emEstoque)),
      depois: soma(dados.itens.map((item) => soma(Object.values(naLista.get(item.codigo)?.saldos ?? {})))),
      // Base que tinha estoque e não veio no arquivo: ficaria zerada.
      semBase: BASES.filter((base) => tinha.has(base) && !tem.has(base)),
    };
  });

  function ler(arquivo: File): Promise<RespostaDaLeitura> {
    return new Promise((resolver, recusar) => {
      const trabalho = new Worker(new URL("../planilhaEstoque.worker.ts", import.meta.url), { type: "module" });
      trabalho.onmessage = (evento: MessageEvent<RespostaDaLeitura>) => {
        trabalho.terminate();
        resolver(evento.data);
      };
      trabalho.onerror = (evento) => {
        trabalho.terminate();
        recusar(new Error(evento.message));
      };
      arquivo.arrayBuffer().then((bytes) => trabalho.postMessage(bytes, [bytes]), recusar);
    });
  }

  async function escolher(arquivo: File | undefined) {
    if (!arquivo || etapa !== "parado") return;
    erro = null;
    leitura = null;
    etapa = "lendo";
    try {
      const resposta = await ler(arquivo);
      if ("falhou" in resposta) erro = "Não foi possível abrir o arquivo. Use o relatório do GPM em .xlsx, .xls ou .csv.";
      else if (!resposta.leitura.saldo && !resposta.leitura.consumo) {
        erro =
          "Não reconheci este arquivo. O de saldo precisa das colunas BASE, CODIGO, MATERIAL e QTD DISPONIVEL; o de baixas, de estoque_origem, data_baixa, cod_mater e Qtd.";
      } else {
        nomeArquivo = arquivo.name;
        leitura = resposta.leitura;
        escolhidos = Object.fromEntries((resposta.leitura.consumo ?? []).map((mes) => [mes.mes, !perde(mes)]));
      }
    } catch (falha) {
      console.error(falha);
      erro = "Não foi possível ler o arquivo. Atualize a página e tente de novo.";
    } finally {
      etapa = "parado";
    }
  }

  async function gravar() {
    if (!leitura || etapa !== "parado") return;
    erro = null;
    etapa = "gravando";
    try {
      if (leitura.saldo) estoque.dados = await api.importarSaldoEstoque({ arquivo: nomeArquivo, ...leitura.saldo });
      if (mesesEscolhidos.length > 0) estoque.dados = await api.importarConsumoEstoque(mesesEscolhidos);
      mostrarAviso("ok", "Estoque atualizado.");
      fechar();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível gravar.";
    } finally {
      etapa = "parado";
    }
  }
</script>

{#snippet botoes()}
  {#if erro}<p role="alert">{erro}</p>{/if}
  {#if leitura}
    <button type="button" class="botao-secundario" disabled={etapa !== "parado"} onclick={() => entrada?.click()}>Trocar arquivo</button>
    <button type="submit" class="botao" disabled={etapa !== "parado" || (!leitura.saldo && mesesEscolhidos.length === 0)}>
      {etapa === "gravando" ? "Gravando..." : "Atualizar o estoque"}
    </button>
  {:else}
    <button type="button" class="botao-secundario" onclick={fechar}>Fechar</button>
  {/if}
{/snippet}

<Gaveta titulo="Atualizar dados" rodape={botoes} ocupado={etapa === "gravando"} enviar={gravar} {fechar}>
  <input
    type="file"
    accept=".xlsx,.xls,.csv"
    hidden
    bind:this={entrada}
    onchange={(evento) => {
      const campo = evento.currentTarget;
      void escolher(campo.files?.[0]);
      campo.value = "";
    }}
  />

  {#if !leitura}
    <button
      type="button"
      class="soltar"
      class:arrastando
      disabled={etapa !== "parado"}
      onclick={() => entrada?.click()}
      ondragover={(evento) => {
        evento.preventDefault();
        arrastando = true;
      }}
      ondragleave={() => (arrastando = false)}
      ondrop={(evento) => {
        evento.preventDefault();
        arrastando = false;
        void escolher(evento.dataTransfer?.files[0]);
      }}
    >
      <strong>{etapa === "lendo" ? "Lendo o arquivo..." : "Escolher o relatório do GPM"}</strong>
      <span>{etapa === "lendo" ? "Um arquivo grande pode levar alguns segundos." : "Ou solte o arquivo aqui. Antes de gravar, você confere o que muda."}</span>
    </button>

    <section>
      <h4>O que o estoque usa</h4>
      <dl>
        <div>
          <dt>Saldo por base</dt>
          <dd>
            {#if dados.saldo}{dados.saldo.referencia ? `De ${formatarData(dados.saldo.referencia)}` : `Importado em ${formatarData(dados.saldo.importadoEm.slice(0, 10))}`}{dados.saldo.importadoPor ? `, por ${dados.saldo.importadoPor}` : ""}{:else}Ainda não importado{/if}
          </dd>
        </div>
        <div>
          <dt>Baixas, para o consumo médio</dt>
          <dd>
            {#if dados.meses.length > 0}{plural(dados.meses.length, "mês", "meses")}, de {mesCurto(dados.meses[0].mes)} a {mesCurto(dados.meses[dados.meses.length - 1].mes)}{:else}Ainda não importadas{/if}
          </dd>
        </div>
      </dl>
      <p class="suave">São os dois relatórios que iam para a planilha. O arquivo é reconhecido pelas colunas e pode ser um de cada vez.</p>
    </section>

    {#if dados.foraDaLista.length > 0}
      <section>
        <h4>No GPM, mas fora da lista</h4>
        <p class="suave">Têm saldo e ninguém está acompanhando o mínimo.</p>
        <ul>
          {#each dados.foraDaLista as fora (fora.codigo)}
            <li>
              <span>{fora.descricao}<span class="suave"><span class="codigo">{fora.codigo}</span> · {NOME_DO_TIPO[fora.tipo]} · {plural(fora.quantidade, "unidade", "unidades")}</span></span>
              <button type="button" class="botao-secundario" aria-label={`Acompanhar ${fora.descricao}`} onclick={() => acompanhar(fora.codigo)}>Acompanhar</button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {:else}
    <p class="arquivo"><strong>{nomeArquivo}</strong></p>

    {#if saldo}
      <section>
        <h4>Saldo {saldo.referencia ? `de ${formatarData(saldo.referencia)}` : "atual"}</h4>
        <p>
          {plural(saldo.materiais, "material", "materiais")} no arquivo. Os da lista passam de {numero.format(saldo.antes)} para
          <strong>{plural(saldo.depois, "unidade", "unidades")}</strong>.
        </p>
        {#if saldo.semBase.length > 0}
          <p class="atencao">
            O arquivo não traz {saldo.semBase.map(nomeDaBase).join(", ")}, que {saldo.semBase.length === 1 ? "tinha" : "tinham"} estoque. Se gravar assim, {saldo.semBase.length === 1 ? "essa base fica zerada" : "essas bases ficam zeradas"}.
          </p>
        {/if}
      </section>
    {/if}

    {#if leitura.consumo}
      <section>
        <h4>Baixas</h4>
        <p class="suave">Cada mês marcado substitui o que havia dele.</p>
        <ul>
          {#each leitura.consumo as mes (mes.mes)}
            {@const havia = existentes.get(mes.mes)?.linhas ?? 0}
            <li>
              <label>
                <input type="checkbox" bind:checked={escolhidos[mes.mes]} />
                <span>
                  <strong>{mesCurto(mes.mes)}</strong>
                  <span class="suave">
                    {plural(mes.linhas, "baixa", "baixas")}{havia > 0 ? (havia === mes.linhas ? ", igual ao que já existe" : `, no lugar de ${numero.format(havia)}`) : ", mês novo"}{mesCompleto(mes.mes, mes.ate) ? "" : `. Só vai até ${formatarData(mes.ate)}: fica fora da média`}
                  </span>
                  {#if perde(mes)}<span class="atencao">Tem menos baixas do que já existe. Marque só se este arquivo for o certo.</span>{:else if fraco(mes)}<span class="atencao">Um mês comum tem perto de {numero.format(comum)}. Confira se o relatório traz todas as bases e o mês inteiro.</span>{/if}
                </span>
              </label>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if leitura.ignoradas > 0}
      <p class="suave">{plural(leitura.ignoradas, "linha ficou", "linhas ficaram")} de fora por não ter código, base, data ou quantidade.</p>
    {/if}
  {/if}
</Gaveta>

<style>
  p,
  ul,
  dl,
  dd {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  h4 {
    margin: 0 0 6px;
    font-size: 1.1rem;
  }

  .suave {
    color: var(--tinta-suave);
  }

  .soltar {
    display: grid;
    gap: 6px;
    padding: 34px 20px;
    background: var(--superficie);
    border: 2px dashed var(--borda-forte);
    border-radius: var(--raio);
    text-align: center;
    transition: background-color 160ms ease, border-color 160ms ease;
  }

  .soltar strong {
    font-family: var(--fonte-titulo);
    font-size: 1.25rem;
  }

  .soltar span {
    color: var(--tinta-suave);
  }

  .soltar:hover:not(:disabled),
  .arrastando {
    background: var(--primaria-suave);
    border-color: var(--primaria-texto);
  }

  dl {
    display: grid;
    gap: 12px;
    margin: 4px 0 12px;
  }

  dt {
    color: var(--tinta-suave);
    font-size: 0.92rem;
  }

  dd {
    font-weight: 600;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 0;
  }

  li + li {
    border-top: 1px solid var(--borda);
  }

  li > span {
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  li span .suave,
  li .atencao {
    display: block;
    font-weight: 400;
    font-size: 0.9rem;
  }

  li button {
    flex: none;
  }

  label {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    width: 100%;
    cursor: pointer;
  }

  label input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 2px 0 0;
    accent-color: var(--primaria);
  }

  .arquivo {
    overflow-wrap: anywhere;
  }

  .atencao {
    color: var(--atencao-texto);
  }

  p.atencao {
    margin-top: 10px;
    padding: 12px 14px;
    background: var(--atencao-suave);
    border-radius: var(--raio);
  }
</style>
