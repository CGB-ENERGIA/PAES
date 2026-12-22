<script lang="ts">
  import materiaisJson from "../data/materiais.json";
  import { api } from "../api";
  import { ROTULO_ESCOPO, blitzDoEncarregado } from "../compartilhado";
  import type { BlitzResumo, FotoBlitz, Materiais } from "../tipos";
  import { formatarData, formatarMes, mesHoje, normalizarTexto, numero } from "../format";
  import { cascata } from "../actions/animar";
  import { mostrarAviso } from "../avisos.svelte";
  import { podeEditar } from "../sessao.svelte";
  import { guardarEstado, lerEstado } from "../estado";
  import Carregando from "./Carregando.svelte";
  import SeletorMes from "./SeletorMes.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";

  interface Props {
    ativo: boolean;
  }

  let { ativo }: Props = $props();

  const materiais = materiaisJson as Materiais;

  type FiltroSituacao = "todas" | "pendencias" | "ok";
  type Ordem = "recentes" | "antigas";

  // Mês e filtros voltam como o usuário deixou ao recarregar a página.
  const salvo = lerEstado("blitzes", {
    mes: mesHoje(),
    busca: "",
    situacao: "todas" as FiltroSituacao,
    dia: "",
    todosMeses: false,
    ordem: "recentes" as Ordem,
  });

  let mes = $state(salvo.mes);
  let historico = $state<BlitzResumo[]>([]);
  let carregando = $state(false);
  let carregou = $state(false);
  let erro = $state<string | null>(null);

  let busca = $state(salvo.busca);
  let situacao = $state<FiltroSituacao>(salvo.situacao);
  // Todos os meses de uma vez, em vez de um mês só.
  let todosMeses = $state(salvo.todosMeses);
  // Da mais recente para a mais antiga, ou o contrário.
  let ordem = $state<Ordem>(salvo.ordem);
  // AAAA-MM-DD; vazio = todos os dias.
  let dia = $state(salvo.todosMeses || salvo.dia.startsWith(salvo.mes) ? salvo.dia : "");

  $effect(() => {
    guardarEstado("blitzes", { mes, busca, situacao, dia, todosMeses, ordem });
  });

  // Trocar de mês limpa o dia, que pertenceria a outro mês. Com todos os meses o dia pode ser de qualquer um.
  $effect(() => {
    if (!todosMeses && dia && !dia.startsWith(mes)) dia = "";
  });

  const primeiroDia = $derived(todosMeses ? undefined : `${mes}-01`);
  const ultimoDia = $derived.by(() => {
    if (todosMeses) return undefined;
    const [ano, numeroMes] = mes.split("-").map(Number);
    return `${mes}-${String(new Date(ano, numeroMes, 0).getDate()).padStart(2, "0")}`;
  });

  // O que a lista cobre: um mês (AAAA-MM) ou "todos".
  const periodo = $derived(todosMeses ? "todos" : mes);

  const termo = $derived(normalizarTexto(busca).trim());

  const visiveis = $derived(
    historico
      .filter((blitz) => {
      if (dia && blitz.data.slice(0, 10) !== dia) return false;
      if (situacao === "pendencias" && blitz.conforme) return false;
      if (situacao === "ok" && !blitz.conforme) return false;
      if (!termo) return true;
      const texto = [
        blitz.prefixo,
        blitz.colaboradores.join(" "),
        ...blitz.itensNaoConformes.map((item) => item.descricao),
      ].join(" ");
      return normalizarTexto(texto).includes(termo);
    })
      // Mesma data: a blitz registrada depois (id maior) fica do lado "mais recente".
      .sort((a, b) => {
        const porData = a.data.localeCompare(b.data) || a.id - b.id;
        return ordem === "antigas" ? porData : -porData;
      }),
  );

  const comPendencias = $derived(historico.filter((blitz) => !blitz.conforme).length);

  $effect(() => {
    const alvo = periodo;
    if (ativo) carregar(alvo);
  });

  // Período cuja lista está na tela. Ao mudar de mês (ou para todos os meses) a lista anterior sai e entra a tela de
  // carregamento, em vez de mostrar blitzes de outro período (ou "nenhuma blitz") enquanto a nova lista não chega.
  let periodoCarregado: string | null = null;

  async function carregar(alvo: string) {
    if (periodoCarregado !== alvo) {
      historico = [];
      carregou = false;
    }
    carregando = true;
    try {
      const lista = await api.blitzes(alvo === "todos" ? null : alvo);
      if (alvo !== periodo) return;
      historico = lista;
      periodoCarregado = alvo;
      erro = null;
      carregou = true;
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível carregar as blitzes.";
    } finally {
      carregando = false;
    }
  }

  async function excluir(id: number) {
    if (!confirm("Excluir esta blitz? Essa ação não pode ser desfeita.")) return;
    try {
      await api.removerBlitz(id);
      mostrarAviso("ok", "Blitz excluída.");
      await carregar(periodo);
    } catch (falha) {
      mostrarAviso("erro", falha instanceof Error ? falha.message : "Não foi possível excluir a blitz.");
    }
  }

  // Itens com problema e pendências são contas diferentes. Um EPI que falta para duas pessoas é 1 item e 2 pendências,
  // porque o Controle e o Dashboard contam uma pendência por colaborador (e uma por item de equipe).
  function pendenciasDe(blitz: BlitzResumo): { total: number; deColaboradores: number; daEquipe: number } {
    let deColaboradores = 0;
    let daEquipe = 0;
    for (const item of blitz.itensNaoConformes) {
      if (item.pessoas && item.pessoas.length > 0) deColaboradores += item.pessoas.length;
      else daEquipe += 1;
    }
    return { total: deColaboradores + daEquipe, deColaboradores, daEquipe };
  }

  function nomeTipo(id: string): string {
    return materiais.tipos.find((tipo) => tipo.id === id)?.nome ?? id;
  }
