import { t } from '../i18n.js';
import { h, icon } from '../core/util.js';
import { api } from '../core/api.js';
import { ws } from '../core/workspace.js';
import { isCardLocked } from '../core/format.js';
import { AUDIO_ACCEPT, AUDIO_LIMIT, audioExtension, audioMime, mediaSize } from '../core/media.js';
import { askText, modal } from '../dialogs.js';

export function audioPlayer(reference) {
  let uri, revision = 0;
  const audio = h('audio', { controls: true, preload: 'none', hidden: true, 'data-no-drag': '',
    'aria-label': t('Reprodutor de áudio') });
  const status = h('p', { class: 'muted small', role: 'status', hidden: true });
  const play = h('button', { class: 'btn', type: 'button', 'data-no-drag': '',
    onKeydown: (e) => e.stopPropagation(),
    async onClick() {
      const turn = revision;
      play.disabled = true;
      status.hidden = true;
      try {
        const file = await api.readAudio(reference, audioMime(reference));
        if (turn !== revision || !element.isConnected) return;
        uri = URL.createObjectURL(file);
        audio.src = uri;
        audio.hidden = false;
        play.hidden = true;
        await audio.play();
      } catch {
        if (turn !== revision || !element.isConnected) return;
        destroy();
        status.textContent = t('Não foi possível reproduzir este áudio.');
        status.hidden = false;
      } finally {
        if (turn === revision) play.disabled = false;
      }
    },
  }, h('span', { html: icon('play', 14), 'aria-hidden': 'true' }), t('Reproduzir'));
  const element = h('div', { class: 'audio-player' }, play, audio, status);

  function destroy() {
    revision++;
    audio.pause();
    if (uri) {
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(uri);
      uri = null;
    }
    audio.hidden = true;
    play.hidden = false;
    play.disabled = false;
    status.hidden = true;
  }
  return { element, destroy };
}

