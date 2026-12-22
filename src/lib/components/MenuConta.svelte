<script lang="ts">
  import { fecharFora } from "../actions/fecharFora";
  import { instalacao, instalarApp } from "../pwa.svelte";
  import { podeEditar, sessao } from "../sessao.svelte";

  interface Props {
    sair: () => void;
  }

  let { sair }: Props = $props();

  let aberto = $state(false);

  const nome = $derived(sessao.usuario?.nome ?? "");
  // Primeira letra do primeiro e do último nome.
  const iniciais = $derived.by(() => {
    const partes = nome.trim().split(/\s+/).filter(Boolean);
    const letras = [partes[0], partes.length > 1 ? partes[partes.length - 1] : ""];
    return letras.map((parte) => (parte ?? "").charAt(0)).join("").toUpperCase();
  });
  const perfil = $derived(sessao.usuario?.proprietario ? "Proprietário" : podeEditar() ? "Administrador" : "Somente consulta");

  function instalar() {
    aberto = false;
    void instalarApp();
  }
</script>

<div class="conta" use:fecharFora={() => (aberto = false)}>
  <button type="button" class="abrir" aria-expanded={aberto} aria-label={`Sua conta: ${nome}, ${perfil}`} onclick={() => (aberto = !aberto)}>
    <span class="iniciais" aria-hidden="true">{iniciais}</span>
    <span class="quem">
      <span class="nome">{nome}</span>
      <span class="perfil">{perfil}</span>
    </span>
    <svg class="abre" class:virada={aberto} viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 7.5 10 12.5l5-5" />
    </svg>
  </button>

  {#if aberto}
    <div class="menu">
      <div class="dados">
        <strong>{nome}</strong>
        <span>{sessao.usuario?.login}</span>
        <span>{podeEditar() ? perfil : "Somente consulta: seu perfil não altera dados."}</span>
      </div>
      {#if instalacao.disponivel}
        <button type="button" onclick={instalar}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3.5v11.5M7.5 10.8 12 15.3l4.5-4.5M4.5 19.5h15" />
          </svg>
          Instalar app
        </button>
      {/if}
      <button type="button" onclick={sair}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 4H6.5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2H14M10 12h10.5M16.8 8l4 4-4 4" />
        </svg>
        Sair
      </button>
    </div>
  {/if}
</div>

<style>
  .conta {
    position: relative;
  }

  .abrir {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 4px 10px 4px 5px;
    background: none;
    border: 0;
    border-radius: 12px;
    color: var(--topo-texto);
    text-align: left;
    transition: background-color 160ms ease;
  }

  .abrir:hover,
  .abrir[aria-expanded="true"] {
    background: var(--topo-realce);
  }

  .iniciais {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    background: var(--topo-destaque);
    border-radius: 10px;
    color: #0d1116;
    font-family: var(--fonte-titulo);
    font-weight: 700;
    font-size: 1.02rem;
    letter-spacing: 0.02em;
  }

  .quem {
    display: grid;
    line-height: 1.25;
  }

  .nome {
    max-width: 170px;
    overflow: hidden;
    font-size: 0.93rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .perfil {
    color: var(--topo-suave);
    font-size: 0.8rem;
  }

  .abre {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--topo-suave);
    transition: transform 220ms var(--ease-saida);
  }

  .abre.virada {
    transform: rotate(180deg);
  }

  .menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    width: 260px;
    padding: 6px;
    background: var(--superficie-elevada);
    border: 1px solid var(--borda-forte);
    border-radius: 12px;
    box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.5);
    color: var(--tinta);
    animation: abrir-menu 220ms var(--ease-saida);
  }

  @keyframes abrir-menu {
    from {
      clip-path: inset(0 0 40% 0 round 12px);
      transform: translateY(-6px);
    }

    to {
      clip-path: inset(-40px -40px -60px -40px round 12px);
      transform: none;
    }
  }

  .dados {
    display: grid;
    padding: 8px 10px 12px;
    margin-bottom: 6px;
    border-bottom: 1px solid var(--borda);
    overflow-wrap: anywhere;
  }

  .dados span {
    color: var(--tinta-suave);
    font-size: 0.9rem;
  }

  .menu button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    background: none;
    border: 0;
    border-radius: 8px;
    font-weight: 600;
    text-align: left;
    transition: background-color 160ms ease;
  }

  .menu button:hover {
    background: var(--primaria-suave);
  }

  .menu svg {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--tinta-suave);
  }

  /* Sem espaço para o nome, ficam as iniciais: ele aparece no menu */
  @media (max-width: 1240px) {
    .quem,
    .abre {
      display: none;
    }

    .abrir {
      padding: 4px;
    }
  }
</style>