</script>

{#snippet fotoDaTroca(foto: FotoBlitz, descricao: string)}
  {#if foto.url}
    <a class="foto-troca" href={foto.url} target="_blank" rel="noopener" aria-label={`Abrir a foto da troca: ${descricao}`}>
      <img src={foto.url} alt={`Foto da troca: ${descricao}`} loading="lazy" />
    </a>
  {:else}
    <span class="texto-suave">Foto indisponível</span>
  {/if}
{/snippet}

<section class="painel">
  <div class="cabecalho-painel">
    <div>
      <h2>Blitzes</h2>
      <p>
        {todosMeses ? "Todas as blitzes" : `Blitzes de ${formatarMes(mes)}`}, da mais {ordem === "recentes"
          ? "recente para a mais antiga"
          : "antiga para a mais recente"}. O registro é feito no app de campo.
      </p>
    </div>
    <div class="cabecalho-acoes">
      <div class="seletor-periodo" class:apagado={todosMeses} inert={todosMeses}>
        <SeletorMes bind:mes />
      </div>
      <button
        type="button"
        class="botao-secundario alternar-periodo"
        aria-pressed={todosMeses}
        onclick={() => (todosMeses = !todosMeses)}
      >
        Todos os meses
      </button>
      <a class="botao-secundario link-campo" href="/campo/" target="_blank" rel="noopener">Abrir app de campo</a>
    </div>
  </div>

  {#if erro}
    <p class="mensagem mensagem-erro" role="alert">{erro}</p>
  {/if}

  {#if carregou && historico.length > 0}
    <div class="filtros-blitzes">
      <label class="rotulo">
        Buscar
        <input type="search" bind:value={busca} placeholder="Equipe ou material" />
      </label>
      <div class="rotulo">
        <label for="filtro-dia-blitz">Dia</label>
        <div class="campo-dia">
          <input id="filtro-dia-blitz" type="date" bind:value={dia} min={primeiroDia} max={ultimoDia} />
          {#if dia}
            <button type="button" class="botao-secundario" onclick={() => (dia = "")}>Todos os dias</button>
          {/if}
        </div>
      </div>
      <label class="rotulo">
        Mostrar
        <select bind:value={situacao}>
          <option value="todas">Todas</option>
          <option value="pendencias">Com pendência</option>
          <option value="ok">Só as com tudo OK</option>
        </select>
      </label>
      <label class="rotulo">
        Ordem
        <select bind:value={ordem}>
          <option value="recentes">Mais recentes primeiro</option>
          <option value="antigas">Mais antigas primeiro</option>
        </select>
      </label>
      <p class="resumo texto-suave" aria-live="polite">
        <strong class="codigo">{numero.format(visiveis.length)}</strong> de {numero.format(historico.length)} blitzes
        · <strong class="codigo">{numero.format(comPendencias)}</strong> com pendência
      </p>
    </div>
  {/if}

  {#if carregando && !carregou}
    <Carregando mensagem={todosMeses ? "Carregando todas as blitzes..." : `Carregando as blitzes de ${formatarMes(mes)}...`} />
  {:else if carregou && historico.length === 0}
    <p class="texto-suave distancia">
      Nenhuma blitz registrada {todosMeses ? "ainda" : `em ${formatarMes(mes)}`}. As blitzes feitas no app de campo aparecem aqui.
    </p>
  {:else if carregou && visiveis.length === 0}
    <p class="texto-suave distancia">Nenhuma blitz encontrada com esses filtros.</p>
  {:else if visiveis.length > 0}
    <div class="lista-blitz distancia" use:cascata={`${periodo}|${ordem}|${dia}|${situacao}|${busca}|${visiveis.length}`}>
      {#each visiveis as blitz (blitz.id)}
        <details class="cartao-blitz">
          <summary>
            <span class="codigo data">{formatarData(blitz.data)}</span>
            <strong class="codigo">{blitz.prefixo}</strong>
            <span class="texto-suave">{nomeTipo(blitz.tipoId)}</span>
            {#if blitz.processo}
              <span class="chip">{blitz.processo}</span>
            {/if}
            <SeloGrupo prefixo={blitz.prefixo} />
            {#if blitz.escopo !== "todos"}
              <span class="chip">{ROTULO_ESCOPO[blitz.escopo]}</span>
            {/if}
            {#if blitz.conforme}
              <span class="chip chip-ok">Todos OK</span>
            {:else}
              <span class="chip chip-atencao">
                {blitz.naoConformes} {blitz.naoConformes === 1 ? "item" : "itens"} com pendência
              </span>
            {/if}
          </summary>

          <div class="detalhe">
            <p>
              <strong>Inspetor:</strong>
              {#if blitz.inspetor}
                {blitz.inspetor}
              {:else}
                <span class="texto-suave">não informado (blitz anterior ao registro do inspetor)</span>
              {/if}
            </p>
            <p>
              <strong>{blitzDoEncarregado(blitz.escopo, blitz.processo) ? "Encarregado" : "Colaboradores"}:</strong>
              {blitz.colaboradores.join(", ")}
            </p>
            {#if blitz.fotos.length > 0}
              <div class="evidencias">
                <strong>Evidência:</strong>
                <ul class="miniaturas">
                  {#each blitz.fotos as foto, posicao (foto.caminho)}
                    <li>
                      {#if foto.url}
                        <a href={foto.url} target="_blank" rel="noopener" aria-label={`Abrir foto ${posicao + 1} em tamanho real`}>
                          <img src={foto.url} alt={`Evidência ${posicao + 1} da blitz ${blitz.prefixo}`} loading="lazy" />
                        </a>
                      {:else}
                        <span class="miniatura-indisponivel texto-suave">Foto {posicao + 1} indisponível</span>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </div>
            {:else}
              <p><strong>Evidência:</strong> <span class="texto-suave">sem fotos (blitz anterior à exigência)</span></p>
            {/if}
            {#if !blitz.conforme}
              {@const pendencias = pendenciasDe(blitz)}
              <p>
                <strong>Pendências:</strong>
                {pendencias.total}
                <span class="texto-suave">
                  ({pendencias.deColaboradores} de colaboradores, {pendencias.daEquipe} da equipe), em
                  {blitz.naoConformes} {blitz.naoConformes === 1 ? "item" : "itens"}
                </span>
              </p>
            {/if}

            {#if blitz.itensNaoConformes.length > 0}
              <div class="tabela-wrap distancia">
                <table class="tabela tabela-responsiva">
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th>Quem</th>
                      <th class="numerico">Exigidos</th>
                      <th class="numerico">Encontrados</th>
                      <th class="numerico">Faltam</th>
                      <th class="numerico">Troca</th>
                      <th>Observação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each blitz.itensNaoConformes as item (item.itemId)}
                      <tr>
                        <td class="titulo-cartao">
                          {item.descricao}
                          {#if item.foto}
                            {@render fotoDaTroca(item.foto, item.descricao)}
                          {/if}
                        </td>
                        <td data-rotulo="Quem">
                          {#if item.pessoas && item.pessoas.length > 0}
                            <ul class="quem">
                              {#each item.pessoas as pessoa (pessoa.colaborador)}
                                <li>
                                  <span>{pessoa.colaborador}</span>
                                  {#if pessoa.foto}
                                    {@render fotoDaTroca(pessoa.foto, `${item.descricao} de ${pessoa.colaborador}`)}
                                  {/if}
                                  <span class="chip" class:chip-atencao={pessoa.status === "troca"} class:chip-falta={pessoa.status === "faltante"}>
                                    {pessoa.status === "troca" ? "Troca" : "Faltante"}{pessoa.quantidade ? ` ×${pessoa.quantidade}` : ""}
                                  </span>
                                </li>
                              {/each}
                            </ul>
                          {:else}
                            <span class="texto-suave">Equipe</span>
                          {/if}
                        </td>
                        <td data-rotulo="Exigidos" class="numerico codigo">{item.exigida}</td>
                        <td data-rotulo="Encontrados" class="numerico codigo">{item.encontrada}</td>
                        <td data-rotulo="Faltam" class="numerico codigo">{Math.max(0, item.exigida - item.encontrada)}</td>
                        <td data-rotulo="Troca" class="numerico codigo">{item.naoConforme}</td>
                        <td data-rotulo="Observação">{item.observacao ?? "—"}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {:else}
              <p class="texto-suave">Todos os itens estão OK.</p>
            {/if}

            {#if podeEditar()}
              <div class="distancia">
                <button type="button" class="botao-perigo" onclick={() => excluir(blitz.id)}>Excluir blitz</button>
              </div>
            {/if}
          </div>
        </details>
      {/each}
    </div>
  {/if}
</section>

<style>
  .evidencias {
    display: grid;
    gap: 8px;
    margin: 0 0 12px;
  }

  .miniaturas {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .miniaturas img {
    display: block;
    width: 120px;
    height: 120px;
    object-fit: cover;
    border: 1px solid var(--tinta-suave);
    border-radius: 4px;
  }

  /* Foto do item que será trocado, ao lado do nome do material ou da pessoa */
  .foto-troca {
    display: block;
    width: 56px;
    height: 56px;
    margin-top: 6px;
  }

  .foto-troca img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border: 1px solid var(--borda);
    border-radius: 4px;
  }

  .miniatura-indisponivel {
    display: grid;
    place-items: center;
    width: 120px;
    height: 120px;
    padding: 8px;
    border: 1px dashed var(--tinta-suave);
    border-radius: 4px;
    text-align: center;
  }

  .cabecalho-acoes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 12px;
  }

  .seletor-periodo.apagado {
    opacity: 0.45;
  }

  .alternar-periodo {
    min-height: 44px;
  }

  .alternar-periodo[aria-pressed="true"] {
    background: var(--primaria);
    border-color: var(--primaria);
    color: var(--primaria-tinta);
  }

  .link-campo {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    text-decoration: none;
  }

  .filtros-blitzes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    align-items: end;
    gap: 14px;
  }

  .campo-dia {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .campo-dia input {
    flex: 1;
    min-width: 0;
  }

  .resumo {
    margin: 0;
    padding-bottom: 10px;
    font-size: 0.92rem;
  }

  .lista-blitz {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .cartao-blitz {
    background: var(--superficie-elevada);
    border: 1px solid var(--borda);
    border-radius: var(--raio-etiqueta);
    padding: 12px 16px;
  }

  .cartao-blitz summary {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 10px;
    align-items: center;
    min-height: 32px;
    cursor: pointer;
    list-style-position: outside;
  }

  .cartao-blitz summary:focus-visible {
    outline: 2px solid var(--primaria);
    outline-offset: 2px;
  }

  .data {
    color: var(--tinta-suave);
  }

  .detalhe {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--borda);
  }

  /* Colaboradores com Troca ou Faltante num EPI */
  .quem {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quem li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
</style>