export function chooseAudio() {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    let stream, recorder, selectedFile, chunks, bytes = 0, closed = false, busy = false;
    const releaseMicrophone = () => { stream?.getTracks().forEach((track) => track.stop()); stream = null; };
    const dialog = modal({ title: t('Adicionar áudio'), className: 'audio-dialog', trapFocus: true,
      onClose() {
        closed = true;
        if (recorder?.state === 'recording') recorder.stop();
        releaseMicrophone();
        opener?.focus({ preventScroll: true });
        resolve(selectedFile || null);
      } });
    const status = h('p', { class: 'muted small', role: 'status' });
    const file = h('input', { type: 'file', accept: AUDIO_ACCEPT, hidden: true,
      onChange: () => { if (file.files[0]) accept(file.files[0]); file.value = ''; } });
    const upload = h('div', {},
      h('button', { class: 'btn primary', type: 'button', onClick: () => file.click() }, t('Escolher arquivo de áudio')), file);
    const devices = h('select', { class: 'field', 'aria-label': t('Microfone') });
    const allow = h('button', { class: 'btn', type: 'button', onClick: () => capture(false) }, t('Identificar microfones'));
    const record = h('button', { class: 'btn primary', type: 'button', onClick: () => capture(true) }, t('Iniciar gravação'));
    const stop = h('button', { class: 'btn danger', type: 'button', hidden: true,
      onClick: () => { stop.disabled = true; recorder?.stop(); releaseMicrophone(); } }, t('Parar gravação'));
    const recording = h('div', { class: 'audio-record', hidden: true },
      h('label', {}, t('Microfone'), devices),
      h('div', { class: 'audio-dialog-actions' }, allow, record, stop));
    const tabs = [];
    for (const [index, label] of [t('Arquivo'), t('Gravar')].entries()) {
      const pane = index ? recording : upload;
      pane.id = 'audio-pane-' + index;
      pane.setAttribute('role', 'tabpanel');
      const button = h('button', { class: 'object-view-tab', type: 'button', role: 'tab',
        id: 'audio-tab-' + index, 'aria-controls': pane.id,
        onClick: () => show(index),
        onKeydown: (event) => {
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || busy) return;
          event.preventDefault();
          show(1 - index);
          tabs[1 - index].focus();
        },
      }, label);
      pane.setAttribute('aria-labelledby', button.id);
      tabs.push(button);
    }

    function show(index) {
      if (busy) return;
      upload.hidden = index !== 0;
      recording.hidden = index !== 1;
      tabs.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(index === i));
        tab.tabIndex = index === i ? 0 : -1;
      });
      if (index) listDevices().catch(() => {});
      status.textContent = '';
    }

    function accept(audio) {
      if (!audioMime(audio.name)) { status.textContent = t('Formato de áudio incompatível.'); return; }
      if (audio.size > AUDIO_LIMIT || !audio.size) {
        status.textContent = t('Escolha um áudio de até 24 MiB com conteúdo.');
        return;
      }
      selectedFile = audio;
      dialog.close();
    }

    async function listDevices() {
      const previous = devices.value;
      const available = await navigator.mediaDevices?.enumerateDevices() || [];
      if (closed) return;
      devices.replaceChildren(h('option', { value: '' }, t('Microfone padrão')),
        ...available.filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId && deviceId !== 'default')
          .map(({ deviceId, label }, index) => h('option', { value: deviceId }, label || t('Microfone {number}', { number: index + 1 }))));
      if ([...devices.options].some(({ value }) => value === previous)) devices.value = previous;
    }

    function lock(value, recordingNow = false) {
      busy = value;
      for (const button of tabs) button.disabled = value;
      allow.disabled = devices.disabled = record.disabled = value;
      stop.hidden = !recordingNow;
      stop.disabled = !recordingNow;
    }

    async function capture(shouldRecord) {
      if (busy) return;
      lock(true);
      status.textContent = '';
      try {
        if (!navigator.mediaDevices?.getUserMedia || (shouldRecord && !globalThis.MediaRecorder)) {
          throw new Error(t('A gravação está indisponível nesta janela.'));
        }
        const input = devices.value;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: shouldRecord && input ? { deviceId: { exact: input } } : true, video: false,
        });
        if (closed) { releaseMicrophone(); return; }
        if (!shouldRecord) {
          await listDevices();
          releaseMicrophone();
          lock(false);
          return;
        }
        const format = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
          .find((type) => MediaRecorder.isTypeSupported(type));
        if (!format) throw new Error(t('A gravação está indisponível nesta janela.'));
        recorder = new MediaRecorder(stream, { mimeType: format });
        chunks = [];
        bytes = 0;
        let failed = false;
        recorder.ondataavailable = ({ data }) => {
          if (closed || failed) return;
          bytes += data.size;
          if (bytes > AUDIO_LIMIT) {
            failed = true;
            status.textContent = t('A gravação ultrapassou 24 MiB.');
            if (recorder.state !== 'inactive') recorder.stop();
            releaseMicrophone();
          } else if (data.size) chunks.push(data);
        };
        recorder.onerror = () => {
          failed = true;
          status.textContent = t('Não foi possível gravar pelo microfone.');
          releaseMicrophone();
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.onstop = () => {
          releaseMicrophone();
          if (closed) return;
          lock(false);
          if (!failed) {
            const suffix = format.startsWith('audio/webm') ? 'webm' : format.startsWith('audio/ogg') ? 'ogg' : 'm4a';
            accept(new File(chunks, `${t('Gravação')} ${new Date().toISOString().replaceAll(':', '-') }.${suffix}`, { type: format }));
          }
          chunks = [];
        };
        recorder.start(1000);
        lock(true, true);
        status.textContent = t('Gravando…');
        stop.focus();
      } catch (error) {
        releaseMicrophone();
        if (!closed) {
          lock(false);
          status.textContent = `${t('Não foi possível acessar o microfone.')} ${error.message || ''}`;
        }
      }
    }

    dialog.body.append(h('div', { class: 'object-view-tabs', role: 'tablist', 'aria-label': t('Origem do áudio') }, tabs),
      upload, recording, status);
    show(0);
    tabs[0].focus();
  });
}

