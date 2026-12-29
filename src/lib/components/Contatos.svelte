<script lang="ts">
  import { onMount } from "svelte";
  import type { Contato, ListaContatos } from "../tipos";
  import { api } from "../api";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import Carregando from "./Carregando.svelte";

  // WhatsApp de quem recebe o aviso no fim da inspeção: o responsável de cada equipe.

  let lista = $state.raw<ListaContatos | null>(null);
  let erro = $state<string | null>(null);
  // O que está digitado em cada linha, pelo nome. Sem entrada, vale o telefone gravado.
  let digitados = $state<Record<string, string>>({});
  let salvando = $state<string | null>(null);

  const semTelefone = $derived(lista?.contatos.filter((contato) => !contato.telefone).length ?? 0);
  const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

  // 5599987654321 vira (99) 98765-4321.
  function formatarTelefone(telefone: string | null): string {
    if (!telefone) return "";
    const local = telefone.slice(2);
    return `(${local.slice(0, 2)}) ${local.slice(2, -4)}-${local.slice(-4)}`;
  }

  const digitos = (texto: string) => texto.replace(/\D/g, "");
  const valorDe = (contato: Contato) => digitados[contato.nome] ?? formatarTelefone(contato.telefone);
  const mudou = (contato: Contato) => digitos(valorDe(contato)) !== digitos(formatarTelefone(contato.telefone));

  async function carregar() {
    erro = null;
    try {
      lista = await api.contatos();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível carregar os contatos.";
    }
  }

  async function salvar(contato: Contato) {
    if (!lista || !mudou(contato)) return;
    salvando = contato.nome;
    try {
      const { telefone } = await api.salvarContato(contato.nome, valorDe(contato));
      lista = { ...lista, contatos: lista.contatos.map((c) => (c.nome === contato.nome ? { ...c, telefone } : c)) };
      delete digitados[contato.nome];
      mostrarAviso("ok", telefone ? `Telefone de ${contato.nome} salvo.` : `Telefone de ${contato.nome} removido.`);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível salvar o telefone.");
    } finally {
      salvando = null;
    }
  }

  onMount(carregar);
</script>

{#if erro}
  <div class="mensagem mensagem-erro" role="alert">
    <span>{erro}</span>
    <button type="button" class="botao-secundario" onclick={carregar}>Tentar de novo</button>
  </div>
{:else if !lista}
  <Carregando mensagem="Carregando os contatos..." />
{:else}
  <section class="cartao" aria-labelledby="titulo-contatos">
    <div class="topo">
      <h3 id="titulo-contatos">WhatsApp dos responsáveis</h3>
      <p>
        No fim da inspeção, o app de campo abre a conversa com o responsável da equipe e a lista do que está em Troca ou
        Faltante. Os nomes vêm do cadastro das equipes.
        {#if semTelefone > 0}
          <strong>{plural(semTelefone, "responsável está", "responsáveis estão")} sem telefone</strong>: nesses casos, o
          inspetor escolhe a conversa na hora.
        {/if}
        {#if lista.semResponsavel > 0}
          {plural(lista.semResponsavel, "equipe não tem", "equipes não têm")} responsável no cadastro.
        {/if}
      </p>
      {#if !lista.ativo}
        <p class="mensagem mensagem-erro" role="alert">
          Para salvar telefones, rode a migração 20261229100000_contatos.sql no Supabase.
        </p>
      {/if}
    </div>
    <ul>
      {#each lista.contatos as contato (contato.nome)}
        <li>
          <div class="quem">
            <strong>{contato.nome}</strong>
            <span>{plural(contato.equipes, "equipe", "equipes")}</span>
          </div>
          {#if podeEditar()}
            <form
              onsubmit={(evento) => {
                evento.preventDefault();
                void salvar(contato);
              }}
            >
              <input
                type="tel"
                inputmode="tel"
                autocomplete="off"
                placeholder="(99) 98765-4321"
                aria-label={`WhatsApp de ${contato.nome}`}
                maxlength="24"
                disabled={!lista.ativo}
                value={valorDe(contato)}
                oninput={(evento) => (digitados[contato.nome] = evento.currentTarget.value)}
              />
              {#if mudou(contato)}
                <button class="botao" type="submit" disabled={salvando !== null}>
                  {salvando === contato.nome ? "Salvando..." : "Salvar"}
                </button>
              {/if}
            </form>
          {:else}
            <span class="numero">{formatarTelefone(contato.telefone) || "Sem telefone"}</span>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .cartao {
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio);
  }

  p,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .topo {
    display: grid;
    gap: 6px;
    padding: 16px 20px;
  }

  h3 {
    font-size: 1.3rem;
  }

  .topo p {
    max-width: 80ch;
    color: var(--tinta-suave);
    line-height: 1.5;
  }

  .topo strong {
    color: var(--tinta);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 20px;
    padding: 10px 20px;
    border-top: 1px solid var(--borda);
  }

  .quem {
    display: flex;
    flex: 1 1 200px;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 12px;
  }

  .quem strong {
    font-weight: 600;
  }

  .quem span {
    color: var(--tinta-suave);
    font-variant-numeric: tabular-nums;
  }

  form {
    display: flex;
    flex: 0 1 330px;
    gap: 8px;
  }

  input {
    flex: 1;
    min-width: 0;
    height: 44px;
    font-variant-numeric: tabular-nums;
  }

  form button {
    min-width: 92px;
    min-height: 44px;
  }

  .numero {
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 640px) {
    .topo,
    li {
      padding-inline: 16px;
    }

    form {
      flex: 1 1 100%;
    }
  }
</style>
