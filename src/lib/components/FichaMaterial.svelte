<script lang="ts">
  import { onMount, untrack } from "svelte";
  import type { DadosItem, Grupo, ItemCatalogo, TipoEquipe } from "../tipos";
  import { moeda, numero } from "../format";

  interface Props {
    // Nulo = material novo.
    item: ItemCatalogo | null;
    tipos: TipoEquipe[];
    // Tipo de equipe que estava aberto na lista: vem primeiro, e um material novo já entra nele.
    tipoAberto: TipoEquipe | null;
    grupoInicial: Grupo;
    editavel: boolean;
    // Grava e fecha. Se falhar, a ficha continua aberta com o que foi digitado e mostra o erro.
    salvar: (dados: DadosItem) => Promise<void>;
    retirar: () => Promise<void>;
    desativar: () => Promise<void>;
    fechar: () => void;
  }

  let { item, tipos, tipoAberto, grupoInicial, editavel, salvar, retirar, desativar, fechar }: Props = $props();

  // A ficha é montada de novo a cada material, então o formulário parte dos valores de quando ela abriu.
  const inicial = untrack(() => ({
    grupo: item?.grupo ?? grupoInicial,
    descricao: item?.descricao ?? "",
    tempoUtil: (item?.tempoUtil ?? 12) as number | null,
    preco: (item?.preco ?? null) as number | null,
    quantidades: Object.fromEntries(
      tipos.map((tipo) => [tipo.id, item ? (item.quantidades[tipo.id] ?? 0) : tipo.id === tipoAberto?.id ? 1 : 0]),
    ) as Record<string, number | null>,
  }));

  let grupo = $state<Grupo>(inicial.grupo);
  let descricao = $state(inicial.descricao);
  let tempoUtil = $state<number | null>(inicial.tempoUtil);
  let preco = $state<number | null>(inicial.preco);
  let quantidades = $state<Record<string, number | null>>({ ...inicial.quantidades });

  const mudou = $derived(JSON.stringify({ grupo, descricao, tempoUtil, preco, quantidades }) !== JSON.stringify(inicial));
  const inativo = $derived(item !== null && !item.ativo);
  const usados = $derived(tipos.filter((tipo) => (quantidades[tipo.id] ?? 0) > 0));
  // Só dá para retirar de um tipo se o material continuar em outro; senão o caminho é desativar.
  const podeRetirar = $derived(
    item !== null && item.ativo && tipoAberto !== null && (item.quantidades[tipoAberto.id] ?? 0) > 0 &&
      tipos.some((tipo) => tipo.id !== tipoAberto.id && (item.quantidades[tipo.id] ?? 0) > 0),
  );
  const ordenados = $derived(
    tipoAberto ? [tipoAberto, ...tipos.filter((tipo) => tipo.id !== tipoAberto.id)] : tipos,
  );
  const daUnidade = $derived(grupo === "EPI" ? "por colaborador" : "por equipe");

  let ocupado = $state(false);
  let erro = $state<string | null>(null);
  let caixa: HTMLDialogElement | undefined = $state();

  onMount(() => caixa?.showModal());

  async function executar(acao: () => Promise<void>) {
    if (ocupado) return;
    ocupado = true;
    erro = null;
    try {
      await acao();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível salvar o material.";
    } finally {
      ocupado = false;
    }
  }

  function enviar(evento: SubmitEvent) {
    evento.preventDefault();
    if (descricao.trim() === "") {
      erro = "Escreva a descrição do material.";
      return;
    }
    void executar(() =>
      salvar({
        grupo,
        descricao: descricao.trim(),
        tempoUtil: tempoUtil ?? 0,
        preco: preco ?? 0,
        quantidades: Object.fromEntries(tipos.map((tipo) => [tipo.id, quantidades[tipo.id] ?? 0])),
        ...(inativo ? { ativo: true } : {}),
      }),
    );
  }

  function tentarFechar() {
    if (ocupado) return;
    if (editavel && mudou && !confirm("Fechar sem salvar? O que você alterou será perdido.")) return;
    fechar();
  }

  const somar = (id: string, passo: number) =>
    (quantidades[id] = Math.min(999, Math.max(0, (quantidades[id] ?? 0) + passo)));
</script>

<dialog
  bind:this={caixa}
  aria-labelledby="titulo-ficha"
  oncancel={(evento) => {
    evento.preventDefault();
    tentarFechar();
  }}
  onclick={(evento) => {
    if (evento.target === caixa) tentarFechar();
  }}
