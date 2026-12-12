// Registro interno de tipos de card, ferramentas e comandos.
import { bus } from './bus.js';

export const cardTypes = new Map();
export const tools = new Map();
export const commands = new Map();

export function registerCardType(def) {
  if (!def?.type || typeof def.mount !== 'function') throw new Error('registerCardType: precisa de { type, mount }');
  cardTypes.set(def.type, { label: def.type, icon: 'note', size: { w: 288, h: 192 }, minSize: { w: 72, h: 48 }, resizable: true, ...def });
  bus.emit('registry:changed', { kind: 'card', id: def.type });
}

/**
 * Ferramenta (botão da barra lateral ou do menu "…").
 *  - create: { cardType, drag }  → clique/arrasto no canvas cria o card
 *  - action(pt): função customizada chamada ao clicar no canvas
 *  - mode: 'draw' | 'arrow'      → modos especiais do núcleo
 *  - menu: true                  → vai para o menu "…" em vez da barra
 *  - run(): ação imediata ao ativar a ferramenta
 */
export function registerTool(def) {
  if (!def?.id) throw new Error('registerTool: precisa de { id }');
  tools.set(def.id, { order: 100, label: def.id, icon: 'note', ...def });
  bus.emit('registry:changed', { kind: 'tool', id: def.id });
}

export function registerCommand(def) {
  if (!def?.id || typeof def.run !== 'function') throw new Error('registerCommand: precisa de { id, run }');
  commands.set(def.id, { title: def.id, ...def });
  bus.emit('registry:changed', { kind: 'command', id: def.id });
}
