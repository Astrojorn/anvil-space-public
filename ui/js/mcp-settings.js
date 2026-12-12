import { api, isTauri } from './core/api.js';
import { h, writeClipboardText } from './core/util.js';

export function mcpSettings() {
  const section = h('section', {}, h('h3', {}, 'Integração MCP'));
  if (!isTauri) {
    section.append(h('p', { class: 'muted' }, 'Disponível no Anvil Space desktop.'));
    return section;
  }
  const status = h('p', { class: 'muted', role: 'status' });
  const access = h('select', { disabled: true },
    h('option', { value: 'allowed' }, 'Leitura e edição'),
    h('option', { value: 'read-only' }, 'Somente leitura'),
    h('option', { value: 'blocked' }, 'Bloqueado'));
  const write = h('input', { type: 'checkbox', disabled: true });
  let mode;
  let busy = true;

  const copy = (label, render) => h('button', { class: 'btn', type: 'button', disabled: true, onClick: async () => {
    try {
      const config = await api.mcpConfiguration();
      if (mode === 'allowed' && write.checked) config.args.push('--write');
      await writeClipboardText(render(config));
      status.textContent = 'Configuração copiada.';
    } catch (error) { status.textContent = error.message || String(error); }
  } }, label);
  const codex = copy('Copiar configuração Codex', ({ command, args }) => '[mcp_servers.anvil_space]\ncommand = ' + JSON.stringify(command) + '\nargs = ' + JSON.stringify(args) + '\n');
  const others = copy('Copiar configuração Claude / Gemini', (config) => JSON.stringify({ mcpServers: { anvil_space: config } }, null, 2));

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
      status.textContent = 'Permissão MCP atualizada.';
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      renderAccess();
    }
  });

  section.append(
    h('p', {}, 'Conecte o workspace aberto a clientes MCP. O servidor usa a pasta deste workspace.'),
    h('label', { class: 'backup-check' }, 'Acesso MCP neste workspace', access),
    h('p', { class: 'muted' }, 'A permissão se aplica também a conexões MCP já abertas.'),
    h('label', { class: 'backup-check' }, write, 'Incluir permissão de edição na configuração copiada'),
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
