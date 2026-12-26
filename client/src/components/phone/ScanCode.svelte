<script>
  // The phone app's own QR scanner: the camera's picture, and the first code
  // that `accept` takes. Everything happens on the phone; no picture is kept.
  import { tr } from '../../i18n/index.js';

  let { accept, onfound, oncancel } = $props();

  let video;
  let error = $state('');
  let other = $state(false); // a QR code, but not one from Daydeck

  $effect(() => {
    let stream = null;
    let timer = null;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });

    (async () => {
      try {
        const [{ default: jsQR }, camera] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }),
        ]);
        stream = camera;
        if (stopped) return stop();
        video.srcObject = stream;
        await video.play();
        const look = () => {
          if (stopped) return;
          // The middle square, as shown on screen.
          const side = Math.min(video.videoWidth, video.videoHeight);
          if (side) {
            const size = Math.min(side, 640);
            canvas.width = canvas.height = size;
            g.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
            const text = jsQR(g.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' })?.data;
            const code = text && accept(text);
            if (code) return onfound(code);
            if (text) other = true;
          }
          timer = setTimeout(look, 120); // leaves an old phone time to draw the picture
        };
        look();
      } catch (e) {
        if (stopped) return;
        error =
          e?.name === 'NotAllowedError'
            ? tr('Daydeck isn’t allowed to use the camera. Allow it in the phone’s settings, or paste the link instead.')
            : tr('The camera doesn’t work here. Paste the link instead.');
      }
    })();

    function stop() {
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    }
    return () => {
      stopped = true;
      stop();
    };
  });
</script>

{#if error}
  <p class="mt-4 text-sm leading-5 text-rose-400" role="alert">{error}</p>
{:else}
  <div class="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl bg-zinc-900 ring-1 ring-zinc-800">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} class="h-full w-full object-cover" playsinline muted aria-label={tr('Camera picture')}></video>
    <div class="pointer-events-none absolute inset-[14%] rounded-2xl ring-2 ring-white/70"></div>
  </div>
  <p class="mt-3 text-center text-sm text-zinc-400" role="status">{other ? tr('That’s a QR code, but not the one from Daydeck.') : tr('Point the camera at the QR code on your computer.')}</p>
{/if}
<button type="button" class="btn btn-ghost mt-4 w-full justify-center py-2.5 ring-1 ring-zinc-700" onclick={oncancel}>{error ? tr('Back') : tr('Cancel')}</button>
