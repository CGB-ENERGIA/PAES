<script lang="ts">
  import { grupoDaEquipe } from "../grupos.svelte";

  interface Props {
    // Prefixo da equipe; o selo só aparece se ela pertencer a um grupo.
    prefixo: string;
  }

  let { prefixo }: Props = $props();

  const grupo = $derived(grupoDaEquipe(prefixo));
</script>

{#if grupo}
  <span class="chip chip-grupo" title="Equipe do grupo {grupo}">{grupo}</span>
{/if}
