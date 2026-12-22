<script lang="ts">
  import type { Pendencia } from "../tipos";
  import { numeroAnimado } from "../actions/animar";
  import { mostrarAviso } from "../avisos.svelte";
  import { moeda, numero } from "../format";
  import { gerarImagem, gerarVideo, salvarArquivo, videoDisponivel } from "../imagemMulta";
  import Termometro from "./Termometro.svelte";

  interface Props {
    // Todas as pendências, abertas e resolvidas: a multa não segue os filtros da tela.
    pendencias: Pendencia[];
    carregou: boolean;
  }

  let { pendencias, carregou }: Props = $props();

  // Multa fixa por item faltante ou com pendência de troca, só para exibição.
  const VALOR_MULTA = 1000;
  let multaAberta = $state(false);

  // Fecha a explicação ao clicar fora do bloco da multa ou ao apertar Esc.
  function cliqueFora(evento: MouseEvent) {
    if (multaAberta && !(evento.target as HTMLElement).closest(".multa")) multaAberta = false;
  }

  // Arte da multa para o WhatsApp: imagem (PNG) ou vídeo animado (MP4), salvos em Downloads.
  // O vídeo leva uns 6 segundos, porque é gravado em tempo real.
  let gerandoArte = $state<"imagem" | "video" | null>(null);
  const podeGravarVideo = videoDisponivel();

  async function baixarArte(tipo: "imagem" | "video") {
    if (gerandoArte) return;
    gerandoArte = tipo;
    const dados = {
      faltantes: multa.faltantes,
      trocas: multa.trocas,
      resolvidos: multa.resolvidos,
      valorMulta: VALOR_MULTA,
    };
    try {
      const arquivo = tipo === "imagem" ? await gerarImagem(dados) : await gerarVideo(dados);
      mostrarAviso("ok", `${tipo === "imagem" ? "Imagem salva" : "Vídeo salvo"} em Downloads: ${arquivo.name}`);
      await salvarArquivo(arquivo);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível gerar o arquivo.");
    } finally {
      gerandoArte = null;
    }
  }

  function teclaMulta(evento: KeyboardEvent) {
    if (multaAberta && evento.key === "Escape") multaAberta = false;
  }

  // Multa: VALOR_MULTA por item faltante ou com troca, em todas as equipes (os filtros da tela não entram).
  // "Em aberto" são os itens ainda pendentes; "resolvidos" são as multas já tratadas.
  const multa = $derived.by(() => {
    let faltantes = 0;
    let trocas = 0;
    let resolvidos = 0;
    for (const p of pendencias) {
      if (p.status !== "faltante" && p.status !== "troca") continue;
      if (p.resolvidaEm !== null) {
        resolvidos += 1;
        continue;
      }
      if (p.status === "faltante") faltantes += 1;
      else trocas += 1;
    }
    const itens = faltantes + trocas;
    // Itens representados no termômetro: faltantes e trocas em aberto mais os resolvidos.
    const representados = itens + resolvidos;
    const sobreRepresentados = (valor: number) => (representados > 0 ? (valor / representados) * 100 : 0);
    return {
      faltantes,
      trocas,
      itens,
      resolvidos,
      representados,
      total: itens * VALOR_MULTA,
      valorResolvidos: resolvidos * VALOR_MULTA,
      percentualFaltante: sobreRepresentados(faltantes),
      percentualTroca: sobreRepresentados(trocas),
      percentualResolvidos: sobreRepresentados(resolvidos),
    };
  });

  const inteiro = (valor: number) => numero.format(Math.round(valor));
</script>

<svelte:window onclick={cliqueFora} onkeydown={teclaMulta} />

