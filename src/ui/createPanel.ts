/** The CREATE dialog: plain DOM over the canvas, because a canvas cannot take text.
 * Model and player text only ever reaches the page through textContent. */
import { requireFreshPointerActivation } from '../utils/pointerActivation';
import { admin } from '../engine/services/AdminService';
import { generateLevel, generatorEnabled, generatorMessage } from '../engine/services/LevelGenerator';
import { deleteLevel, saveLevel, savedLevels } from '../engine/services/SavedLevels';
import { createLocalRanking, playContent } from '../engine/services/ActiveContent';
import { parseLevelSpec } from '../../supabase/functions/_shared/game/spec.ts';
import type { LevelSpec } from '../../supabase/functions/_shared/game/spec.ts';
import { effectId } from '../../supabase/functions/_shared/game/chaos.ts';

export interface CreatePanelHandlers {
  play(spec: LevelSpec): void;
  close(): void;
}

const BUTTON = 'padding:12px 18px;margin:4px;font:14px monospace;cursor:pointer;color:#ddeeff;background:#2a3a5c;border:1px solid #4a6a8a;border-radius:4px';
const FIELD = 'box-sizing:border-box;width:100%;min-height:96px;padding:10px;font:16px monospace;color:#ddeeff;background:#111726;border:1px solid #4a6a8a;border-radius:4px';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', css = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.style.cssText = css;
  return node;
}

export function openCreatePanel(handlers: CreatePanelHandlers): () => void {
  const overlay = element('div', '', 'position:fixed;inset:0;z-index:900;background:#0d0d1aee;display:flex;overflow:auto;color:#ddeeff;font:14px monospace');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Create a level');
  const panel = element('div', '', 'margin:auto;width:min(440px,100%);box-sizing:border-box;padding:20px;text-align:center');
  overlay.append(panel);
  let request: AbortController | null = null;
  let prompt = '';
  let closed = false;

  // The game listens on window: typing here must not mute, pause or enable admin mode.
  const keepKeys = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.type === 'keydown' && event.key === 'Escape') close();
  };
  overlay.addEventListener('keydown', keepKeys);
  overlay.addEventListener('keyup', keepKeys);

  function close(): void {
    if (closed) return;
    closed = true;
    request?.abort();
    overlay.remove();
    handlers.close();
  }

  function button(label: string, activate: () => void): HTMLButtonElement {
    const node = element('button', label, BUTTON);
    node.type = 'button';
    requireFreshPointerActivation(node, activate);
    return node;
  }

  function show(title: string, ...nodes: (Node | null)[]): void {
    panel.replaceChildren(element('h2', title, 'margin:0 0 16px'), ...nodes.filter(node => node !== null));
    panel.querySelector<HTMLElement>('textarea, button')?.focus();
  }

  function home(message = ''): void {
    const nodes: (Node | null)[] = [];
    if (message) nodes.push(element('p', message, 'color:#ff9977'));
    if (generatorEnabled) {
      const field = element('textarea', '', FIELD);
      field.maxLength = 500;
      field.value = prompt;
      field.placeholder = 'A haunted house where pieces change shape and the lights go out…';
      field.setAttribute('aria-label', 'Describe your level');
      nodes.push(field,
        element('p', 'Your description is sent to an AI model (Claude). Do not include personal data.', 'font-size:12px;color:#8899aa'),
        button('GENERATE', () => {
          prompt = field.value.trim();
          if (prompt) void generate();
        }));
    }
    const saved = savedLevels();
    if (saved.length) {
      const best = createLocalRanking(playContent(saved[0]).ranking).getRanking('softcore')[0];
      nodes.push(element('h3', 'MY LEVELS'),
        best ? element('p', `Best generated score: ${best.score} (${best.playerName})`, 'color:#8899aa') : null);
      for (const spec of saved) {
        const row = element('div', '', 'display:flex;align-items:center;justify-content:space-between');
        row.append(element('span', spec.name), element('span'));
        row.lastElementChild!.append(button('PLAY', () => preview(spec, false)),
          button('DELETE', () => { deleteLevel(spec.name); home(); }));
        nodes.push(row);
      }
    }
    if (admin.isEnabled()) {
      const field = element('textarea', '', FIELD);
      field.setAttribute('aria-label', 'LevelSpec JSON');
      field.placeholder = 'Admin: paste a LevelSpec JSON';
      nodes.push(field, button('LOAD JSON', () => {
        let input: unknown;
        try { input = JSON.parse(field.value); } catch { return home('That is not valid JSON.'); }
        const parsed = parseLevelSpec(input);
        if (parsed.ok) preview(parsed.spec, false);
        else home(parsed.errors.slice(0, 4).join(' · '));
      }));
    }
    nodes.push(element('div'), button('BACK', close));
    show('CREATE A LEVEL', ...nodes);
  }

  async function generate(): Promise<void> {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const captchaHost = element('div', '', 'display:flex;justify-content:center;min-height:8px');
    show('GENERATING…', element('p', 'This can take up to a minute.'), captchaHost,
      button('CANCEL', () => { controller.abort(); home(); }));
    try {
      const spec = await generateLevel(prompt, captchaHost, controller.signal);
      if (!controller.signal.aborted) preview(spec, true);
    } catch (error) {
      if (!controller.signal.aborted) home(generatorMessage(error));
    }
  }

  function preview(spec: LevelSpec, fresh: boolean): void {
    const difficulty = spec.speed > 550 ? 'Easy' : spec.speed > 300 ? 'Medium' : 'Hard';
    const list = element('ul', '', 'text-align:left;line-height:1.6');
    for (const effect of spec.effects) list.append(element('li', `${effect.name} — ${effect.description}`));
    for (const id of spec.officialEffects) {
      list.append(element('li', id.split('-').map(word => effectId(word).toUpperCase()).join(' ')));
    }
    const missing = spec.unsupported.length
      ? element('p', `Not included: ${spec.unsupported.join('; ')}`, 'color:#ffcc77') : null;
    show(spec.name,
      element('p', `${difficulty} · chaos every ${spec.chaosInterval / 1000}s · endless`, `padding:8px;background:${spec.backgroundColor}`),
      list, missing,
      button('PLAY', () => {
        saveLevel(spec);
        close();
        handlers.play(spec);
      }),
      fresh ? button('REGENERATE', () => { void generate(); }) : null,
      button('BACK', () => home()));
  }

  document.body.append(overlay);
  home();
  return close;
}
