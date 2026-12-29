<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { quantidadePendente } from "../lib/compartilhado";
  import { formatarData } from "../lib/format";
  import { contarSituacoes, gruposPendentes, itensPendentes, linkWhatsapp, type Conclusao, type Relatorio } from "./conclusao";

  interface Props {
    relatorio: Relatorio;
    // Enquanto envia: quantas fotos já foram. Nulo depois de terminar.
    envio: { feitas: number; total: number } | null;
    conclusao: Conclusao | null;
    // Endereço temporário de cada foto, pelo identificador.
    miniaturas: Record<string, string>;
    lerFoto: (id: string) => Promise<Blob | null>;
    aoAvisar: () => void;
    fechar: () => void;
  }

  let { relatorio, envio, conclusao, miniaturas, lerFoto, aoAvisar, fechar }: Props = $props();

  let caixa: HTMLDialogElement | undefined = $state();
  let tituloFinal: HTMLHeadingElement | undefined = $state();
  onMount(() => caixa?.showModal());

  const contagem = $derived(contarSituacoes(relatorio.itens));
  const pendentes = $derived(itensPendentes(relatorio.itens));
  const criticos = $derived(pendentes.filter((item) => item.prioridade).length);
  const resultado = $derived(criticos > 0 ? "critico" : pendentes.length > 0 ? "pendente" : "ok");
  const hora = $derived(new Date(relatorio.concluidoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  // Cada foto é um passo, e o registro é o último.
  const andamento = $derived(envio ? Math.round(((envio.feitas + 0.4) / (envio.total + 1)) * 100) : 100);

  const aviso = $derived(conclusao?.aviso ?? null);
  const avisoEmDestaque = $derived(aviso !== null && !conclusao?.avisado);

  const terminou = $derived(conclusao !== null);
  $effect(() => {
    if (terminou) tituloFinal?.focus();
  });

  // ---- PDF ----

  // Gerar e compartilhar são dois toques: o celular só abre o compartilhamento logo depois de um toque, e gerar pode
  // demorar mais que isso.
  let pdf = $state.raw<{ arquivo: File; url: string; compartilha: boolean } | null>(null);
  let gerando = $state(false);
  let erroPdf = $state<string | null>(null);

  async function gerar() {
    gerando = true;
    erroPdf = null;
    try {
      const { gerarPdf } = await import("./pdf");
      const arquivo = await gerarPdf(relatorio, lerFoto);
      pdf = {
        arquivo,
        url: URL.createObjectURL(arquivo),
        compartilha: navigator.canShare?.({ files: [arquivo] }) ?? false,
      };
    } catch (falha) {
      console.error(falha);
      erroPdf = navigator.onLine
        ? "Não foi possível gerar o PDF. Feche o PAES, abra de novo e tente outra vez."
        : "Não foi possível gerar o PDF sem conexão. Tente de novo quando houver sinal.";
    } finally {
      gerando = false;
    }
  }

  async function compartilhar() {
    if (!pdf) return;
    try {
      await navigator.share({ files: [pdf.arquivo], title: pdf.arquivo.name });
    } catch (falha) {
      // Fechar a janela de compartilhamento não é erro.
      if (falha instanceof DOMException && falha.name === "AbortError") return;
      erroPdf = "O celular não abriu o compartilhamento. Use Baixar PDF.";
    }
  }

  onDestroy(() => {
    if (pdf) URL.revokeObjectURL(pdf.url);
  });
</script>

{#snippet baixar(pronto: { arquivo: File; url: string })}
  <a class="acao discreta" href={pronto.url} download={pronto.arquivo.name}>Baixar PDF</a>
{/snippet}

<dialog
  bind:this={caixa}
  aria-labelledby="titulo-envio"
  data-resultado={conclusao ? resultado : "enviando"}
  oncancel={(evento) => {
    evento.preventDefault();
    if (conclusao) fechar();
  }}
>
  {#if !conclusao}
    <div class="enviando" role="status">
      <img class="simbolo" src="/icons/cgb.png" width="396" height="596" alt="CGB" />
      <h2 id="titulo-envio">Enviando a inspeção</h2>
      <p class="equipe">{relatorio.prefixo}</p>
      <div class="trilho" role="progressbar" aria-label="Envio" aria-valuemin="0" aria-valuemax="100" aria-valuenow={andamento}>
        <span style:transform={`scaleX(${andamento / 100})`}></span>
      </div>
      <p class="passo">
        {#if envio && envio.feitas < envio.total}
          Foto {envio.feitas + 1} de {envio.total}
        {:else}
          Registrando o checklist
        {/if}
      </p>
    </div>
  {:else}
    <div class="rolagem">
      <header>
        <img class="simbolo" src="/icons/cgb.png" width="396" height="596" alt="CGB" />
        <div>
          <h2 id="titulo-envio" bind:this={tituloFinal} tabindex="-1">
            {#if resultado === "ok"}Tudo em ordem{:else}{plural(pendentes.length, "item", "itens")} para providenciar{/if}
          </h2>
          <p>
            {#if conclusao.enviada}
              Inspeção registrada às {hora}.
            {:else}
              Sem conexão: guardada neste celular. Vai sozinha quando houver sinal.
            {/if}
          </p>
        </div>
      </header>

      <dl class="dados">
        <div><dt>Equipe</dt><dd class="codigo">{relatorio.prefixo}</dd></div>
        <div><dt>{relatorio.rotuloNomes}</dt><dd>{relatorio.nomes.join(", ")}</dd></div>
        <div><dt>Checklist</dt><dd>{relatorio.escopo.toUpperCase()}, {formatarData(relatorio.data)}</dd></div>
      </dl>

      <ul class="placar" aria-label="Resultado do checklist">
        <li data-situacao="ok"><strong>{contagem.ok}</strong> OK</li>
        <li data-situacao="nao_ok" class:zero={contagem.nao_ok === 0}><strong>{contagem.nao_ok}</strong> Troca</li>
        <li data-situacao="faltante" class:zero={contagem.faltante === 0}><strong>{contagem.faltante}</strong> Faltante</li>
        {#if contagem.na > 0}<li class="zero"><strong>{contagem.na}</strong> N/A</li>{/if}
      </ul>

      {#if pendentes.length > 0}
        {#each gruposPendentes(relatorio.itens) as grupo (grupo.situacao)}
          <h3 data-situacao={grupo.situacao}>{grupo.titulo} ({grupo.itens.length})</h3>
          <ul class="pendencias">
            {#each grupo.itens as item, posicao (posicao)}
              <li>
                <div class="texto">
                  <strong>{item.descricao}</strong>
                  {#if item.exigida > 1}
                    <span class="quantas">
                      {quantidadePendente(grupo.situacao === "nao_ok" ? "troca" : "faltante", item.quantidade, item.exigida)}
                    </span>
                  {/if}
                  {#if item.prioridade}<span class="prioridade">Prioridade</span>{/if}
                  {#if item.observacao}<span class="observacao">{item.observacao}</span>{/if}
                </div>
                {#if item.foto && miniaturas[item.foto]}<img src={miniaturas[item.foto]} alt={`Foto de ${item.descricao}`} />{/if}
              </li>
            {/each}
          </ul>
        {/each}
      {/if}
    </div>

    <footer>
      {#if pendentes.length > 0 && !aviso}
        <p>
          {conclusao.enviada
            ? "Não foi possível montar o aviso para o responsável."
            : "O aviso para o responsável fica pronto aqui assim que a inspeção for enviada."}
        </p>
      {:else if aviso && conclusao.avisado}
        <p>Mensagem aberta no WhatsApp. Confira se você tocou em enviar.</p>
      {:else if aviso && !aviso.telefone}
        <p>
          {aviso.responsavel ? `${aviso.responsavel} está sem telefone no cadastro.` : "A equipe está sem responsável no cadastro."}
          Escolha a conversa no WhatsApp.
        </p>
      {/if}
      {#if erroPdf}<p role="alert">{erroPdf}</p>{/if}

      {#if aviso}
        <a class="acao zap" class:discreta={!avisoEmDestaque} href={linkWhatsapp(aviso)} target="_blank" rel="noopener noreferrer" onclick={aoAvisar}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 20.5 5 16.2A8.5 8.5 0 1 1 8.2 19z" />
            <path d="M9 8.4c-.5 3.2 3.2 7 6.5 6.6l.7-1.7-2-1.1-1 .9c-1-.4-1.9-1.3-2.3-2.3l.9-1-1.100-2z" />
          </svg>
          <span>
            {conclusao.avisado ? "Avisar de novo" : "Avisar no WhatsApp"}
            {#if aviso.responsavel}<small>{aviso.responsavel}</small>{/if}
          </span>
        </a>
      {/if}

      {#if pdf?.compartilha}
        <div class="par">
          <button type="button" class="acao discreta" onclick={compartilhar}>Compartilhar PDF</button>
          {@render baixar(pdf)}
        </div>
      {/if}
      <div class="par">
        {#if !pdf}
          <button type="button" class="acao discreta" disabled={gerando} onclick={gerar}>{gerando ? "Gerando..." : "Gerar PDF"}</button>
        {:else if !pdf.compartilha}
          {@render baixar(pdf)}
        {/if}
        <button type="button" class="acao" class:discreta={avisoEmDestaque} onclick={fechar}>
          {relatorio.escopo === "epi" ? "Próximo colaborador" : "Nova inspeção"}
        </button>
      </div>
    </footer>
  {/if}
</dialog>

<style>
  dialog {
    /* A cor do resultado cobre o topo; o verde, o âmbar e o vermelho são os mesmos das situações */
    --resultado-fundo: var(--superficie-elevada);
    --resultado-texto: var(--tinta);
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    background: var(--fundo);
    border: 0;
    color: var(--tinta);
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
  }

  dialog[data-resultado="ok"] {
    --resultado-fundo: var(--ok-suave);
    --resultado-texto: var(--ok-texto);
  }

  dialog[data-resultado="pendente"] {
    --resultado-fundo: var(--atencao-suave);
    --resultado-texto: var(--atencao-texto);
  }

  dialog[data-resultado="critico"] {
    --resultado-fundo: var(--falta-suave);
    --resultado-texto: var(--falta-texto);
  }

  p,
  dl,
  dd,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* O símbolo oficial: só a altura muda */
  .simbolo {
    flex: none;
    width: auto;
    height: 64px;
  }

  /* ---------- Enviando ---------- */

  .enviando {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px;
    text-align: center;
  }

  .enviando .simbolo {
    height: 132px;
    margin-bottom: 32px;
  }

  .enviando h2 {
    font-size: 1.9rem;
    line-height: 1.15;
  }

  .equipe {
    margin-top: 6px;
    color: var(--tinta-suave);
    font-family: var(--fonte-codigo);
  }

  .trilho {
    width: min(320px, 100%);
    height: 8px;
    margin-top: 32px;
    overflow: hidden;
    background: var(--borda);
    border-radius: 4px;
  }

  .trilho span {
    display: block;
    height: 100%;
    background: var(--primaria);
    transform-origin: left;
    transition: transform 500ms var(--ease-saida);
  }

  .passo {
    margin-top: 12px;
    font-variant-numeric: tabular-nums;
  }

  /* ---------- Concluída ---------- */

  .rolagem {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  header,
  .dados,
  .placar,
  h3,
  .pendencias {
    padding-inline: max(18px, calc((100vw - 640px) / 2));
  }

  header {
    display: flex;
    align-items: center;
    gap: 18px;
    padding-top: calc(28px + env(safe-area-inset-top));
    padding-bottom: 24px;
    position: relative;
    isolation: isolate;
  }

  /* A cor do resultado desce por trás do título: é o momento em que a inspeção termina */
  header::before {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--resultado-fundo);
    content: "";
    transform-origin: top;
    animation: descer 520ms var(--ease-saida);
  }

  @keyframes descer {
    from {
      transform: scaleY(0.35);
    }
  }

  h2 {
    color: var(--resultado-texto);
    font-size: 2rem;
    line-height: 1.05;
    text-wrap: balance;
  }

  h2:focus {
    outline: none;
  }

  header p {
    margin-top: 6px;
    line-height: 1.4;
  }

  .dados {
    display: grid;
    gap: 10px;
    padding-block: 18px;
  }

  .dados div {
    display: grid;
    grid-template-columns: 7.5rem 1fr;
    gap: 12px;
  }

  dt {
    color: var(--tinta-suave);
  }

  dd {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .placar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 22px;
    padding-block: 12px;
    background: var(--superficie-elevada);
    border-block: 1px solid var(--borda);
  }

  .placar li {
    font-weight: 600;
  }

  .placar strong {
    margin-right: 2px;
    font-size: 1.5rem;
    font-variant-numeric: tabular-nums;
  }

  [data-situacao="ok"] {
    color: var(--ok-texto);
  }

  [data-situacao="nao_ok"] {
    color: var(--atencao-texto);
  }

  [data-situacao="faltante"] {
    color: var(--falta-texto);
  }

  .placar .zero {
    color: var(--tinta-suave);
  }

  h3 {
    padding-block: 9px;
    background: var(--atencao-suave);
    font-size: 1.2rem;
    line-height: 1.3;
  }

  h3[data-situacao="faltante"] {
    background: var(--falta-suave);
  }

  .pendencias {
    padding-block: 2px 14px;
  }

  .pendencias li {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    padding: 14px 0;
  }

  .pendencias li + li {
    border-top: 1px solid var(--borda);
  }

  .texto {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    min-width: 0;
  }

  .texto strong,
  .observacao {
    flex: 1 1 100%;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .quantas {
    font-weight: 600;
  }

  .prioridade {
    padding: 0 8px;
    background: var(--falta);
    border-radius: 3px;
    color: var(--falta-tinta);
    font-weight: 600;
  }

  .observacao {
    color: var(--tinta-suave);
    font-weight: 400;
  }

  .pendencias img {
    flex: none;
    width: 72px;
    height: 72px;
    object-fit: cover;
    border-radius: var(--raio);
  }

  /* ---------- Ações ---------- */

  footer {
    display: grid;
    gap: 10px;
    padding: 14px max(18px, calc((100vw - 640px) / 2)) calc(14px + env(safe-area-inset-bottom));
    background: var(--superficie-elevada);
    border-top: 1px solid var(--borda);
  }

  footer p {
    color: var(--tinta-suave);
    font-size: 0.95rem;
    line-height: 1.4;
  }

  footer p[role="alert"] {
    color: var(--falta-texto);
    font-weight: 600;
  }

  .par {
    display: flex;
    gap: 10px;
  }

  .acao {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-width: 0;
    min-height: 54px;
    padding: 6px 12px;
    background: var(--primaria);
    border: 1px solid var(--primaria);
    border-radius: var(--raio);
    color: var(--primaria-tinta);
    font: inherit;
    font-weight: 600;
    line-height: 1.2;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
  }

  .acao:hover:not(:disabled) {
    background: var(--primaria-forte);
  }

  .acao:active:not(:disabled) {
    transform: translateY(1px);
  }

  .acao:disabled {
    cursor: progress;
    opacity: 0.6;
  }

  .acao.zap {
    min-height: 62px;
    background: var(--ok);
    border-color: var(--ok);
    color: var(--ok-tinta);
    font-size: 1.12rem;
  }

  .acao.zap:hover {
    filter: brightness(1.06);
  }

  .acao.discreta,
  .acao.discreta:hover:not(:disabled) {
    background: transparent;
    border-color: var(--borda-forte);
    color: var(--tinta);
  }

  .acao.discreta:hover:not(:disabled) {
    background: var(--primaria-suave);
  }

  .acao svg {
    flex: none;
    width: 28px;
    height: 28px;
  }

  .acao small {
    display: block;
    font-size: 0.88rem;
    font-weight: 500;
  }

  @media (max-height: 560px) {
    dialog[open] {
      overflow-y: auto;
    }

    .rolagem {
      flex: none;
      overflow: visible;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    header::before {
      animation: none;
    }

    .trilho span {
      transition: none;
    }
  }
</style>
