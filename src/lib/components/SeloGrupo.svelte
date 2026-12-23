<script lang="ts">
  import { grupoDaEquipe } from "../grupos.svelte";

  interface Props {
    // Prefixo da equipe; o selo só aparece se ela pertencer a um grupo.
    prefixo?: string;
    // Quem já tem o cadastro da equipe na mão passa o grupo direto.
    grupo?: string | null;
  }

  let { prefixo = "", grupo: informado }: Props = $props();

  const grupo = $derived(informado === undefined ? grupoDaEquipe(prefixo) : informado);
</script>

{#if grupo}
  <span class="chip" class:chip-grupo={grupo === "SPOT"} class:chip-epi={grupo !== "SPOT"} title="Equipe do grupo {grupo}">{grupo}</span>
{/if}
