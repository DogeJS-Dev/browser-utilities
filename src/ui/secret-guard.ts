import { SECRET_WARNING, findSecret } from '../lib/secrets.js';
import { h } from './dom.js';

/**
 * Watches text fields. If someone pastes what looks like a private key or recovery phrase,
 * the field is cleared on the spot and a short line under the field says so. Typing again removes the line.
 */
export function guardSecrets(fields: (HTMLInputElement | HTMLTextAreaElement)[], strict = false): void {
  for (const f of fields) {
    const id = `${f.id}-secret`;
    const check = (): void => {
      document.getElementById(id)?.remove();
      if (findSecret(f.value, strict)) {
        f.value = '';
        const msg = h('p', { id, class: 't-msg bad', text: SECRET_WARNING, attrs: { role: 'alert' } });
        (f.closest('.t-field') ?? f.parentElement)?.append(msg);
      }
    };
    f.addEventListener('input', check);
    f.addEventListener('change', check);
  }
}