export const audioCard = {
  type: 'audio', label: t('Áudio'), icon: 'audio', size: { w: 360, h: 176 }, minSize: { w: 224, h: 148 },
  async create() {
    const root = ws.root, board = ws.board;
    const file = await chooseAudio();
    if (!file || ws.root !== root || ws.board !== board) return { cancel: true };
    const src = await api.putMedia(file, audioExtension(file.name));
    return { props: { src, assetName: file.name, bytes: String(file.size) }, edit: false };
  },
  mount(el, _card, ctx) {
    el.classList.add('audio-block');
    const title = h('strong', { class: 'audio-title' });
    const rename = h('button', { class: 'audio-rename', type: 'button', 'data-no-drag': '',
      'aria-label': t('Renomear áudio'), title: t('Renomear áudio'), onKeydown: (e) => e.stopPropagation(),
      onClick: renameAudio,
    }, title, h('span', { html: icon('edit', 13), 'aria-hidden': 'true' }));
    const size = h('span', { class: 'muted small audio-size' });
    const description = h('button', { class: 'audio-description', type: 'button', 'data-no-drag': '',
      'aria-label': t('Editar descrição do áudio'), onClick: () => ctrl.edit(),
      onKeydown: (e) => e.stopPropagation() });
    const text = h('textarea', { class: 'field audio-description-field', rows: 3, maxlength: 16000, hidden: true,
      'aria-label': t('Descrição do áudio'), 'data-no-drag': '' });
    const host = h('div', { class: 'audio-playback' });
    let player, reference;
    async function renameAudio() {
      const id = ctx.card?.id;
      if (!ctx.isActive() || ws.objectBusy || isCardLocked(ctx.card)) return;
      const name = await askText(t('Renomear áudio'), { initial: title.textContent, okLabel: t('Salvar') });
      if (!ctx.isActive() || ctx.card?.id !== id || ws.objectBusy || isCardLocked(ctx.card)) return;
      if (name && name !== title.textContent) {
        ctx.setProp('audioTitle', name.slice(0, 240));
        ctx.commit('renomear áudio');
        ctrl.update();
      }
      rename.focus({ preventScroll: true });
    }
    const ctrl = {
      editing: false,
      edit() {
        if (!ctx.isActive() || ws.objectBusy || isCardLocked(ctx.card) || this.editing) return;
        this.editing = true;
        description.hidden = true;
        text.hidden = false;
        text.value = ctx.card.body;
        text.focus({ preventScroll: true });
      },
      update() {
        const { props, body } = ctx.card;
        title.textContent = props.audioTitle || props.assetName || t('Áudio');
        title.title = title.textContent;
        rename.disabled = isCardLocked(ctx.card);
        size.textContent = Number(props.bytes) > 0 ? mediaSize(Number(props.bytes)) : '';
        description.textContent = body || t('Adicionar descrição');
        description.disabled = isCardLocked(ctx.card);
        if (reference === props.src) return;
        player?.destroy();
        reference = props.src;
        player = reference ? audioPlayer(reference) : null;
        host.replaceChildren(player?.element || h('p', { class: 'muted small' }, t('Áudio indisponível')));
      },
      suspend() { player?.destroy(); },
      destroy() { player?.destroy(); },
    };
    text.addEventListener('blur', () => {
      if (!ctrl.editing) return;
      ctrl.editing = false;
      text.hidden = true;
      description.hidden = false;
      if (!ctx.isActive() || isCardLocked(ctx.card)) return;
      if (text.value !== ctx.card.body) {
        ctx.setBody(text.value);
        ctx.commit('editar descrição do áudio');
      }
      ctrl.update();
    });
    text.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape' || (event.key === 'Enter' && event.ctrlKey)) {
        event.preventDefault();
        text.blur();
      }
    });
    el.append(h('div', { class: 'audio-block-meta' }, rename, size), host, description, text);
    ctrl.update();
    return ctrl;
  },
};