>
  <form onsubmit={enviar} novalidate>
    <header>
      <div>
        <h3 id="titulo-ficha">{item ? item.descricao : "Novo material"}</h3>
        {#if item}
          <p>
            <span class="chip" class:chip-epi={item.grupo === "EPI"} class:chip-epc={item.grupo === "EPC"}>{item.grupo}</span>
            {#if inativo}<span class="chip">Desativado</span>{/if}
            <span>Código {item.id}</span>
          </p>
        {/if}
      </div>
      <button type="button" class="fechar" aria-label="Fechar" onclick={tentarFechar}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
    </header>

    <div class="corpo">
      {#if inativo && editavel}
        <p class="nota">Este material está fora das listas e do app de campo. Confira as quantidades e reative.</p>
      {/if}

      {#if editavel}
        <label class="campo">
          <span>Descrição</span>
          <textarea bind:value={descricao} maxlength="200" rows="2" required></textarea>
        </label>
        <div class="trio">
          <div class="campo">
            <span id="rotulo-grupo">Grupo</span>
            <div class="alternador" role="group" aria-labelledby="rotulo-grupo">
              {#each ["EPI", "EPC"] as const as opcao (opcao)}
                <button type="button" aria-pressed={grupo === opcao} onclick={() => (grupo = opcao)}>{opcao}</button>
              {/each}
            </div>
          </div>
          <label class="campo">
            <span>Preço (R$)</span>
            <input type="number" inputmode="decimal" min="0" max="1000000" step="0.01" bind:value={preco} placeholder="0,00" />
          </label>
          <label class="campo">
            <span>Tempo útil (meses)</span>
            <input type="number" inputmode="numeric" min="0" max="600" step="1" bind:value={tempoUtil} />
          </label>
        </div>
      {:else if item}
        <dl>
          <div>
            <dt>Preço homologado</dt>
            <dd>{moeda.format(item.preco)}</dd>
          </div>
          <div>
            <dt>Tempo útil</dt>
            <dd>{numero.format(item.tempoUtil)} {item.tempoUtil === 1 ? "mês" : "meses"}</dd>
          </div>
        </dl>
      {/if}

      <section aria-labelledby="titulo-quantidades">
        <h4 id="titulo-quantidades">Quantidade {daUnidade}</h4>
        {#if editavel}
          <p class="suave">Com 0, o tipo não usa este material e ele não aparece na blitz.</p>
          <ul>
            {#each ordenados as tipo (tipo.id)}
              <li class:usado={(quantidades[tipo.id] ?? 0) > 0}>
                <label for={`qtd-${tipo.id}`}>{tipo.nome}</label>
                <span class="contador">
                  <button type="button" aria-label={`Diminuir em ${tipo.nome}`} disabled={(quantidades[tipo.id] ?? 0) <= 0} onclick={() => somar(tipo.id, -1)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10" /></svg>
                  </button>
                  <input id={`qtd-${tipo.id}`} type="number" inputmode="numeric" min="0" max="999" step="1" bind:value={quantidades[tipo.id]} />
                  <button type="button" aria-label={`Aumentar em ${tipo.nome}`} onclick={() => somar(tipo.id, 1)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10M10 5v10" /></svg>
                  </button>
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <ul>
            {#each ordenados.filter((tipo) => (quantidades[tipo.id] ?? 0) > 0) as tipo (tipo.id)}
              <li class="usado">
                <span>{tipo.nome}</span>
                <strong>{numero.format(quantidades[tipo.id] ?? 0)}</strong>
              </li>
            {:else}
              <li class="suave">Nenhum tipo de equipe usa este material.</li>
            {/each}
          </ul>
        {/if}
      </section>

      {#if editavel && item?.ativo}
        <section class="tirar" aria-labelledby="titulo-tirar">
          <h4 id="titulo-tirar">Tirar da lista</h4>
          {#if podeRetirar && tipoAberto}
            <button type="button" class="botao-secundario" disabled={ocupado} onclick={() => executar(retirar)}>Retirar só de {tipoAberto.nome}</button>
          {/if}
          <button type="button" class="botao-secundario" disabled={ocupado} onclick={() => executar(desativar)}>Desativar em todos os tipos</button>
          <p class="suave">O histórico e as pendências continuam como estão, e dá para voltar atrás.</p>
        </section>
      {/if}
    </div>

    {#if editavel}
      <footer>
        {#if erro}
          <p class="erro" role="alert">{erro}</p>
        {:else if usados.length === 0}
          <p>Coloque a quantidade em pelo menos um tipo.{item?.ativo ? " Para tirar de todos, use Desativar." : ""}</p>
        {/if}
        <button type="button" class="botao-secundario" onclick={tentarFechar}>Cancelar</button>
        <button type="submit" class="botao" disabled={ocupado || usados.length === 0 || (!inativo && !mudou)}>
          {ocupado ? "Salvando..." : item === null ? "Criar material" : inativo ? "Reativar" : "Salvar"}
        </button>
      </footer>
    {/if}
  </form>
</dialog>

<style>
  dialog {
    width: min(540px, 100vw);
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0 0 0 auto;
    padding: 0;
    background: var(--superficie-elevada);
    border: 0;
    border-left: 1px solid var(--borda-forte);
    color: var(--tinta);
    animation: entrar 320ms var(--ease-saida);
  }

  dialog::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }

  @keyframes entrar {
    from {
      transform: translateX(48px);
      clip-path: inset(0 0 0 30%);
    }

    to {
      transform: none;
      clip-path: inset(0);
    }
  }

  form {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  p,
  ul,
  dl,
  dd {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 18px 12px 16px 22px;
    border-bottom: 1px solid var(--borda);
  }

  h3 {
    font-size: 1.35rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  header p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-top: 8px;
    color: var(--tinta-suave);
    font-size: 0.9rem;
  }

  .fechar {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    margin-top: -8px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 10px;
  }

  .fechar:hover {
    background: var(--primaria-suave);
  }

  svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .corpo {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 22px;
    min-height: 0;
    padding: 20px 22px 28px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .nota {
    padding: 12px 14px;
    background: var(--atencao-suave);
    border-radius: var(--raio);
    color: var(--atencao-texto);
  }

  .suave {
    color: var(--tinta-suave);
  }

  .campo {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
  }

  .campo > span {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .campo input,
  .campo textarea {
    width: 100%;
  }

  .campo input {
    height: 44px;
  }

  textarea {
    resize: vertical;
    line-height: 1.4;
  }

  .trio {
    display: grid;
    grid-template-columns: auto 1fr 1fr;
    gap: 14px;
    margin-top: -6px;
  }

  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 14px 40px;
  }

  dt {
    color: var(--tinta-suave);
    font-size: 0.9rem;
  }

  dd {
    font-weight: 600;
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
  }

  h4 {
    margin: 0 0 4px;
    font-size: 1.1rem;
  }

  section ul {
    margin-top: 10px;
  }

  section li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 52px;
    color: var(--tinta-suave);
  }

  section li + li {
    border-top: 1px solid var(--borda);
  }

  .usado {
    color: var(--tinta);
    font-weight: 600;
  }

  .contador {
    display: flex;
    align-items: center;
    flex: none;
  }

  .contador button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 10px;
    color: var(--tinta);
  }

  .contador button:hover:not(:disabled) {
    background: var(--primaria-suave);
  }

  .contador input {
    width: 58px;
    height: 40px;
    padding: 0 4px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
    appearance: textfield;
  }

  .contador input::-webkit-inner-spin-button {
    display: none;
  }

  .tirar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 18px;
    border-top: 1px solid var(--borda);
  }

  .tirar h4,
  .tirar p {
    flex: 1 1 100%;
    margin: 0;
  }

  .tirar button {
    min-height: 44px;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 12px 22px calc(12px + env(safe-area-inset-bottom));
    background: var(--superficie);
    border-top: 1px solid var(--borda);
  }

  footer p {
    flex: 1 1 100%;
    color: var(--atencao-texto);
    font-size: 0.92rem;
  }

  footer p.erro {
    color: var(--falta-texto);
    font-weight: 600;
  }

  footer button {
    min-height: 44px;
  }

  @media (max-width: 480px) {
    header,
    .corpo,
    footer {
      padding-left: 16px;
    }

    .corpo,
    footer {
      padding-right: 16px;
    }

    .trio {
      grid-template-columns: 1fr 1fr;
    }

    .trio > :first-child {
      grid-column: 1 / -1;
    }

    .trio .alternador {
      display: flex;
    }

    .trio .alternador button,
    footer button {
      flex: 1;
    }
  }
</style>