<div class="multa">
  <span class="multa-rotulo">Multa</span>
  <span class="multa-valor">{moeda.format(VALOR_MULTA)}</span>
  <button
    type="button"
    class="multa-ajuda"
    aria-label="Como funciona a multa"
    aria-expanded={multaAberta}
    aria-controls="explicacao-multa"
    onclick={() => (multaAberta = !multaAberta)}
  >?</button>
  {#if multaAberta}
    <div id="explicacao-multa" class="multa-explicacao">
      <p class="multa-texto">
        A multa é de {moeda.format(VALOR_MULTA)} para cada item faltante ou pendente de troca.
      </p>

      <div class="multa-corpo">
        <div class="termometro">
          <Termometro
            percentualFaltante={multa.percentualFaltante}
            percentualTroca={multa.percentualTroca}
            percentualResolvidos={multa.percentualResolvidos}
            descricao="{inteiro(multa.faltantes)} faltantes, {inteiro(multa.trocas)} com troca e {inteiro(multa.resolvidos)} resolvidos"
          />
          <span class="termometro-legenda">{inteiro(multa.representados)} pendências</span>
        </div>

        <div class="multa-detalhes">
          <div class="multa-total">
            <span class="multa-total-rotulo">Total em aberto</span>
            <strong class="multa-total-valor" use:numeroAnimado={{ valor: multa.total, formatar: moeda.format }}></strong>
            <span class="nota">{inteiro(multa.itens)} itens × {moeda.format(VALOR_MULTA)}</span>
          </div>

          <div class="multa-linha">
            <span class="multa-cor cor-ok" aria-hidden="true"></span>
            <div>
              <span class="multa-nome">Resolvidos</span>
              <span class="multa-valor-linha">{moeda.format(multa.valorResolvidos)}</span>
            </div>
          </div>

          <div class="multa-linha">
            <span class="multa-cor falta-cor" aria-hidden="true"></span>
            <div>
              <span class="multa-nome">Faltantes</span>
              <span class="multa-valor-linha">{moeda.format(multa.faltantes * VALOR_MULTA)}</span>
            </div>
          </div>
          <div class="multa-linha">
            <span class="multa-cor atencao-cor" aria-hidden="true"></span>
            <div>
              <span class="multa-nome">Com troca</span>
              <span class="multa-valor-linha">{moeda.format(multa.trocas * VALOR_MULTA)}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Arte para o WhatsApp: imagem ou vídeo animado, salvos em Downloads -->
      <div class="multa-acoes">
        <button
          type="button"
          class="botao-secundario"
          onclick={() => baixarArte("imagem")}
          disabled={gerandoArte !== null || !carregou}
        >
          {gerandoArte === "imagem" ? "Gerando..." : "Imagem"}
        </button>
        {#if podeGravarVideo}
          <button
            type="button"
            class="botao-secundario"
            onclick={() => baixarArte("video")}
            disabled={gerandoArte !== null || !carregou}
          >
            {gerandoArte === "video" ? "Gravando..." : "Vídeo animado"}
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  /* Valor da multa por item, na altura dos botões do cabeçalho; a explicação abre no "?" */
  .multa {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 4px 0 14px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  .multa-rotulo {
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  /* O círculo é pequeno, mas a área de toque tem 36 px */
  .multa-ajuda {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    background: transparent;
    border: 0;
    border-radius: var(--raio);
    color: var(--tinta-suave);
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1;
    cursor: pointer;
  }

  .multa-ajuda::before {
    content: "";
    position: absolute;
    width: 22px;
    height: 22px;
    border: 1px solid currentColor;
    border-radius: 50%;
  }

  .multa-ajuda:hover,
  .multa-ajuda[aria-expanded="true"] {
    color: var(--tinta);
  }

  /* Explicação aberta ao clicar no "?"; fica sobre a página, sem empurrar o conteúdo */
  .multa-explicacao {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 9;
    width: min(420px, calc(100vw - 32px));
    display: grid;
    gap: 14px;
    padding: 16px;
    background: var(--superficie);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
    box-shadow: 0 8px 20px rgb(0 0 0 / 0.18);
    color: var(--tinta);
  }

  /* Botões da arte para o WhatsApp, lado a lado e dividindo a largura do painel */
  .multa-acoes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--borda);
  }

  .multa-texto {
    margin: 0;
    font-size: 0.92rem;
    line-height: 1.45;
  }

  .multa-total {
    display: grid;
    gap: 2px;
  }

  .multa-total-rotulo {
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 0.85rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--tinta-suave);
  }

  .multa-total-valor {
    font-family: var(--fonte-codigo);
    font-size: clamp(1.2rem, 4.5vw, 1.6rem);
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }

  .multa-corpo {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 16px;
    align-items: center;
  }

  /* Termômetro: o tubo sobe com o nível de multa em aberto; a base é faltante e o topo é troca */
  .termometro {
    display: grid;
    justify-items: start;
    gap: 4px;
  }

  .termometro-legenda {
    font-size: 0.78rem;
    color: var(--tinta-suave);
    text-align: center;
    white-space: nowrap;
  }

  .multa-linha {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    font-size: 0.92rem;
  }

  .multa-nome {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
  }

  .multa-cor {
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }

  .multa-valor-linha {
    display: block;
    color: var(--tinta-suave);
    font-family: var(--fonte-codigo);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }

  /* Caixa de multas tratadas: verde, para mostrar o que já foi resolvido */
  .cor-ok {
    background: var(--ok);
  }

  .falta-cor {
    background: var(--falta);
  }

  .atencao-cor {
    background: var(--atencao);
  }

  .multa-valor {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .nota {
    font-size: 0.85rem;
    color: var(--tinta-suave);
  }

  /* Em telas largas o bloco fica à direita da página: a explicação abre para a esquerda */
  @media (min-width: 1000px) {
    .multa-explicacao {
      right: 0;
      left: auto;
    }
  }
</style>
