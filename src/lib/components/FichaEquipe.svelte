<script lang="ts">
  import { untrack } from "svelte";
  import { GRUPOS_EQUIPE, PROCESSOS } from "../compartilhado";
  import type { DadosEquipe, Equipe, StatusEquipe, TipoEquipe } from "../tipos";
  import Gaveta from "./Gaveta.svelte";
  import SeloGrupo from "./SeloGrupo.svelte";

  interface Props {
    // Nulo = equipe nova.
    equipe: Equipe | null;
    tipos: TipoEquipe[];
    // Nomes e bases já usados no cadastro, para completar enquanto digita.
    bases: string[];
    pessoas: { responsavel: string[]; supervisor: string[]; coordenador: string[]; gerencia: string[] };
    // Tipo sugerido para quem está sem.
    sugestao: string | null;
    editavel: boolean;
    // Gravam e fecham. Se falhar, a ficha continua aberta com o que foi digitado e mostra o erro.
    salvar: (prefixo: string, dados: DadosEquipe) => Promise<void>;
    remover: () => Promise<void>;
    fechar: () => void;
  }

  let { equipe, tipos, bases, pessoas, sugestao, editavel, salvar, remover, fechar }: Props = $props();

  // A ficha é montada de novo a cada equipe, então o formulário parte dos valores de quando ela abriu.
  const inicial = untrack(() => ({
    prefixo: equipe?.prefixo ?? "",
    prefixoAntigo: equipe?.prefixoAntigo ?? "",
    nome: equipe?.nome ?? "",
    responsavel: equipe?.responsavel ?? "",
    supervisor: equipe?.supervisor ?? "",
    coordenador: equipe?.coordenador ?? "",
    gerencia: equipe?.gerencia ?? "",
    base: equipe?.base ?? "",
    processo: equipe?.processo ?? "",
    grupo: equipe?.grupo ?? "",
    tipoId: equipe?.tipoId ?? "",
    status: (equipe?.status ?? "ativo") as StatusEquipe,
  }));

  let form = $state({ ...inicial });

  // No cadastro o nome da equipe é o do responsável. O campo só aparece se nesta equipe eles forem diferentes;
  // nas outras, o nome acompanha o responsável.
  const nomeProprio = inicial.nome !== inicial.responsavel;

  const mudou = $derived(JSON.stringify(form) !== JSON.stringify(inicial));
  const nomeTipo = (id: string) => tipos.find((tipo) => tipo.id === id)?.nome ?? id;

  let ocupado = $state(false);
  let erro = $state<string | null>(null);
  let gaveta: Gaveta | undefined = $state();

  async function executar(acao: () => Promise<void>) {
    if (ocupado) return;
    ocupado = true;
    erro = null;
    try {
      await acao();
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível salvar a equipe.";
    } finally {
      ocupado = false;
    }
  }

  function enviar() {
    const prefixo = form.prefixo.trim().toUpperCase();
    if (!prefixo) {
      erro = "Escreva o prefixo da equipe.";
      return;
    }
    const texto = (valor: string) => valor.trim() || null;
    void executar(() =>
      salvar(prefixo, {
        prefixoAntigo: texto(form.prefixoAntigo),
        nome: texto(nomeProprio ? form.nome : form.responsavel),
        responsavel: texto(form.responsavel),
        supervisor: texto(form.supervisor),
        coordenador: texto(form.coordenador),
        gerencia: texto(form.gerencia),
        base: texto(form.base),
        processo: texto(form.processo),
        grupo: texto(form.grupo),
        tipoId: form.tipoId || null,
        status: form.status,
      }),
    );
  }

  const CARGOS = [
    { campo: "responsavel", rotulo: "Responsável" },
    { campo: "supervisor", rotulo: "Supervisor" },
    { campo: "coordenador", rotulo: "Coordenador" },
    { campo: "gerencia", rotulo: "Gerência" },
  ] as const;
</script>

