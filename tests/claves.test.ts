// node --test tests/claves.test.ts   (hashes generados con werkzeug 3, formato scrypt y pbkdf2)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { hashClave, verificarClave } from '../lib/server/claves.ts';

const py = (code: string) => execFileSync('python3', ['-c', code], { encoding: 'utf8' }).trim();
const hayWerkzeug = (() => { try { py('import werkzeug'); return true; } catch { return false; } })();

test('verifica hashes scrypt y pbkdf2 de werkzeug', { skip: !hayWerkzeug && 'sin werkzeug' }, () => {
  for (const metodo of ['scrypt', 'pbkdf2:sha256']) {
    const h = py(`from werkzeug.security import generate_password_hash as g; print(g("Clave ñandú 123", method="${metodo}"))`);
    assert.ok(verificarClave(h, 'Clave ñandú 123'), metodo);
    assert.ok(!verificarClave(h, 'clave ñandú 123'), metodo + ' distingue mayúsculas');
  }
});

test('werkzeug verifica los hashes que genera Kiper', { skip: !hayWerkzeug && 'sin werkzeug' }, () => {
  const h = hashClave('otra-Clave_9');
  assert.match(h, /^scrypt:32768:8:1\$[A-Za-z0-9]{16}\$[0-9a-f]{128}$/);
  assert.equal(py(`from werkzeug.security import check_password_hash as c; print(c(${JSON.stringify(h)}, "otra-Clave_9"))`), 'True');
});

test('rechaza hashes vacíos o mal formados', () => {
  assert.equal(verificarClave('', 'x'), false);
  assert.equal(verificarClave('basura', 'x'), false);
  assert.equal(verificarClave('md5$a$b', 'x'), false);
});
