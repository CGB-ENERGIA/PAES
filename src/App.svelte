<script lang="ts">
  import { gsap } from "gsap";
  import { onMount } from "svelte";
  import Materiais from "./lib/components/Materiais.svelte";
  import Blitzes from "./lib/components/Blitzes.svelte";
  import Dashboard from "./lib/components/Dashboard.svelte";
  import Equipes from "./lib/components/Equipes.svelte";
  import Usuarios from "./lib/components/Usuarios.svelte";
  import Controle from "./lib/components/Controle.svelte";
  import BarraCarregando from "./lib/components/BarraCarregando.svelte";
  import Avisos from "./lib/components/Avisos.svelte";
  import Login from "./lib/components/Login.svelte";
  import IconeTema from "./lib/components/IconeTema.svelte";
  import { api, ErroSemConexao } from "./lib/api";
  import { instalacao, instalarApp, limparDadosGuardados } from "./lib/pwa.svelte";
  import { deslizarPainel, reduzirMovimento } from "./lib/actions/animar";
  import { definirUsuario, encerrarSessaoLocal, lerUsuarioGuardado, podeEditar, sessao } from "./lib/sessao.svelte";
  import { alternarTema, tema } from "./lib/tema.svelte";
  import { guardarEstado, lerEstado } from "./lib/estado";
  import type { AlvoControle } from "./lib/tipos";
  import { carregarGrupos } from "./lib/grupos.svelte";

  type Aba = "materiais" | "blitzes" | "dashboard" | "equipes" | "controle" | "usuarios";

  // No celular, a barra de abas usa o rótulo curto.
  const abasComuns: { id: Aba; rotulo: string; curto: string }[] = [
    { id: "dashboard", rotulo: "Dashboard", curto: "Início" },
    { id: "blitzes", rotulo: "Blitzes", curto: "Blitzes" },
    { id: "controle", rotulo: "Controle", curto: "Controle" },
    { id: "materiais", rotulo: "Materiais", curto: "Materiais" },
    { id: "equipes", rotulo: "Equipes", curto: "Equipes" },
  ];

  // A aba Usuários só existe para o proprietário. O servidor também recusa quem não for.
  const abas = $derived(
    sessao.usuario?.proprietario
      ? [...abasComuns, { id: "usuarios" as Aba, rotulo: "Usuários", curto: "Usuários" }]
      : abasComuns,
  );

  // Setas esquerda e direita trocam de aba, como em qualquer barra de abas.
  function navegarAbas(evento: KeyboardEvent) {
    const atual = abas.findIndex((item) => item.id === aba);
    let proxima = atual;
    if (evento.key === "ArrowRight") proxima = (atual + 1) % abas.length;
    else if (evento.key === "ArrowLeft") proxima = (atual - 1 + abas.length) % abas.length;
    else return;
    evento.preventDefault();
    irPara(abas[proxima].id);
    document.getElementById(`aba-${aba}`)?.focus();
  }

  // A blitz de campo é registrada no app de campo (/campo/). Este painel é de consulta e gestão: abre no dashboard,
  // ou na aba onde o usuário estava quando a página foi recarregada.
  const abasValidas: Aba[] = ["materiais", "blitzes", "dashboard", "equipes", "controle", "usuarios"];
  const abaSalva = lerEstado("aba", { aba: "dashboard" as string });
  let aba = $state<Aba>(abasValidas.includes(abaSalva.aba as Aba) ? (abaSalva.aba as Aba) : "dashboard");

  // Posição de rolagem de cada aba. Ao recarregar, a página volta para a rolagem da aba atual.
  const rolagens = lerEstado("rolagem", {
    dashboard: 0,
    blitzes: 0,
    controle: 0,
    materiais: 0,
    equipes: 0,
    usuarios: 0,
  });
  let rolagemRestaurada = false;
  // Cancela a restauração em curso. Enquanto existir, a rolagem não é gravada, para não salvar valores intermediários.
  let cancelarRestauracao: (() => void) | null = null;
  let rafRolagem = 0;

  function salvarRolagem() {
    if (cancelarRestauracao || sessao.estado !== "entrou") return;
    rolagens[aba] = Math.round(window.scrollY);
    guardarEstado("rolagem", rolagens);
  }

  function aoRolar() {
    if (rafRolagem) return;
    rafRolagem = requestAnimationFrame(() => {
      rafRolagem = 0;
      salvarRolagem();
    });
  }

  // O conteúdo chega depois da troca de aba (dados da API), então a rolagem é reaplicada enquanto a página cresce.
  // A tentativa termina em 5 s ou quando o usuário rola ou toca por conta própria.
  function restaurarRolagem(y: number) {
    cancelarRestauracao?.();
    if (y <= 0) {
      window.scrollTo(0, 0);
      return;
    }
    const observador = new ResizeObserver(() => window.scrollTo(0, y));
    const eventos = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const encerrar = () => {
      observador.disconnect();
      clearTimeout(limite);
      for (const evento of eventos) window.removeEventListener(evento, encerrar);
      cancelarRestauracao = null;
    };
    const limite = setTimeout(encerrar, 5000);
    for (const evento of eventos) window.addEventListener(evento, encerrar, { passive: true });
    cancelarRestauracao = encerrar;
    observador.observe(document.documentElement);
    window.scrollTo(0, y);
  }

  // Troca de aba: guarda a rolagem da aba que sai e volta à rolagem salva da que entra.
  function irPara(destino: Aba) {
    if (destino === aba) return;
    salvarRolagem();
    aba = destino;
    restaurarRolagem(rolagens[destino]);
  }

  // Atalho de outra aba para uma equipe ou um material no Controle, que abre do começo da página.
  let alvoControle = $state.raw<AlvoControle | null>(null);

  function abrirControle(alvo: AlvoControle) {
    alvoControle = { ...alvo };
    rolagens.controle = 0;
    irPara("controle");
  }
  let listaAbas: HTMLElement | undefined = $state();
  let indicador: HTMLElement | undefined = $state();
  let posicaoAnterior = 0;
  let primeiraPintura = true;

  onMount(() => {
    // A rolagem é restaurada pelo app, e não pelo navegador, que a aplicaria antes do conteúdo existir.
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.addEventListener("scroll", aoRolar, { passive: true });
    window.addEventListener("pagehide", salvarRolagem);

    api
      .eu()
      .then(definirUsuario)
      .catch((falha) => {
        // Sem conexão, o app abre com o último usuário guardado; as blitz ficam na fila do celular.
        const guardado = falha instanceof ErroSemConexao ? lerUsuarioGuardado() : null;
        if (guardado) definirUsuario(guardado);
        else encerrarSessaoLocal();
      });

    return () => {
      window.removeEventListener("scroll", aoRolar);
      window.removeEventListener("pagehide", salvarRolagem);
    };
  });

  // Ao entrar, volta à aba e à rolagem em que o usuário estava. Só a aba de proprietário exige o perfil.
  $effect(() => {
    if (sessao.estado !== "entrou") return;
    if (aba === "usuarios" && !sessao.usuario?.proprietario) aba = "dashboard";
    if (!rolagemRestaurada) {
      rolagemRestaurada = true;
      restaurarRolagem(rolagens[aba]);
      // Grupos das equipes (SPOT) para os selos das telas.
      void carregarGrupos();
    }
  });

  $effect(() => {
    guardarEstado("aba", { aba });
  });

  async function sair() {
    try {
      await api.sair();
    } finally {
      await limparDadosGuardados();
      encerrarSessaoLocal();
    }
  }

  // Os painéis ficam montados para preservar o formulário ao trocar de aba.
  // Cada troca desliza na direção da aba nova, e o indicador acompanha a aba ativa.
  $effect(() => {
    const posicao = abas.findIndex((item) => item.id === aba);
    const painel = document.querySelector<HTMLElement>(`[data-aba="${aba}"]`);
    if (painel && !primeiraPintura) {
      deslizarPainel(painel, posicao >= posicaoAnterior ? 1 : -1);
    }
    posicaoAnterior = posicao;
    primeiraPintura = false;
  });

  $effect(() => {
    void aba;
    const botao = listaAbas?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!botao || !indicador) return;
    const destino = { x: botao.offsetLeft, width: botao.offsetWidth };
    if (reduzirMovimento()) {
      gsap.set(indicador, destino);
      return;
    }
    gsap.to(indicador, { ...destino, duration: 0.6, ease: "expo.out" });
  });
