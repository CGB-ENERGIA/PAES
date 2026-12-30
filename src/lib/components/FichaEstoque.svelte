<script lang="ts">
  import { untrack } from "svelte";
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import {
    aComprar,
    BASES,
    comUmaCasa,
    disponivel,
    duracao,
    emEstoque,
    mediaDaBase,
    mediaMensal,
    mesesDaMedia,
    minimoCalculado,
    NOME_DO_TIPO,
    nomeDaBase,
    textoDaDuracao,
    textoDaMedia,
    TIPOS_ESTOQUE,
    type DadosEstoque,
    type ItemEstoque,
    type TipoEstoque,
  } from "../estoque";
  import { estoque } from "../estoque.svelte";
  import { moeda, numero } from "../format";
  import ConsumoMensal from "./ConsumoMensal.svelte";
  import Gaveta from "./Gaveta.svelte";
  import NivelEstoque from "./NivelEstoque.svelte";

  interface Props {
    // Nulo = material novo na lista.
    item: ItemEstoque | null;
    // Um código que já tem saldo no GPM: a descrição e o tipo vêm de lá.
    codigoInicial?: number | null;
    dados: DadosEstoque;
    fechar: () => void;
  }

  let { item, codigoInicial = null, dados, fechar }: Props = $props();

  // A ficha é montada de novo a cada material, então o formulário parte dos valores de quando ela abriu.
  const inicial = untrack(() => {
    const doGpm = dados.foraDaLista.find((fora) => fora.codigo === codigoInicial);
    return {
      codigo: (item?.codigo ?? codigoInicial) as number | null,
      descricao: item?.descricao.trim() ?? doGpm?.descricao ?? "",
      totvs: item?.totvs ?? "",
      tipo: (item?.tipo ?? doGpm?.tipo ?? "EPI") as TipoEstoque,
      preco: (item?.preco ?? null) as number | null,
      minimo: (item?.minimo ?? null) as number | null,
      mobilizacao: (item?.mobilizacao ?? 0) as number | null,
      comprar: item?.comprar ?? true,
      observacao: item?.observacao ?? "",
    };
  });
  let form = $state({ ...inicial });
  const mudou = $derived(JSON.stringify(form) !== JSON.stringify(inicial));

  // As contas do topo acompanham o que está sendo digitado.
  const previa = $derived(item ? { ...item, minimo: form.minimo ?? 0, mobilizacao: form.mobilizacao ?? 0, comprar: form.comprar, preco: form.preco ?? 0 } : null);
  const posicoes = $derived(mesesDaMedia(dados.meses, dados.regras.janela));
  const media = $derived(item ? mediaMensal(item, posicoes) : 0);
  const sugerido = $derived(item && posicoes.length > 0 ? minimoCalculado(media, dados.regras) : null);
  const bases = $derived(
    item
      ? BASES.map((base) => {
          const tem = item.saldos[base] ?? 0;
          const consumo = mediaDaBase(item, base, posicoes);
          return { base, tem, consumo, dura: duracao(tem, consumo) };
        }).filter((linha) => linha.tem !== 0 || linha.consumo > 0)
      : [],
  );

  const ORIGEM = { planilha: "Veio da planilha", calculado: "Calculado pelo consumo", manual: "Ajustado à mão" } as const;

  let ocupado = $state(false);
  let erro = $state<string | null>(null);
  let gaveta: Gaveta | undefined = $state();

  // O que a alteração fez com a compra: com um filtro ligado, o material pode sumir da lista logo depois.
  function efeito(antes: ItemEstoque, campos: Pick<ItemEstoque, "minimo" | "mobilizacao" | "comprar">): string {
    const era = aComprar(antes);
    const ficou = aComprar({ ...antes, ...campos });
    if (era === ficou) return antes.comprar && !campos.comprar ? " Não será mais comprado." : "";
    if (ficou === 0) return campos.comprar ? " Não precisa mais de compra." : " Saiu da lista de compras.";
    return era === 0 ? ` Entrou na lista de compras: ${numero.format(ficou)}.` : ` Comprar passou de ${numero.format(era)} para ${numero.format(ficou)}.`;
  }

  async function gravar(ativo: boolean) {
    if (ocupado) return;
    erro = null;
    if (!form.codigo || !Number.isInteger(form.codigo)) return void (erro = "Informe o código do material no GPM.");
    if (!form.descricao.trim()) return void (erro = "Escreva a descrição do material.");
    ocupado = true;
    const campos = {
      descricao: form.descricao.trim(),
      totvs: form.totvs.trim() || null,
      tipo: form.tipo,
      preco: form.preco ?? 0,
      minimo: form.minimo ?? 0,
      mobilizacao: form.mobilizacao ?? 0,
      comprar: form.comprar,
      observacao: form.observacao.trim() || null,
      ativo,
    };
    // Antes de gravar: depois, `item` já é o material atualizado.
    const oQueMudou = item ? efeito(item, campos) : "";
    try {
      estoque.dados = item
        ? await api.atualizarItemEstoque(item.codigo, campos)
        : await api.criarItemEstoque({ codigo: form.codigo, ...campos });
      mostrarAviso("ok", !ativo ? `"${campos.descricao}" saiu da lista.` : item ? `Material salvo.${oQueMudou}` : `"${campos.descricao}" entrou na lista.`);
      fechar();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível salvar o material.";
    } finally {
      ocupado = false;
    }
  }

  function retirar() {
    if (!item || !confirm(`Tirar "${item.descricao.trim()}" da lista do estoque? O histórico fica guardado e dá para voltar com o mesmo código.`)) return;
    void gravar(false);
  }
