<script lang="ts">
  import { gsap } from "gsap";
  import { onMount } from "svelte";
  import Materiais from "./lib/components/Materiais.svelte";
  import Blitzes from "./lib/components/Blitzes.svelte";
  import Dashboard from "./lib/components/Dashboard.svelte";
  import Equipes from "./lib/components/Equipes.svelte";
  import Usuarios from "./lib/components/Usuarios.svelte";
  import Controle from "./lib/components/Controle.svelte";
  import Estoque from "./lib/components/Estoque.svelte";
  import Compras from "./lib/components/Compras.svelte";
  import BarraCarregando from "./lib/components/BarraCarregando.svelte";
  import Avisos from "./lib/components/Avisos.svelte";
  import Login from "./lib/components/Login.svelte";
  import IconeAba from "./lib/components/IconeAba.svelte";
  import IconeTema from "./lib/components/IconeTema.svelte";
  import MenuConta from "./lib/components/MenuConta.svelte";
  import SinalPrioridade from "./lib/components/SinalPrioridade.svelte";
  import { api, ErroSemConexao } from "./lib/api";
  import { instalacao, instalarApp, limparDadosGuardados } from "./lib/pwa.svelte";
  import { deslizarPainel, reduzirMovimento } from "./lib/actions/animar";
  import { definirUsuario, encerrarSessaoLocal, lerUsuarioGuardado, sessao } from "./lib/sessao.svelte";
  import { alternarTema, tema } from "./lib/tema.svelte";
  import { guardarEstado, lerEstado } from "./lib/estado";
  import { estoque } from "./lib/estoque.svelte";
  import type { AlvoControle } from "./lib/tipos";
  import { carregarGrupos } from "./lib/grupos.svelte";
  import { carregarPrioridade, prioridade } from "./lib/prioridade.svelte";

  type Aba = "materiais" | "blitzes" | "dashboard" | "equipes" | "controle" | "usuarios" | "estoque" | "compras";

  // No celular, a barra de abas usa o rótulo curto.
  const abasComuns: { id: Aba; rotulo: string; curto: string }[] = [
    { id: "dashboard", rotulo: "Dashboard", curto: "Início" },
    { id: "blitzes", rotulo: "Blitzes", curto: "Blitzes" },
    { id: "controle", rotulo: "Controle", curto: "Controle" },
    { id: "materiais", rotulo: "Materiais", curto: "Materiais" },
    { id: "equipes", rotulo: "Equipes", curto: "Equipes" },
  ];

  // O painel tem duas áreas, e a seta da barra troca de uma para a outra. A do estoque é só do proprietário.
  type Area = "blitz" | "estoque";
  const abasDoEstoque: typeof abasComuns = [
    { id: "estoque", rotulo: "Estoque", curto: "Estoque" },
    { id: "compras", rotulo: "Compras", curto: "Compras" },
  ];
  const areaDe = (id: Aba): Area => (abasDoEstoque.some((item) => item.id === id) ? "estoque" : "blitz");
  const soDoProprietario = (id: Aba) => id === "usuarios" || areaDe(id) === "estoque";

  // A blitz de campo é registrada no app de campo (/campo/). Este painel é de consulta e gestão: abre no dashboard,
  // ou na aba onde o usuário estava quando a página foi recarregada.
  const abasValidas: Aba[] = ["materiais", "blitzes", "dashboard", "equipes", "controle", "usuarios", "estoque", "compras"];
  const abaSalva = lerEstado("aba", { aba: "dashboard" as string });
  let aba = $state<Aba>(abasValidas.includes(abaSalva.aba as Aba) ? (abaSalva.aba as Aba) : "dashboard");

  // A aba Usuários só existe para o proprietário. O servidor também recusa quem não for.
  const abas = $derived(
    areaDe(aba) === "estoque"
      ? abasDoEstoque
      : sessao.usuario?.proprietario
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

  const area = $derived(areaDe(aba));

  // A seta volta para a aba em que cada área estava.
  const ultimaAba = lerEstado("areas", { blitz: "dashboard" as string, estoque: "estoque" as string });

  function trocarArea() {
    const outra: Area = area === "estoque" ? "blitz" : "estoque";
    const destino = ultimaAba[outra] as Aba;
    irPara(abasValidas.includes(destino) && areaDe(destino) === outra ? destino : outra === "estoque" ? "estoque" : "dashboard");
  }

  // Posição de rolagem de cada aba. Ao recarregar, a página volta para a rolagem da aba atual.
  const rolagens = lerEstado("rolagem", {
    dashboard: 0,
    blitzes: 0,
    controle: 0,
    materiais: 0,
    equipes: 0,
    usuarios: 0,
    estoque: 0,
    compras: 0,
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

  // Com a página rolada, o topo ganha sombra e se separa do conteúdo que passa por baixo.
  let rolado = $state(false);

  function aoRolar() {
    rolado = window.scrollY > 4;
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

  // Ao entrar, volta à aba e à rolagem em que o usuário estava. Só as abas de proprietário exigem o perfil.
  $effect(() => {
    if (sessao.estado !== "entrou") return;
    if (soDoProprietario(aba) && !sessao.usuario?.proprietario) aba = "dashboard";
    if (!rolagemRestaurada) {
      rolagemRestaurada = true;
      restaurarRolagem(rolagens[aba]);
      // Grupos das equipes (SPOT) para os selos das telas.
      void carregarGrupos();
      // O Dashboard e o Controle já trazem o alerta de prioridade junto com os dados deles.
      if (aba !== "dashboard" && aba !== "controle") void carregarPrioridade();
    }
  });

  $effect(() => {
    guardarEstado("aba", { aba });
    ultimaAba[area] = aba;
    guardarEstado("areas", ultimaAba);
  });

  async function sair() {
    try {
      await api.sair();
    } finally {
      await limparDadosGuardados();
      estoque.limpar();
      encerrarSessaoLocal();
    }
  }

  // Os painéis ficam montados para preservar o formulário ao trocar de aba.
  // Cada troca desliza na direção da aba nova, e o indicador acompanha a aba ativa.
  $effect(() => {
    // A área do estoque fica à direita da outra.
    const posicao = abas.findIndex((item) => item.id === aba) + (area === "estoque" ? 100 : 0);
    const painel = document.querySelector<HTMLElement>(`[data-aba="${aba}"]`);
    if (painel && !primeiraPintura) {
      deslizarPainel(painel, posicao >= posicaoAnterior ? 1 : -1);
    }
    posicaoAnterior = posicao;
    primeiraPintura = false;
  });

  // O realce fica sob a aba ativa: desliza na troca e só se ajusta quando a barra muda de tamanho (janela, fonte carregada).
  function moverIndicador(animado: boolean) {
    const botao = listaAbas?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!botao || !indicador) return;
    const destino = { x: botao.offsetLeft, width: botao.offsetWidth };
    if (!animado || reduzirMovimento()) {
      gsap.killTweensOf(indicador);
      gsap.set(indicador, destino);
      return;
    }
    gsap.to(indicador, { ...destino, duration: 0.6, ease: "expo.out", overwrite: true });
  }

  let abaIndicada: Aba | null = null;

  $effect(() => {
    // Ao trocar de área as abas são outras: o realce já aparece no lugar.
    const animado = abaIndicada !== null && abaIndicada !== aba && areaDe(abaIndicada) === area;
    abaIndicada = aba;
    moverIndicador(animado);
  });

  $effect(() => {
    if (!listaAbas) return;
    const observador = new ResizeObserver(() => moverIndicador(false));
    observador.observe(listaAbas);
    return () => observador.disconnect();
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

{#snippet setaDeArea()}
  <button
    type="button"
    class="trocar-area"
    onclick={trocarArea}
    aria-label={area === "estoque" ? "Voltar às blitzes" : "Ir para o estoque"}
    title={area === "estoque" ? "Voltar às blitzes" : "Ir para o estoque"}
  >
    <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d={area === "estoque" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"} />
    </svg>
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
  <header class="topo" class:rolado>
    <div class="topo-interno">
      <div class="marca">
        <img class="simbolo" src="/icons/cgb.png" width="396" height="596" alt="CGB" />
        <span class="marca-sigla">PAES</span>
        <span class="marca-nome">Programa de Acompanhamento de Equipamento de Segurança</span>
      </div>

      <div class="navegacao" class:com-seta={sessao.usuario?.proprietario} class:no-estoque={area === "estoque"}>
        {#if sessao.usuario?.proprietario}{@render setaDeArea()}{/if}
        <div class="abas" role="tablist" aria-label={area === "estoque" ? "Seções do estoque" : "Seções"} bind:this={listaAbas}>
          <span class="indicador" bind:this={indicador} aria-hidden="true"></span>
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
              <IconeAba nome={item.id} />
              {#if item.id === "controle" && (prioridade.alerta?.itens ?? 0) > 0}
                <span class="sinal" title={`${prioridade.alerta?.itens} de prioridade em aberto`}><SinalPrioridade /></span>
              {/if}
              <span class="rotulo-longo">{item.rotulo}</span>
              <span class="rotulo-curto">{item.curto}</span>
            </button>
          {/each}
        </div>
      </div>

      <div class="comandos">
        {@render botaoTema()}
        <MenuConta {sair} />
      </div>
    </div>
  </header>

  <main class="conteudo">
    <div data-aba="dashboard" id="painel-dashboard" role="tabpanel" aria-labelledby="aba-dashboard" class:oculto={aba !== "dashboard"}>
      <Dashboard ativo={aba === "dashboard"} {abrirControle} />
    </div>
    <div data-aba="blitzes" id="painel-blitzes" role="tabpanel" aria-labelledby="aba-blitzes" class:oculto={aba !== "blitzes"}>
      <Blitzes ativo={aba === "blitzes"} {abrirControle} />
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
      <div data-aba="estoque" id="painel-estoque" role="tabpanel" aria-labelledby="aba-estoque" class:oculto={aba !== "estoque"}>
        <Estoque ativo={aba === "estoque"} />
      </div>
      <div data-aba="compras" id="painel-compras" role="tabpanel" aria-labelledby="aba-compras" class:oculto={aba !== "compras"}>
        <Compras ativo={aba === "compras"} />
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
    background: linear-gradient(color-mix(in srgb, var(--topo-fundo) 94%, white), var(--topo-fundo));
    color: var(--topo-texto);
    border-bottom: 1px solid var(--topo-borda);
    transition: box-shadow 240ms ease;
  }

  .topo.rolado {
    box-shadow: 0 10px 28px -10px rgba(0, 0, 0, 0.55);
  }

  /* As laterais têm a mesma largura, então as abas ficam no centro da tela */
  .topo-interno {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 20px;
    max-width: 1680px;
    min-height: var(--altura-topo);
    margin: 0 auto;
    padding: 0 16px;
  }

  .marca {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .marca-sigla {
    font-family: var(--fonte-titulo);
    font-weight: 700;
    font-size: 1.75rem;
    line-height: 1;
    letter-spacing: 0.04em;
  }

  .marca-nome {
    max-width: 230px;
    color: var(--topo-suave);
    font-size: 0.86rem;
    line-height: 1.3;
    text-wrap: balance;
  }

  .comandos {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  /* Trilho das abas, com o realce que desliza até a aba ativa */
  .abas {
    position: relative;
    display: flex;
    padding: 4px;
    background: color-mix(in srgb, black 28%, var(--topo-fundo));
    border-radius: 14px;
    box-shadow: inset 0 0 0 1px var(--topo-borda);
  }

  .aba {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 15px 0 12px;
    background: none;
    border: 0;
    border-radius: 10px;
    color: var(--topo-suave);
    font-weight: 600;
    font-size: 0.97rem;
    white-space: nowrap;
    transition: color 180ms ease;
  }

  .aba:hover,
  .aba.ativa {
    color: var(--topo-texto);
  }

  .aba :global(svg) {
    transition: color 180ms ease;
  }

  .aba.ativa :global(svg) {
    color: var(--topo-destaque);
  }

  /* Pendência de prioridade em aberto, à vista de qualquer aba */
  .sinal {
    order: 1;
    display: grid;
  }

  .aba .sinal :global(svg) {
    display: block;
    width: 18px;
    height: 18px;
  }

  .topo :global(button:focus-visible) {
    outline-color: var(--topo-destaque);
  }

  .indicador {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 0;
    width: 0;
    background: color-mix(in srgb, var(--topo-fundo) 84%, white);
    border-radius: 10px;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.12),
      0 4px 10px -2px rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }

  /* Abas e, para o proprietário, a seta que troca de área: à direita nas blitzes, à esquerda no estoque. */
  .navegacao {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .navegacao:not(.no-estoque) .trocar-area {
    order: 1;
  }

  /* Do outro lado das abas fica o mesmo espaço da seta, para elas continuarem no centro */
  .com-seta::after {
    content: "";
    order: -1;
    width: 44px;
  }

  .com-seta.no-estoque::after {
    order: 1;
  }

  .no-estoque .aba {
    animation: chegar-aba 420ms var(--ease-saida) backwards;
  }

  .no-estoque .aba + .aba {
    animation-delay: 50ms;
  }

  @keyframes chegar-aba {
    from {
      transform: translateX(28px);
      opacity: 0;
    }
  }

  .trocar-area {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 12px;
    color: var(--topo-destaque);
    transition: background-color 160ms ease, transform 260ms var(--ease-saida);
  }

  .trocar-area svg {
    width: 22px;
    height: 22px;
    transition: transform 260ms var(--ease-saida);
  }

  .trocar-area:hover {
    background: var(--topo-realce);
  }

  .trocar-area:hover svg {
    transform: translateX(3px);
  }

  .no-estoque .trocar-area:hover svg {
    transform: translateX(-3px);
  }

  .alternar-tema {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 12px;
    color: var(--topo-suave);
    transition: background-color 160ms ease, color 160ms ease;
  }

  .alternar-tema:hover {
    background: var(--topo-realce);
    color: var(--topo-texto);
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

  .conteudo {
    max-width: 1680px;
    margin: 0 auto;
    padding: 16px 16px 40px;
  }

  .rotulo-curto {
    display: none;
  }

  @media (max-width: 1500px) {
    .marca-nome {
      display: none;
    }
  }

  /* Tablet e janela estreita: só os nomes, sem ícones */
  @media (max-width: 1000px) {
    .topo-interno {
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: 12px;
    }

    .navegacao {
      justify-self: center;
    }

    .com-seta::after {
      display: none;
    }

    .aba {
      padding: 0 11px;
    }

    .aba :global(svg) {
      display: none;
    }
  }

  @media (max-width: 800px) {
    .topo-interno {
      gap: 8px;
      padding: 0 10px;
    }

    .aba {
      padding: 0 5px;
      font-size: 0.88rem;
    }

    .navegacao {
      gap: 0;
    }

    .trocar-area {
      width: 36px;
    }
  }

  @media (max-width: 640px) {
    /* Cabeçalho em uma linha: marca à esquerda, tema e conta à direita. */
    .topo-interno {
      grid-template-columns: 1fr auto auto;
      padding: 0 12px;
    }

    .marca {
      gap: 10px;
    }

    .trocar-area {
      width: 44px;
    }

    .marca-sigla {
      font-size: 1.5rem;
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
      justify-self: stretch;
      padding: 0 4px env(safe-area-inset-bottom);
      background: var(--topo-fundo);
      border-radius: 0;
      box-shadow: 0 -1px 0 var(--topo-borda), 0 -8px 20px -8px rgba(0, 0, 0, 0.4);
    }

    .aba {
      flex-direction: column;
      justify-content: center;
      gap: 5px;
      min-height: 62px;
      padding: 4px 0;
      font-size: 0.78rem;
      line-height: 1.1;
    }

    .aba :global(svg) {
      display: block;
      width: 22px;
      height: 22px;
    }

    .rotulo-longo {
      display: none;
    }

    .rotulo-curto {
      display: inline;
    }

    .aba .sinal {
      position: absolute;
      top: 5px;
      left: calc(50% + 7px);
    }

    /* Só atrás do ícone */
    .indicador {
      top: 6px;
      bottom: auto;
      height: 30px;
      padding: 0 6px;
      border-radius: 16px;
      background-clip: content-box;
      box-shadow: none;
    }

    .conteudo {
      padding: 16px 12px calc(96px + env(safe-area-inset-bottom));
    }
  }
</style>