{#snippet selos()}
  {#if equipe}
    <span class="chip">{equipe.processo ?? "Sem processo"}</span>
    <SeloGrupo grupo={equipe.grupo} />
    {#if equipe.status === "inativo"}<span class="chip">Inativa</span>{/if}
    <span>{equipe.base ? `Base ${equipe.base}` : "Sem base"}</span>
    {#if equipe.prefixoAntigo}<span>GPM: {equipe.prefixoAntigo}</span>{/if}
  {/if}
{/snippet}

{#snippet botoes()}
  {#if erro}<p role="alert">{erro}</p>{/if}
  <button type="button" class="botao-secundario" onclick={() => gaveta?.tentarFechar()}>Cancelar</button>
  <button type="submit" class="botao" disabled={ocupado || !mudou || form.prefixo.trim() === ""}>
    {ocupado ? "Salvando..." : equipe ? "Salvar" : "Cadastrar equipe"}
  </button>
{/snippet}

<Gaveta
  bind:this={gaveta}
  titulo={equipe ? equipe.prefixo : "Nova equipe"}
  detalhes={equipe ? selos : undefined}
  rodape={editavel ? botoes : undefined}
  alterado={editavel && mudou}
  {ocupado}
  {enviar}
  {fechar}
>
  {#if editavel}
    {#if !equipe}
      <label class="campo">
        <span>Equipe Campo (prefixo)</span>
        <input class="prefixo" bind:value={form.prefixo} maxlength="20" placeholder="MA-BCB-C001M" autocapitalize="characters" autocomplete="off" />
      </label>
    {/if}

    <section aria-labelledby="titulo-classificacao">
      <h4 id="titulo-classificacao">Classificação</h4>
      <div class="campo">
        <label for="ficha-tipo">Tipo de equipe</label>
        <select id="ficha-tipo" bind:value={form.tipoId}>
          <option value="">Sem tipo</option>
          {#each tipos as tipo (tipo.id)}
            <option value={tipo.id}>{tipo.nome}</option>
          {/each}
        </select>
        {#if !form.tipoId}
          <p class="ajuda">
            Sem tipo, quem faz a blitz precisa escolher o tipo no app de campo.
            {#if sugestao}
              {@const tipoId = sugestao}
              <button type="button" class="botao-texto" onclick={() => (form.tipoId = tipoId)}>Usar {nomeTipo(tipoId)}, como sugerido</button>
            {/if}
          </p>
        {/if}
      </div>
      <div class="par">
        <label class="campo">
          <span>Processo</span>
          <select bind:value={form.processo}>
            <option value="">Sem processo</option>
            {#each PROCESSOS as processo (processo)}
              <option value={processo}>{processo}</option>
            {/each}
          </select>
        </label>
        <label class="campo">
          <span>Base</span>
          <input bind:value={form.base} maxlength="40" list="ficha-bases" autocomplete="off" />
          <datalist id="ficha-bases">
            {#each bases as base (base)}<option value={base}></option>{/each}
          </datalist>
        </label>
        <label class="campo">
          <span>Grupo</span>
          <select bind:value={form.grupo}>
            <option value="">Sem grupo</option>
            {#each GRUPOS_EQUIPE as grupo (grupo)}
              <option value={grupo}>{grupo}</option>
            {/each}
          </select>
        </label>
        <div class="campo">
          <span id="rotulo-situacao">Situação</span>
          <div class="alternador" role="group" aria-labelledby="rotulo-situacao">
            <button type="button" aria-pressed={form.status === "ativo"} onclick={() => (form.status = "ativo")}>Ativa</button>
            <button type="button" aria-pressed={form.status === "inativo"} onclick={() => (form.status = "inativo")}>Inativa</button>
          </div>
        </div>
      </div>
    </section>

    <label class="campo">
      <span>Equipe GPM</span>
      <input class="prefixo" bind:value={form.prefixoAntigo} maxlength="60" placeholder="BCB005/CORTE E RELIGAÇÃO" autocomplete="off" />
    </label>

    <section aria-labelledby="titulo-pessoas">
      <h4 id="titulo-pessoas">Quem responde</h4>
      {#if nomeProprio}
        <label class="campo">
          <span>Nome da equipe</span>
          <input bind:value={form.nome} maxlength="120" autocomplete="off" />
        </label>
      {/if}
      <div class="par">
        {#each CARGOS as cargo (cargo.campo)}
          <label class="campo">
            <span>{cargo.rotulo}</span>
            <input bind:value={form[cargo.campo]} maxlength="120" list={`ficha-${cargo.campo}`} autocomplete="off" />
            <datalist id={`ficha-${cargo.campo}`}>
              {#each pessoas[cargo.campo] as nome (nome)}<option value={nome}></option>{/each}
            </datalist>
          </label>
        {/each}
      </div>
    </section>

    {#if equipe}
      <section class="tirar">
        <button type="button" class="botao-secundario" disabled={ocupado} onclick={() => executar(remover)}>Remover do cadastro</button>
        <p class="ajuda">Só para cadastro errado. Uma equipe que já teve blitz não pode ser removida: marque como inativa.</p>
      </section>
    {/if}
  {:else if equipe}
    <dl>
      <div>
        <dt>Equipe GPM</dt>
        <dd>{equipe.prefixoAntigo ?? "Não informada"}</dd>
      </div>
      <div>
        <dt>Tipo de equipe</dt>
        <dd>{equipe.tipoId ? nomeTipo(equipe.tipoId) : "Sem tipo"}</dd>
      </div>
      {#each CARGOS as cargo (cargo.campo)}
        <div>
          <dt>{cargo.rotulo}</dt>
          <dd>{equipe[cargo.campo] ?? "Não informado"}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</Gaveta>

<style>
  section {
    display: grid;
    gap: 14px;
  }

  section + section {
    padding-top: 20px;
    border-top: 1px solid var(--borda);
  }

  h4 {
    margin: 0;
    font-size: 1.1rem;
  }

  .par {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .campo {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
  }

  .campo > span,
  .campo > label {
    font-weight: 600;
    font-size: 0.92rem;
  }

  .campo input,
  .campo select {
    width: 100%;
    height: 44px;
  }

  .campo .alternador {
    display: flex;
  }

  .campo .alternador button {
    flex: 1;
  }

  .prefixo {
    font-family: var(--fonte-codigo);
    text-transform: uppercase;
  }

  .ajuda {
    margin: 0;
    color: var(--tinta-suave);
    font-size: 0.92rem;
  }

  .ajuda .botao-texto {
    padding: 0 4px;
    margin-left: -4px;
  }

  .tirar button {
    justify-self: start;
    min-height: 44px;
  }

  dl {
    display: grid;
    gap: 14px;
    margin: 0;
  }

  dt {
    color: var(--tinta-suave);
    font-size: 0.9rem;
  }

  dd {
    margin: 0;
    font-weight: 600;
  }
</style>
