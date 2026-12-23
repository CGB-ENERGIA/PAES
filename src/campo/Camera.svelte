<script lang="ts" module>
  // A câmera dentro da página. Sem ela (navegador antigo, por exemplo), o app usa a câmera do celular.
  export const temCamera = () => typeof navigator.mediaDevices?.getUserMedia === "function";
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { jpegReduzido } from "./foto";

  interface Props {
    titulo: string;
    // Recebe a foto pronta e fecha a câmera.
    usar: (foto: Blob) => void;
    // Abre a câmera do celular, em outro aplicativo.
    usarDoCelular: () => void;
    fechar: () => void;
  }

  let { titulo, usar, usarDoCelular, fechar }: Props = $props();

  // A foto é tirada aqui dentro para o PAES não sair da tela: em celular com pouca memória, abrir o aplicativo da câmera
  // faz o Android fechar o navegador, e a blitz recomeçava do zero.
  let etapa = $state<"abrindo" | "mirando" | "conferindo" | "erro">("abrindo");
  let erro = $state("");
  let previa = $state.raw<{ blob: Blob; url: string } | null>(null);
  let temLuz = $state(false);
  let luz = $state(false);
  let ocupado = $state(false);

  let caixa: HTMLDialogElement | undefined = $state();
  let video: HTMLVideoElement | undefined = $state();
  let imagens: MediaStream | null = null;
  let fechada = false;

  function desligar() {
    for (const faixa of imagens?.getTracks() ?? []) faixa.stop();
    imagens = null;
    if (video) video.srcObject = null;
    luz = false;
  }

  function largarPrevia() {
    if (previa) URL.revokeObjectURL(previa.url);
    previa = null;
  }

  async function ligar() {
    desligar();
    largarPrevia();
    etapa = "abrindo";
    try {
      const novas = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      // Fechou enquanto a câmera abria.
      if (fechada || !video) {
        for (const faixa of novas.getTracks()) faixa.stop();
        return;
      }
      imagens = novas;
      video.srcObject = novas;
      await video.play();
      const recursos = novas.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
      temLuz = recursos?.torch === true;
      etapa = "mirando";
    } catch (falha) {
      desligar();
      if (fechada) return;
      const nome = falha instanceof DOMException ? falha.name : "";
      erro =
        nome === "NotAllowedError"
          ? "O PAES está sem permissão para usar a câmera. Libere a câmera para este site nas configurações do navegador e tente de novo."
          : nome === "NotReadableError"
            ? "Outro aplicativo está usando a câmera. Feche-o e tente de novo."
            : "Não foi possível abrir a câmera aqui.";
      etapa = "erro";
    }
  }

  async function tirar() {
    if (!video || ocupado || etapa !== "mirando") return;
    ocupado = true;
    // A imagem para na hora do toque, para a pessoa ver que a foto foi tirada.
    video.pause();
    try {
      const blob = await jpegReduzido(video, video.videoWidth, video.videoHeight);
      // A câmera desliga durante a conferência: é o que mais gasta memória e bateria.
      desligar();
      previa = { blob, url: URL.createObjectURL(blob) };
      etapa = "conferindo";
    } catch (falha) {
      erro = falha instanceof Error ? falha.message : "Não foi possível tirar a foto.";
      desligar();
      etapa = "erro";
    } finally {
      ocupado = false;
    }
  }

  async function alternarLuz() {
    const ligada = !luz;
    try {
      await imagens?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: ligada } as MediaTrackConstraintSet] });
      luz = ligada;
    } catch {
      temLuz = false;
    }
  }

  onMount(() => {
    caixa?.showModal();
    void ligar();
    // Saiu do app: solta a câmera. Ao voltar, abre de novo.
    const aoMudar = () => {
      if (document.visibilityState === "hidden") desligar();
      else if (etapa === "mirando") void ligar();
    };
    document.addEventListener("visibilitychange", aoMudar);
    return () => {
      fechada = true;
      document.removeEventListener("visibilitychange", aoMudar);
      desligar();
      largarPrevia();
    };
  });