</script>

{#snippet cadastro()}
  {#if !item}
    <label class="campo">
      <span>Código no GPM</span>
      <input type="number" inputmode="numeric" min="1" step="1" bind:value={form.codigo} required />
    </label>
  {/if}
  <label class="campo">
    <span>Descrição</span>
    <textarea rows="2" maxlength="200" bind:value={form.descricao} required></textarea>
  </label>
  <div class="trio">
    <label class="campo">
      <span>Preço (R$)</span>
      <input type="number" inputmode="decimal" min="0" step="0.01" bind:value={form.preco} placeholder="0,00" />
    </label>
    <label class="campo">
      <span>Código TOTVS</span>
      <input maxlength="30" bind:value={form.totvs} />
    </label>
    <label class="campo">
      <span>Tipo</span>
      <select bind:value={form.tipo}>
        {#each TIPOS_ESTOQUE as tipo (tipo)}<option value={tipo}>{NOME_DO_TIPO[tipo]}</option>{/each}
      </select>
    </label>
  </div>
  <label class="campo">
    <span>Observação</span>
    <textarea rows="2" maxlength="500" bind:value={form.observacao}></textarea>
  </label>
{/snippet}

{#snippet selos()}
  {#if item}
    <span class="chip" class:chip-epi={item.tipo !== "EPC"} class:chip-epc={item.tipo === "EPC"}>{NOME_DO_TIPO[item.tipo]}</span>
    <span>GPM <span class="codigo">{item.codigo}</span></span>
    <span>{#if item.totvs}TOTVS <span class="codigo">{item.totvs}</span>{:else}Sem código TOTVS{/if}</span>
  {/if}
{/snippet}

{#snippet botoes()}
  {#if erro}<p role="alert">{erro}</p>{/if}
  <button type="button" class="botao-secundario" onclick={() => gaveta?.tentarFechar()}>Cancelar</button>
  <button type="submit" class="botao" disabled={ocupado || (item !== null && !mudou)}>{ocupado ? "Salvando..." : item ? "Salvar" : "Adicionar à lista"}</button>
{/snippet}

<Gaveta
  bind:this={gaveta}
  titulo={item ? item.descricao.trim() : "Novo material no estoque"}
  detalhes={item ? selos : undefined}
  rodape={botoes}
  alterado={mudou}
  {ocupado}
  enviar={() => gravar(true)}
  {fechar}
>
  {#if item && previa}
    <section aria-label="Situação">
      <div class="numeros">
        <p><strong>{numero.format(emEstoque(item))}</strong> em estoque</p>
        <p><strong>{numero.format(previa.minimo)}</strong> de mínimo</p>
        {#if aComprar(previa) > 0}
          <p><strong>{numero.format(aComprar(previa))}</strong> a comprar, {moeda.format(aComprar(previa) * previa.preco)}</p>
        {/if}
      </div>
      <NivelEstoque item={previa} grande />
      {#if item.aCaminho > 0}
        <p class="caminho"><strong>{numero.format(item.aCaminho)} a caminho</strong>, já {item.aCaminho === 1 ? "descontado" : "descontados"} da compra. Quando chegar, marque em Compras.</p>
      {/if}
      <p class="suave">
        {#if media > 0 && disponivel(previa) <= 0}Não há nenhuma unidade disponível.{:else if media > 0}No ritmo atual, dura {textoDaDuracao(duracao(disponivel(previa), media)).toLowerCase()}.{:else}Sem consumo nos meses da média.{/if}
        {ORIGEM[item.minimoOrigem]}{item.minimoAnterior !== null && item.minimoAnterior !== item.minimo ? `; antes o mínimo era ${numero.format(item.minimoAnterior)}` : ""}.
      </p>
    </section>
  {/if}

  <section class="form" aria-labelledby="titulo-form">
    {#if item}<h4 id="titulo-form">Compra</h4>{:else}{@render cadastro()}{/if}
    <label class="opcao">
      <input type="checkbox" bind:checked={form.comprar} />
      <span><strong>Entra na lista de compras</strong><span class="suave">Desmarque o que não vai ser comprado, mesmo abaixo do mínimo.</span></span>
    </label>
    <div class="dupla">
      <label class="campo">
        <span>Estoque mínimo</span>
        <input type="number" inputmode="numeric" min="0" step="1" bind:value={form.minimo} placeholder="0" />
      </label>
      <label class="campo">
        <span>Reservado para equipes novas</span>
        <input type="number" inputmode="numeric" step="1" bind:value={form.mobilizacao} />
      </label>
    </div>
    {#if sugerido !== null && sugerido !== form.minimo}
      <p class="sugestao">
        Pelo consumo, com {comUmaCasa(dados.regras.cobertura)} {dados.regras.cobertura === 1 ? "mês" : "meses"} e folga de {comUmaCasa(dados.regras.margem)}%, o mínimo seria <strong>{numero.format(sugerido)}</strong>.
        <button type="button" class="botao-texto" onclick={() => (form.minimo = sugerido)}>Usar {numero.format(sugerido)}</button>
      </p>
    {/if}
    <p class="suave ajuda">O reservado sai do disponível e aumenta a compra. Um número negativo diminui a compra desta vez.</p>
  </section>

  {#if item}
    {#if bases.length > 0}
      <section aria-labelledby="titulo-bases">
        <h4 id="titulo-bases">Por base</h4>
        <table>
          <thead><tr><th scope="col">Base</th><th scope="col">Em estoque</th><th scope="col">Média por mês</th><th scope="col">Dura</th></tr></thead>
          <tbody>
            {#each bases as linha (linha.base)}
              <tr>
                <th scope="row">{nomeDaBase(linha.base)}</th>
                <td><strong>{numero.format(linha.tem)}</strong></td>
                <td>{linha.consumo > 0 ? textoDaMedia(linha.consumo) : "—"}</td>
                <td class:acabando={linha.dura !== null && linha.dura < 1}>{textoDaDuracao(linha.dura)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}

    {#if dados.meses.length > 0}
      <section aria-labelledby="titulo-consumo">
        <h4 id="titulo-consumo">Consumo</h4>
        <ConsumoMensal {item} meses={dados.meses} {posicoes} {media} />
      </section>
    {/if}

    <section class="form" aria-labelledby="titulo-cadastro">
      <h4 id="titulo-cadastro">Cadastro</h4>
      {@render cadastro()}
      <div><button type="button" class="botao-perigo" disabled={ocupado} onclick={retirar}>Tirar da lista do estoque</button></div>
    </section>
  {/if}
</Gaveta>

<style>
  p {
    margin: 0;
  }

  h4 {
    margin: 0 0 8px;
    font-size: 1.1rem;
  }

  .suave {
    color: var(--tinta-suave);
  }

  section[aria-label="Situação"] {
    display: grid;
    gap: 14px;
  }

  .numeros {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 26px;
    color: var(--tinta-suave);
  }

  .numeros strong {
    color: var(--tinta);
    font-family: var(--fonte-titulo);
    font-size: 1.9rem;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .caminho {
    color: var(--ok-texto);
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }

  thead th {
    color: var(--tinta-suave);
    font-size: 0.88rem;
    font-weight: 600;
  }

  th,
  td {
    padding: 9px 0 9px 10px;
    border-bottom: 1px solid var(--borda);
    text-align: right;
  }

  th:first-child {
    padding-left: 0;
    text-align: left;
  }

  .acabando {
    color: var(--falta-texto);
    font-weight: 600;
  }

  .form {
    display: grid;
    gap: 16px;
  }

  .form h4 {
    margin: 0;
  }

  .dupla {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }

  .campo {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
  }

  .campo > span:first-child {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .trio {
    display: grid;
    grid-template-columns: 1fr 1.2fr 1.1fr;
    gap: 14px;
  }

  .ajuda {
    margin-top: -6px;
    font-size: 0.92rem;
  }

  .campo input,
  .campo select,
  .campo textarea {
    width: 100%;
  }

  .campo input,
  .campo select {
    height: 44px;
  }

  textarea {
    resize: vertical;
    line-height: 1.4;
  }

  .sugestao {
    margin-top: -6px;
    color: var(--tinta-suave);
  }

  .sugestao strong {
    color: var(--tinta);
  }

  .opcao {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    cursor: pointer;
  }

  .opcao input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 2px 0 0;
    accent-color: var(--primaria);
  }

  .opcao strong,
  .opcao .suave {
    display: block;
  }

  @media (max-width: 480px) {
    .trio {
      grid-template-columns: 1fr 1fr;
    }

    .dupla {
      align-items: end;
    }
  }
</style>
