<script lang="ts">
  interface Props {
    nome: "dashboard" | "blitzes" | "controle" | "materiais" | "equipes" | "usuarios" | "estoque" | "compras";
  }

  let { nome }: Props = $props();
</script>

<!-- Ícones das seções, todos com o mesmo traço. -->
<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  {#if nome === "dashboard"}
    <!-- Mostrador -->
    <path d="M4.6 18.5a9 9 0 1 1 14.8 0" />
    <path d="m12 14.5 4-5" />
    <circle cx="12" cy="14.5" r="1.4" />
  {:else if nome === "blitzes"}
    <!-- Prancheta conferida -->
    <path d="M8.5 4.8H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6.8a2 2 0 0 0-2-2h-1.5" />
    <rect x="8.5" y="3" width="7" height="3.6" rx="1.2" />
    <path d="m8.8 13.8 2.3 2.3 4.2-4.6" />
  {:else if nome === "controle"}
    <!-- Lista de itens a resolver -->
    <path d="m3.5 6.2 1.5 1.5 2.7-3M3.5 13l1.5 1.5 2.7-3" />
    <path d="M11.5 6.5h9M11.5 13h9M11.5 19.5h9" />
    <circle cx="5.4" cy="19.5" r="1.3" />
  {:else if nome === "materiais"}
    <!-- Capacete -->
    <path d="M4.5 16v-1.5a7.5 7.5 0 0 1 15 0V16" />
    <path d="M9.7 12V6.6a1 1 0 0 1 1-1h2.6a1 1 0 0 1 1 1V12" />
    <rect x="2.5" y="16" width="19" height="3.4" rx="1.2" />
  {:else if nome === "equipes"}
    <!-- Grupo -->
    <circle cx="9" cy="8.2" r="3.4" />
    <path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0" />
    <path d="M15.8 5.1a3.4 3.4 0 0 1 0 6.2M18 14.3a6.2 6.2 0 0 1 3.2 5.2" />
  {:else if nome === "estoque"}
    <!-- Caixa -->
    <path d="M12 3 3.8 7.4v9.2L12 21l8.2-4.4V7.4z" />
    <path d="M3.8 7.4 12 11.8l8.2-4.4M12 11.8V21M7.9 5.2l8.2 4.4" />
  {:else if nome === "compras"}
    <!-- Carrinho -->
    <path d="M2.8 4h2.6l2.3 11.2h10.2L20.4 7H6.1" />
    <circle cx="9" cy="19.3" r="1.5" />
    <circle cx="16.8" cy="19.3" r="1.5" />
  {:else}
    <!-- Crachá -->
    <rect x="3" y="5" width="18" height="14.5" rx="2.2" />
    <circle cx="8.7" cy="11" r="2.1" />
    <path d="M5.6 16.2a3.2 3.2 0 0 1 6.2 0M14.8 10h3.2M14.8 14h3.2" />
  {/if}
</svg>

<style>
  svg {
    flex: none;
    width: 20px;
    height: 20px;
  }
</style>