</script>

<dialog
  bind:this={caixa}
  aria-labelledby="titulo-camera"
  oncancel={(evento) => {
    evento.preventDefault();
    fechar();
  }}
>
  <header>
    <h2 id="titulo-camera">{titulo}</h2>
    <button type="button" class="icone" aria-label="Fechar a câmera" onclick={fechar}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
  </header>

  <div class="quadro">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} playsinline muted autoplay class:escondido={etapa !== "mirando"}></video>
    {#if etapa === "conferindo" && previa}
      <img src={previa.url} alt="Foto que acabou de ser tirada" />
    {:else if etapa === "abrindo"}
      <p role="status">Abrindo a câmera...</p>
    {:else if etapa === "erro"}
      <p role="alert">{erro}</p>
    {/if}
  </div>

  <footer>
    {#if etapa === "conferindo" && previa}
      {@const foto = previa.blob}
      <button type="button" class="secundario" onclick={ligar}>Tirar outra</button>
      <button type="button" class="principal" onclick={() => usar(foto)}>Usar esta foto</button>
    {:else if etapa === "erro"}
      <button type="button" class="secundario" onclick={ligar}>Tentar de novo</button>
      <button type="button" class="principal" onclick={usarDoCelular}>Usar a câmera do celular</button>
    {:else}
      <span class="lado">
        {#if temLuz}
          <button type="button" class="icone" aria-pressed={luz} aria-label={luz ? "Apagar a luz" : "Acender a luz"} onclick={alternarLuz}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3 5 13.5h6L10 21l9-11h-6.5z" /></svg>
          </button>
        {/if}
      </span>
      <button type="button" class="disparo" aria-label="Tirar foto" disabled={etapa !== "mirando" || ocupado} onclick={tirar}></button>
      <span class="lado"></span>
    {/if}
  </footer>
</dialog>

<style>
  /* Preto nos dois temas: o que importa é a imagem */
  dialog {
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    background: #000;
    border: 0;
    color: #f8fafc;
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: calc(8px + env(safe-area-inset-top)) 8px 8px 18px;
  }

  h2 {
    min-width: 0;
    color: inherit;
    font-size: 1.15rem;
    line-height: 1.3;
  }

  button {
    color: inherit;
  }

  dialog button:focus-visible {
    outline: 3px solid var(--topo-destaque);
    outline-offset: 2px;
  }

  .icone {
    display: grid;
    place-items: center;
    flex: none;
    width: 48px;
    height: 48px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 12px;
  }

  .icone[aria-pressed="true"] {
    background: var(--atencao);
    color: var(--atencao-tinta);
  }

  svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .quadro {
    position: relative;
    display: grid;
    flex: 1;
    place-items: center;
    min-height: 0;
  }

  video,
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .escondido {
    visibility: hidden;
  }

  p {
    position: relative;
    max-width: 34ch;
    margin: 0;
    padding: 0 20px;
    font-size: 1.05rem;
    text-align: center;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 116px;
    padding: 16px 18px calc(16px + env(safe-area-inset-bottom));
  }

  .lado {
    width: 48px;
  }

  .disparo {
    width: 76px;
    height: 76px;
    background: #fff;
    border: 5px solid #000;
    border-radius: 50%;
    box-shadow: 0 0 0 4px #fff;
    transition: transform 120ms ease;
  }

  .disparo:active:not(:disabled) {
    transform: scale(0.92);
  }

  .principal,
  .secundario {
    flex: 1;
    min-height: 56px;
    padding: 0 12px;
    border-radius: var(--raio);
    font-weight: 600;
    font-size: 1.05rem;
  }

  .principal {
    background: var(--primaria);
    border: 1px solid var(--primaria);
    color: var(--primaria-tinta);
  }

  .secundario {
    background: none;
    border: 1px solid rgba(255, 255, 255, 0.5);
  }
</style>
