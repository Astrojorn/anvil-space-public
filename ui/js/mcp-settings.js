import { api, isTauri } from './core/api.js';
import { h, writeClipboardText } from './core/util.js';
import { t } from './i18n.js';

export function mcpSettings(soundRow) {
  const section = h('section', {}, h('h3', {}, t('Integração MCP')), soundRow);
  if (!isTauri) {
    section.append(h('p', { class: 'muted' }, t('Disponível no Anvil Space desktop.')));
    return section;
  }
  const status = h('p', { class: 'muted', role: 'status' });
  const access = h('select', { disabled: true },
    h('option', { value: 'allowed' }, t('Leitura e edição')),
    h('option', { value: 'read-only' }, t('Somente leitura')),
    h('option', { value: 'blocked' }, t('Bloqueado')));
  const write = h('input', { type: 'checkbox', disabled: true });
  let mode;
  let busy = true;

  const copy = (label, render) => h('button', { class: 'btn', type: 'button', disabled: true, onClick: async () => {
    try {
      const config = await api.mcpConfiguration();
      if (mode === 'allowed' && write.checked) config.args.push('--write');
      await writeClipboardText(render(config));
      status.textContent = t('Configuração copiada.');
    } catch (error) { status.textContent = error.message || String(error); }
  } }, t(label));
  const codex = copy('Copiar configuração Codex', ({ command, cwd, args }) => [
    '[mcp_servers.anvil_space]',
    'command = ' + JSON.stringify(command),
    'cwd = ' + JSON.stringify(cwd),
    'args = ' + JSON.stringify(args),
    '',
  ].join('\n'));
  const others = copy('Copiar configuração Claude / Gemini', ({ command, args }) =>
    JSON.stringify({ mcpServers: { anvil_space: { command, args } } }, null, 2));

  function renderAccess() {
    access.value = mode ?? '';
    access.disabled = busy;
    write.disabled = busy || mode !== 'allowed';
    codex.disabled = others.disabled = busy || !mode || mode === 'blocked';
  }

  access.addEventListener('change', async () => {
    const desired = access.value;
    busy = true;
    access.disabled = write.disabled = codex.disabled = others.disabled = true;
    try {
      await api.setMcpWorkspaceAccessMode(desired);
      mode = desired;
      status.textContent = t('Permissão MCP atualizada.');
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      renderAccess();
    }
  });

  section.append(
    h('p', {}, t('Conecte o workspace aberto a clientes MCP. O servidor usa a pasta deste workspace.')),
    h('label', { class: 'backup-check' }, t('Acesso MCP neste workspace'), access),
    h('p', { class: 'muted' }, t('A permissão se aplica também a conexões MCP já abertas.')),
    h('label', { class: 'backup-check' }, write, t('Incluir permissão de edição na configuração copiada')),
    h('div', { class: 'backup-controls' }, codex, others),
    status);
  api.mcpWorkspaceAccessMode().then(value => {
    mode = value;
  }).catch(error => {
    status.textContent = error.message || String(error);
  }).finally(() => {
    busy = false;
    renderAccess();
  });
  return section;
}