</script>

{#snippet botaoTema()}
  <button
    type="button"
    class="alternar-tema"
    onclick={alternarTema}
    aria-label={tema.atual === "escuro" ? "Ativar tema claro" : "Ativar tema escuro"}
    title={tema.atual === "escuro" ? "Tema claro" : "Tema escuro"}
  >
    <IconeTema />
  </button>
{/snippet}

{#if sessao.estado === "carregando"}
  <div class="carregando" aria-busy="true" aria-label="Carregando"></div>
{:else if sessao.estado === "saiu"}
  <Login aoEntrar={definirUsuario} />
  {#if instalacao.disponivel}
    <button type="button" class="instalar instalar-login" onclick={instalarApp}>Instalar app</button>
  {/if}
{:else}
  <header class="topo">
    <div class="topo-interno">
      <div class="marca">
        <span class="marca-sigla">PAES</span>
        <span class="marca-nome">Programa de Acompanhamento de Equipamento de Segurança</span>
      </div>

      <div class="comandos">
        <div class="abas" role="tablist" aria-label="Seções" bind:this={listaAbas}>
          {#each abas as item (item.id)}
            <button
              type="button"
              role="tab"
              id={`aba-${item.id}`}
              aria-controls={`painel-${item.id}`}
              class="aba"
              class:ativa={aba === item.id}
              aria-selected={aba === item.id}
              tabindex={aba === item.id ? 0 : -1}
              onclick={() => irPara(item.id)}
              onkeydown={navegarAbas}
            >
              <span class="rotulo-longo">{item.rotulo}</span>
              <span class="rotulo-curto">{item.curto}</span>
            </button>
          {/each}
          <span class="indicador" bind:this={indicador} aria-hidden="true"></span>
        </div>

        {#if instalacao.disponivel}
          <button type="button" class="instalar" onclick={instalarApp}>Instalar app</button>
        {/if}

        {@render botaoTema()}

        <div class="sessao">
          {#if !podeEditar()}
            <span class="chip modo-consulta" title="Seu perfil permite consultar, não alterar.">Somente consulta</span>
          {/if}
          <span class="usuario" title={sessao.usuario?.login}>{sessao.usuario?.nome}</span>
          <button type="button" class="sair" onclick={sair}>Sair</button>
        </div>
      </div>
    </div>
  </header>

  <main class="conteudo">
    <div data-aba="dashboard" id="painel-dashboard" role="tabpanel" aria-labelledby="aba-dashboard" class:oculto={aba !== "dashboard"}>
      <Dashboard ativo={aba === "dashboard"} {abrirControle} />
    </div>
    <div data-aba="blitzes" id="painel-blitzes" role="tabpanel" aria-labelledby="aba-blitzes" class:oculto={aba !== "blitzes"}>
      <Blitzes ativo={aba === "blitzes"} />
    </div>
    <div data-aba="controle" id="painel-controle" role="tabpanel" aria-labelledby="aba-controle" class:oculto={aba !== "controle"}>
      <Controle ativo={aba === "controle"} alvo={alvoControle} />
    </div>
    <div data-aba="materiais" id="painel-materiais" role="tabpanel" aria-labelledby="aba-materiais" class:oculto={aba !== "materiais"}>
      <Materiais ativo={aba === "materiais"} />
    </div>
    <div data-aba="equipes" id="painel-equipes" role="tabpanel" aria-labelledby="aba-equipes" class:oculto={aba !== "equipes"}>
      <Equipes ativo={aba === "equipes"} />
    </div>
    {#if sessao.usuario?.proprietario}
      <div data-aba="usuarios" id="painel-usuarios" role="tabpanel" aria-labelledby="aba-usuarios" class:oculto={aba !== "usuarios"}>
        <Usuarios ativo={aba === "usuarios"} />
      </div>
    {/if}
  </main>
{/if}

<BarraCarregando />
<Avisos />

<style>
  .carregando {
    min-height: 100dvh;
    background: var(--fundo);
  }

  .topo {
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--topo-fundo);
    color: var(--topo-texto);
    box-shadow: 0 1px 0 var(--topo-borda);
    transition: background-color 180ms ease;
  }

  .topo-interno {
    max-width: 1680px;
    margin: 0 auto;
    padding: 0 20px;
    min-height: 60px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    align-items: center;
    justify-content: space-between;
  }

  /* Sigla e nome por extenso lado a lado, com um fio separando; o nome quebra em duas linhas equilibradas */
  .marca {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 0;
  }

  .marca-sigla {
    font-family: var(--fonte-titulo);
    font-weight: 700;
    font-size: 1.75rem;
    line-height: 1;
    letter-spacing: 0.05em;
    color: var(--topo-texto);
  }

  .marca-nome {
    max-width: 250px;
    padding-left: 14px;
    border-left: 1px solid var(--topo-borda);
    font-size: 0.72rem;
    font-weight: 500;
    line-height: 1.35;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    text-wrap: balance;
    color: var(--topo-suave);
  }

  .comandos {
    display: flex;
    align-items: stretch;
    gap: 12px;
    align-self: stretch;
  }

  .abas {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-self: stretch;
  }

  /* Abas com formato de etiqueta de pasta: a ativa "assenta" sobre o painel */
  .aba {
    position: relative;
    background: transparent;
    border: 0;
    border-radius: 4px 4px 0 0;
    padding: 0 16px;
    min-height: 44px;
    color: var(--topo-suave);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    font-size: 1.02rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    transition: color 180ms ease, background-color 180ms ease;
  }

  .aba:hover {
    color: var(--topo-texto);
    background: color-mix(in srgb, var(--topo-texto) 8%, transparent);
  }

  .aba.ativa {
    color: var(--tinta);
    background: var(--fundo);
  }

  .aba:focus-visible {
    outline-color: var(--atencao);
  }

  /* Indicador deslizante: uma faixa azul no topo da aba ativa, animada pelo GSAP */
  .indicador {
    position: absolute;
    top: 0;
    left: 0;
    height: 3px;
    width: 0;
    background: var(--primaria);
    border-radius: 0 0 3px 3px;
    pointer-events: none;
  }

  .alternar-tema {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    align-self: center;
    padding: 0;
    background: transparent;
    border: 1px solid var(--topo-borda);
    border-radius: var(--raio);
    color: var(--topo-texto);
    transition: background-color 160ms ease, transform 160ms ease;
  }

  .alternar-tema:hover {
    background: color-mix(in srgb, var(--topo-texto) 10%, transparent);
  }

  .alternar-tema:active {
    transform: scale(0.96);
  }

  .modo-consulta {
    margin-right: 10px;
    white-space: nowrap;
  }

  .sessao {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-left: 12px;
    border-left: 1px solid var(--topo-borda);
  }

  .usuario {
    font-size: 0.9rem;
    color: var(--topo-suave);
    white-space: nowrap;
  }

  .sair {
    padding: 7px 12px;
    background: transparent;
    border: 1px solid var(--topo-borda);
    border-radius: var(--raio);
    color: var(--topo-texto);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    transition: background-color 160ms ease;
  }

  .instalar {
    padding: 7px 12px;
    background: var(--primaria);
    border: 1px solid var(--primaria);
    border-radius: var(--raio);
    color: var(--primaria-tinta);
    font-family: var(--fonte-titulo);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .instalar-login {
    position: fixed;
    top: 14px;
    left: 14px;
    z-index: 20;
  }

  .sair:hover {
    background: color-mix(in srgb, var(--topo-texto) 10%, transparent);
  }

  .conteudo {
    max-width: 1680px;
    margin: 0 auto;
    padding: 16px 16px 40px;
  }

  .rotulo-curto {
    display: none;
  }

  @media (max-width: 640px) {
    /* Cabeçalho em uma linha: marca à esquerda, tema e sair à direita. */
    .topo-interno {
      flex-wrap: nowrap;
      min-height: var(--altura-topo);
      padding: 0 12px;
      gap: 8px;
    }

    .marca {
      padding: 0;
    }

    .marca-nome {
      display: none;
    }

    .comandos {
      flex: 1;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .sessao {
      padding-left: 8px;
    }

    .sair {
      min-height: 44px;
      padding: 0 14px;
    }

    .alternar-tema {
      width: 44px;
      height: 44px;
    }

    /* No celular, as abas viram uma barra fixa no rodapé, ao alcance do polegar. */
    .abas {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 15;
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      background: var(--topo-fundo);
      border-top: 1px solid var(--topo-borda);
      padding-bottom: env(safe-area-inset-bottom);
    }

    .aba {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-height: 58px;
      padding: 6px 2px;
      border-radius: 0;
      font-size: 0.82rem;
      line-height: 1.1;
    }

    .aba.ativa {
      color: var(--topo-texto);
      background: transparent;
    }

    .rotulo-longo {
      display: none;
    }

    .rotulo-curto {
      display: inline;
    }

    .indicador {
      top: 0;
    }

    .usuario {
      display: none;
    }

    .conteudo {
      padding: 16px 12px calc(96px + env(safe-area-inset-bottom));
    }
  }
</style>
