// A real, working calculator. Typing the secret code and pressing "=" calls onSecret(code).
import { h } from './ui.js';

export function renderCalculator(root, { onSecret }) {
  root.innerHTML = '';
  const el = h(`
    <div class="calc">
      <div class="calc-expr"></div>
      <div class="calc-display">0</div>
      <div class="calc-keys">
        <button class="fn" data-k="C">AC</button><button class="fn" data-k="±">+/−</button><button class="fn" data-k="%">%</button><button class="op" data-k="÷">÷</button>
        <button data-k="7">7</button><button data-k="8">8</button><button data-k="9">9</button><button class="op" data-k="×">×</button>
        <button data-k="4">4</button><button data-k="5">5</button><button data-k="6">6</button><button class="op" data-k="−">−</button>
        <button data-k="1">1</button><button data-k="2">2</button><button data-k="3">3</button><button class="op" data-k="+">+</button>
        <button class="zero" data-k="0">0</button><button data-k=".">.</button><button class="op" data-k="=">=</button>
      </div>
    </div>`);
  root.append(el);
  const display = el.querySelector('.calc-display');
  const exprEl = el.querySelector('.calc-expr');
  const acBtn = el.querySelector('[data-k="C"]');

  let cur = '0', acc = null, op = null, fresh = true, typed = '', lastOp = null, lastVal = null;

  const fmt = (n) => {
    if (!isFinite(n)) return 'Error';
    const r = parseFloat(Number(n).toPrecision(12));
    const s = Math.abs(r) >= 1e12 || (Math.abs(r) < 1e-9 && r !== 0) ? r.toExponential(6) : String(r);
    const [i, d] = s.split('.');
    return (s.includes('e') ? s : i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d !== undefined ? '.' + d : ''));
  };
  const show = (s) => {
    display.textContent = s;
    const len = s.length;
    display.style.fontSize = len > 9 ? `${Math.max(40, 86 - (len - 9) * 7)}px` : '86px';
    acBtn.textContent = cur !== '0' || acc !== null ? 'C' : 'AC';
  };
  const live = () => { const [i, d] = cur.split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d !== undefined ? '.' + d : ''); };
  const calc = (a, b, o) => ({ '+': a + b, '−': a - b, '×': a * b, '÷': b === 0 ? NaN : a / b }[o]);
  const markOp = () => el.querySelectorAll('.op').forEach((b) => b.classList.toggle('on', b.dataset.k === op && fresh));

  async function press(k) {
    if (navigator.vibrate) navigator.vibrate(5);
    if (/\d/.test(k)) {
      typed += k;
      if (fresh) { cur = k; fresh = false; } else if (cur.replace(/[^\d]/g, '').length < 12) cur = cur === '0' ? k : cur + k;
      show(live());
    } else if (k === '.') {
      typed = '';
      if (fresh) { cur = '0.'; fresh = false; } else if (!cur.includes('.')) cur += '.';
      show(live());
    } else if (k === 'C') {
      if (acBtn.textContent === 'C') { cur = '0'; fresh = true; } else { acc = null; op = null; lastOp = null; }
      typed = ''; exprEl.textContent = ''; show('0');
    } else if (k === '±') {
      typed = ''; cur = String(-parseFloat(cur)); show(fmt(parseFloat(cur)));
    } else if (k === '%') {
      typed = ''; cur = String(parseFloat(cur) / 100); show(fmt(parseFloat(cur)));
    } else if (k === '=') {
      const code = typed; typed = '';
      if (acc === null && op === null && code.length >= 4 && (await onSecret(code))) return;
      if (op !== null) {
        const b = parseFloat(cur);
        exprEl.textContent = `${fmt(acc)} ${op} ${fmt(b)}`;
        lastOp = op; lastVal = b;
        cur = String(calc(acc, b, op)); acc = null; op = null;
      } else if (lastOp) {
        cur = String(calc(parseFloat(cur), lastVal, lastOp));
      }
      fresh = true; show(fmt(parseFloat(cur)));
    } else {
      typed = '';
      if (op !== null && !fresh) { acc = calc(acc, parseFloat(cur), op); cur = String(acc); show(fmt(acc)); }
      else if (acc === null) acc = parseFloat(cur);
      op = k; fresh = true; exprEl.textContent = '';
    }
    markOp();
  }
  el.querySelector('.calc-keys').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) press(b.dataset.k);
  });
  return () => {};
}
